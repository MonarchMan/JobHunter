import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isAbsolute } from 'node:path';
import { z } from 'zod';

const run = promisify(execFile);
const paths = z.array(
  z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => isAbsolute(value)),
);
// AppKit 直接返回目录 URL，支持空目录和多选，无需授予应用自动化权限。
const macPicker = `
ObjC.import('AppKit');
const app = $.NSApplication.sharedApplication;
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
const panel = $.NSOpenPanel.openPanel;
panel.canChooseFiles = false;
panel.canChooseDirectories = true;
panel.allowsMultipleSelection = true;
app.activateIgnoringOtherApps(true);
const selected = Number(panel.runModal) === Number($.NSModalResponseOK);
JSON.stringify(selected ? ObjC.unwrap(panel.URLs).map(url => ObjC.unwrap(url.path)) : []);
`;
const windowsPicker = [
  "$ErrorActionPreference='Stop'",
  '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
  'Add-Type -AssemblyName PresentationFramework',
  '$paths=@()',
  "if ('Microsoft.Win32.OpenFolderDialog' -as [type]) {",
  '  $dialog=New-Object Microsoft.Win32.OpenFolderDialog',
  '  $dialog.Multiselect=$true',
  '  if ($dialog.ShowDialog()) { $paths=@($dialog.FolderNames) }',
  '} else {',
  '  Add-Type -AssemblyName System.Windows.Forms',
  '  $dialog=New-Object System.Windows.Forms.FolderBrowserDialog',
  '  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { $paths=@($dialog.SelectedPath) }',
  '  $dialog.Dispose()',
  '}',
  'ConvertTo-Json -InputObject $paths -Compress',
].join('\n');

/** 仅启动固定的系统选择器。浏览器不提供命令、默认路径或脚本，不读取目录内容。 */
export async function chooseProjectFolders(signal: AbortSignal): Promise<string[]> {
  const options = { signal, timeout: 300000, windowsHide: true, encoding: 'utf8' as const };
  if (process.platform === 'darwin') {
    const { stdout } = await run(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', macPicker],
      options,
    );
    return paths.parse(JSON.parse(stdout));
  }
  if (process.platform === 'win32') {
    // 新版 PowerShell 支持 WPF 多选，旧版系统可逐次追加目录。
    const args = ['-NoProfile', '-NonInteractive', '-STA', '-Command', windowsPicker];
    const { stdout } = await run('pwsh.exe', args, options).catch((error: unknown) => {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
      return run('powershell.exe', args, options);
    });
    return paths.parse(JSON.parse(stdout));
  }
  if (process.platform === 'linux') {
    const separator = '\u001f';
    try {
      const { stdout } = await run(
        'zenity',
        ['--file-selection', '--directory', '--multiple', '--separator=' + separator],
        options,
      );
      return paths.parse(stdout.replace(/\n$/u, '').split(separator));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 1) return [];
      throw error;
    }
  }
  throw new Error('Unsupported folder picker');
}
