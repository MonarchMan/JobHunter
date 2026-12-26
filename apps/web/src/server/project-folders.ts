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
/** AppKit 仅接受两种固定的选择模式，文件和目录不能混选。 */
const macPicker = (resume: boolean, waitForClick: boolean): string => `
ObjC.import('AppKit');
const app = $.NSApplication.sharedApplication;
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
const panel = $.NSOpenPanel.openPanel;
panel.canChooseFiles = ${String(resume)};
panel.canChooseDirectories = ${String(!resume)};
panel.allowsMultipleSelection = ${String(!resume)};
${resume ? "panel.allowedFileTypes = $(['pdf','docx','jpg','jpeg','png']);" : ''}
let selected = false;
if (${waitForClick ? '$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile.length > 0' : 'true'}) {
  app.activateIgnoringOtherApps(true);
  selected = Number(panel.runModal) === Number($.NSModalResponseOK);
}
JSON.stringify(selected ? ObjC.unwrap(panel.URLs).map(url => ObjC.unwrap(url.path)) : []);
`;
const windowsSetup = [
  "$ErrorActionPreference='Stop'",
  '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
  'Add-Type -AssemblyName PresentationFramework',
  '$paths=@()',
];
const windowsResumePicker = (waitForClick: boolean): string =>
  [
    ...windowsSetup,
    '$dialog=New-Object Microsoft.Win32.OpenFileDialog',
    "$dialog.Filter='PDF, DOCX, JPEG, PNG|*.pdf;*.docx;*.jpg;*.jpeg;*.png'",
    ...(waitForClick ? ["if ([Console]::ReadLine() -ne 'open') { exit 0 }"] : []),
    'if ($dialog.ShowDialog()) { $paths=@($dialog.FileName) }',
    'ConvertTo-Json -InputObject $paths -Compress',
  ].join('\n');
const windowsPicker = [
  ...windowsSetup,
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

/** 仅启动固定的系统选择器。浏览器不提供命令、默认路径或脚本。 */
async function choosePaths(
  signal: AbortSignal,
  kind: 'folders' | 'resume',
  reveal?: Promise<undefined>,
): Promise<string[]> {
  const resume = kind === 'resume';
  const options = { signal, timeout: 300000, windowsHide: true, encoding: 'utf8' as const };
  // 只有预热的窗口等待固定信号。父进程退出时管道关闭，空输入不得触发弹窗。
  function launch(command: string, args: string[]): Promise<{ stdout: string }> {
    const result = run(command, args, options);
    const input = result.child.stdin;
    if (reveal && input) {
      // 子进程提前退出时由 execFile 报告失败，不让管道写入异常终止 Web 进程。
      input.on('error', () => undefined);
      void reveal.then(() => {
        if (input.writable) input.end('open\n');
      });
    }
    return result;
  }
  if (process.platform === 'darwin') {
    const { stdout } = await launch('/usr/bin/osascript', [
      '-l',
      'JavaScript',
      '-e',
      macPicker(resume, Boolean(reveal)),
    ]);
    return paths.parse(JSON.parse(stdout));
  }
  if (process.platform === 'win32') {
    // 新版 PowerShell 支持 WPF 多选，旧版系统可逐次追加目录。
    const script = resume ? windowsResumePicker(Boolean(reveal)) : windowsPicker;
    const args = ['-NoProfile', '-NonInteractive', '-STA', '-Command', script];
    const { stdout } = await launch('pwsh.exe', args).catch((error: unknown) => {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
      return launch('powershell.exe', args);
    });
    return paths.parse(JSON.parse(stdout));
  }
  if (process.platform === 'linux') {
    const separator = '\u001f';
    try {
      const args = resume
        ? ['--file-selection', '--file-filter=*.pdf *.docx *.jpg *.jpeg *.png']
        : ['--file-selection', '--directory', '--multiple', '--separator=' + separator];
      const { stdout } = await run('zenity', args, options);
      const selected = stdout.replace(/\n$/u, '');
      return paths.parse(resume ? [selected] : selected.split(separator));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 1) return [];
      throw error;
    }
  }
  throw new Error('Unsupported system picker');
}

/** 关联项目目录时仅返回路径，不读取目录内容。 */
export function chooseProjectFolders(signal: AbortSignal): Promise<string[]> {
  return choosePaths(signal, 'folders');
}

let prepared: ((signal: AbortSignal) => Promise<string[]>) | undefined;

/** 每次仅准备一个隐藏面板。超时或初始化失败即丢弃，正常选择仍可按需启动。 */
export function prepareResumeDialog(): void {
  if (prepared || (process.platform !== 'darwin' && process.platform !== 'win32')) return;
  const controller = new AbortController();
  const reveal = Promise.withResolvers<undefined>();
  const result = choosePaths(controller.signal, 'resume', reveal.promise);
  const timer = setTimeout(() => {
    prepared = undefined;
    controller.abort();
  }, 10_000);
  timer.unref();

  const open = async (signal: AbortSignal): Promise<string[]> => {
    clearTimeout(timer);
    prepared = undefined;
    const abort = (): void => {
      controller.abort();
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      reveal.resolve(undefined);
      return await result;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  };
  prepared = open;
  void result.catch(() => {
    clearTimeout(timer);
    if (prepared === open) prepared = undefined;
  });
}

/** 仅接收系统选择器返回的单个绝对路径，用户取消时返回空值。 */
export async function chooseResumePath(signal: AbortSignal): Promise<string | null> {
  signal.throwIfAborted();
  const selected = await (prepared ? prepared(signal) : choosePaths(signal, 'resume'));
  if (selected.length > 1) throw new Error('Expected one resume file');
  return selected[0] ?? null;
}
