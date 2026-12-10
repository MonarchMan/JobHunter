import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('宿主在继承代理的 Node 进程里仍通过 fetch 和 HTTP 直接访问目标', () => {
  // 继承不可用的代理地址，只有直连才能从本地目标读到响应。
  const program = `
    import http from 'node:http';
    import { once } from 'node:events';
    import { configureDirectNetwork } from '@jobhunter/common/config/direct-network';
    const server = http.createServer((_, res) => res.end('direct')).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      configureDirectNetwork();
      const url = 'http://127.0.0.1:' + server.address().port;
      const fetched = await (await fetch(url)).text();
      const [res] = await once(http.get(url), 'response');
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      console.log(fetched, Buffer.concat(chunks).toString());
    } finally {
      server.closeAllConnections();
      server.close();
    }
  `;
  const output = execFileSync(
    process.execPath,
    ['--conditions=development', '--import', 'tsx', '--input-type=module', '-e', program],
    {
      cwd: import.meta.dirname + '/..',
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_USE_ENV_PROXY: '1',
        http_proxy: 'http://127.0.0.1:9',
        no_proxy: 'example.invalid',
      },
    },
  );
  expect(output.trim()).toBe('direct direct');
});
