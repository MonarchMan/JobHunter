import { homedir, platform } from 'node:os';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { PlatformError } from '@jobhunter/recruitment/platform-contracts';

/** 根据浏览器偏好定位本机调试描述文件；不递归扫描用户目录。 */
export function browserPortFile(browser: 'auto' | 'chrome' | 'edge' = 'auto'): string {
  // 1、保留启动环境指定的端点；自动选择只查看两个标准描述文件。
  const configured = process.env.JOBHUNTER_CHROME_PORT_FILE;
  if (configured && browser === 'auto') return configured;
  const home = homedir();
  const system = platform();
  const paths = system === 'win32' ? path.win32 : path.posix;
  let chrome: string;
  let edge: string;
  switch (system) {
    case 'darwin':
      chrome = paths.join(home, 'Library/Application Support/Google/Chrome');
      edge = paths.join(home, 'Library/Application Support/Microsoft Edge');
      break;
    case 'win32':
      chrome = paths.join(
        process.env.LOCALAPPDATA ?? paths.join(home, 'AppData/Local'),
        'Google/Chrome/User Data',
      );
      edge = paths.join(
        process.env.LOCALAPPDATA ?? paths.join(home, 'AppData/Local'),
        'Microsoft/Edge/User Data',
      );
      break;
    case 'linux':
      chrome = paths.join(
        process.env.XDG_CONFIG_HOME ?? paths.join(home, '.config'),
        'google-chrome',
      );
      edge = paths.join(
        process.env.XDG_CONFIG_HOME ?? paths.join(home, '.config'),
        'microsoft-edge',
      );
      break;
    default:
      throw new PlatformError('session_unavailable', null, 'browser_not_found');
  }
  const chromeFile = paths.join(chrome, 'DevToolsActivePort');
  const edgeFile = paths.join(edge, 'DevToolsActivePort');
  if (browser === 'auto')
    return !existsSync(chromeFile) && existsSync(edgeFile) ? edgeFile : chromeFile;
  return browser === 'edge' ? edgeFile : chromeFile;
}
