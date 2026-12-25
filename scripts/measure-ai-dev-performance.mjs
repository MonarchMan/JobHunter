import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { checkAiPerformance, revisitsPerStart } from './check-ai-dev-performance.mjs';

const [, , baseline, candidate, count = '20'] = process.argv;
const pairs = Number(count);
if (!baseline || !candidate || !Number.isSafeInteger(pairs) || pairs < 1)
  throw new Error('用法 node scripts/measure-ai-dev-performance.mjs 基线Web目录 候选Web目录 组数');
const web = { a: resolve(baseline), b: resolve(candidate) };
const launch = new Map();
for (const directory of Object.values(web)) {
  const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
  if (manifest.name !== '@jobhunter/web') throw new Error('应指定 Web 应用目录');
  // 按各自真实启动命令对照，计入加载器或打包时间。只接受项目已知的两种入口。
  const command = manifest.scripts.dev;
  if (!/^node --conditions=development (?:--import tsx )?src\/server\/main\.ts$/u.test(command))
    throw new Error('不支持的开发启动命令');
  launch.set(directory, command.split(' ').slice(1));
}
const { chromium } = createRequire(join(web.b, 'package.json'))('@playwright/test');
const title = (i) => 'Dev P95 Session ' + i;
const content = (i, j) => 'Synthetic history ' + i + '/' + j;

/** 只向临时宿主刚迁移的空库写入合成历史，整个对照期间不发送消息。 */
function seed(data) {
  const db = new DatabaseSync(join(data, 'jobhunter.sqlite'), { timeout: 5000 });
  try {
    const session = db.prepare(
      'INSERT INTO ai_sessions(id,title,created_at,updated_at) VALUES(?,?,?,?)',
    );
    const message = db.prepare(
      'INSERT INTO ai_messages(id,session_id,role,content,sequence,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    );
    db.exec('BEGIN');
    for (let i = 0; i < 10; i++) {
      const id = randomUUID();
      session.run(id, title(i), 100 - i, 100 - i);
      for (let j = 1; j <= 24; j++)
        message.run(
          randomUUID(),
          id,
          j % 2 ? 'user' : 'assistant',
          content(i, j),
          j,
          'completed',
          j,
          j,
        );
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

/** 选用系统分配的回环端口，避免连接已经运行的用户页面。 */
async function port() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  server.close();
  await once(server, 'close');
  return value;
}

/** 1、导航后等待输入框。2、等待侧栏接管并切换到非默认会话。3、附测提示词可编辑。 */
async function measure(page, origin, start) {
  const navigation = performance.now();
  await page.goto(origin + '/interview', { waitUntil: 'commit', timeout: 90_000 });
  await page.locator('textarea[aria-label="消息"]').waitFor();
  const input = performance.now();
  await page.locator('section[aria-label="AI 对话"] aside:not([aria-busy="true"])').waitFor();
  await page.getByRole('button', { name: title(1), exact: true }).click();
  await page.getByText(content(1, 24), { exact: true }).waitFor();
  const target = performance.now();
  await page.getByRole('button', { name: title(0), exact: true }).click();
  await page.getByText(content(0, 24), { exact: true }).waitFor();
  const prompts = performance.now();
  await page.getByRole('button', { name: '提示词管理' }).click();
  await page
    .locator('section[aria-label="提示词管理"] textarea:enabled:not([readonly])')
    .first()
    .waitFor();
  return {
    page: Math.round(input - navigation),
    thread: Math.round(target - input),
    navigationToMessage: Math.round(target - navigation),
    startupToMessage: Math.round(target - start),
    prompts: Math.round(performance.now() - prompts),
  };
}

/** 每轮使用新进程、构建目录与浏览器上下文。保留正常开发预热，就绪后立即导航。 */
async function sample(browser, directory, data, first) {
  const address = await port();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error));
  const dist = await mkdtemp(join(directory, '.next-ai-dev-perf-'));
  const start = performance.now();
  const child = spawn(process.execPath, launch.get(directory), {
    cwd: directory,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: String(address),
      DATA_ROOT: data,
      NEXT_DIST_DIR: basename(dist),
      NEXT_TELEMETRY_DISABLED: '1',
      JOBHUNTER_BROWSER_TEST_RUN_ID: '',
      API_KEY: '',
      MODEL: '',
      BASE_URL: '',
      CONSOLE_LOG_LEVEL: 'error',
    },
  });
  const closed = once(child, 'close');
  let logs = '';
  const collect = (chunk) => {
    logs = (logs + chunk.toString()).slice(-8192);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  try {
    while (!logs.includes('Ready in')) {
      if (child.exitCode !== null || child.signalCode || performance.now() - start > 120_000)
        throw new Error('开发宿主未就绪');
      await delay(12);
    }
    const ready = Math.round(performance.now() - start);
    if (first) seed(data);
    const origin = 'http://127.0.0.1:' + address;
    const timing = await measure(page, origin, start);
    // 冷启动后立即在同一窗口重访，覆盖后台路由尚在预热的时段。
    const revisits = [];
    for (let i = 0; i < revisitsPerStart; i++) revisits.push(await measure(page, origin, start));
    if (errors.length) throw errors[0];
    return { ready, ...timing, revisits };
  } finally {
    // 先走宿主的正常退出流程，等任务线程和 Next 退出后仅移除本次创建的临时构建。
    const watchdog = setTimeout(() => child.kill(), 15_000);
    try {
      if (child.connected) child.send('shutdown', () => {});
      await closed;
    } finally {
      clearTimeout(watchdog);
      await context.close();
      await rm(dist, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

// 1、每次启动都落盘。异常保留失败位置，不用下一次成功替代慢样本或失败样本。
const output = resolve('var', 'ai-dev-' + randomUUID() + '.json');
await mkdir(resolve('var'), { recursive: true });
console.log(output);
const samples = [];
const browser = await chromium.launch({ headless: true });
const data = await mkdtemp(join(tmpdir(), 'jh-ai-dev-'));
try {
  for (let i = 0; i < pairs; i++) {
    for (const name of i % 2 ? ['b', 'a'] : ['a', 'b']) {
      try {
        const { revisits, ...timing } = await sample(
          browser,
          web[name],
          data,
          samples.length === 0,
        );
        samples.push({ name, ...timing });
        for (const visit of revisits) samples.push({ name: name + '-revisit', ...visit });
        console.log(name, i + 1, timing);
      } catch (error) {
        samples.push({ name, error: String(error) });
        throw error;
      } finally {
        await writeFile(output, JSON.stringify(samples, null, 2));
      }
    }
  }
  // 2、同一份原始记录既可现场验收，也可在不重启宿主时复核。
  const result = checkAiPerformance(samples, pairs);
  console.table(result.rows);
  if (!result.passed) process.exitCode = 1;
} finally {
  await browser.close();
  await rm(data, { recursive: true, force: true, maxRetries: 3 });
}
