import { afterEach, expect, it, vi } from 'vitest';
import { browserPortFile } from '../../src/platform/connectors/browser/browser-discovery.js';

const machine = vi.hoisted(() => ({ system: 'darwin' }));
vi.mock('node:os', () => ({ homedir: () => '/fixture-user', platform: () => machine.system }));
afterEach(() => vi.unstubAllEnvs());

it('按系统固定位置发现描述文件，允许显式覆盖，不扫描磁盘', () => {
  vi.stubEnv('JOBHUNTER_CHROME_PORT_FILE', '');
  machine.system = 'darwin';
  expect(browserPortFile()).toBe(
    '/fixture-user/Library/Application Support/Google/Chrome/DevToolsActivePort',
  );
  machine.system = 'linux';
  vi.stubEnv('XDG_CONFIG_HOME', '/fixture-config');
  expect(browserPortFile()).toBe('/fixture-config/google-chrome/DevToolsActivePort');
  machine.system = 'win32';
  vi.stubEnv('LOCALAPPDATA', 'C:\\fixture-local');
  expect(browserPortFile()).toBe(
    'C:\\fixture-local\\Google\\Chrome\\User Data\\DevToolsActivePort',
  );
  vi.stubEnv('JOBHUNTER_CHROME_PORT_FILE', '/custom/DevToolsActivePort');
  expect(browserPortFile()).toBe('/custom/DevToolsActivePort');
  expect(browserPortFile('edge')).toBe(
    'C:\\fixture-local\\Microsoft\\Edge\\User Data\\DevToolsActivePort',
  );
});

it('不支持的系统只返回固定诊断，不猜测其他浏览器配置', () => {
  vi.stubEnv('JOBHUNTER_CHROME_PORT_FILE', '');
  machine.system = 'unsupported';
  expect(() => browserPortFile()).toThrow('session_unavailable');
});
