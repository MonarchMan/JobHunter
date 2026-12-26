'use client';

import type { ReactElement, ReactNode, SyntheticEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import styles from './resume-import.module.css';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';

/** 本机选择只返回用于预览的名称和大小，确认时只提交一次性标识。 */
interface PickedFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
}

interface ImportResponse {
  readonly data?: {
    readonly document?: { readonly parseStatus?: string; readonly errorSummary?: string | null };
    readonly task?: { readonly taskId?: string } | null;
  };
  readonly error?: { readonly message?: string };
}

interface TaskResponse {
  readonly data?: {
    readonly status?: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';
    readonly errorSummary?: string | null;
  };
}

const maximumFileBytes = 10 * 1024 * 1024;

/** 短暂划过时不启动系统进程，快速点击时复用在途的安全请求，避免两次签发覆盖 Cookie。 */
function useResumePickerIntent(): {
  readonly prepare: () => void;
  readonly cancel: () => void;
  readonly headers: () => ReturnType<typeof mutationHeaders>;
} {
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<ReturnType<typeof mutationHeaders> | null>(null);
  const cancel = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => cancel, []);

  const prepare = (): void => {
    cancel();
    timer.current = window.setTimeout(() => {
      if (pending.current) return;
      const headers = mutationHeaders(false);
      pending.current = headers;
      void headers
        .then((value) => {
          pending.current = null;
          if (timer.current === undefined) return;
          return fetch('/api/profile/resume?prepare=1', { method: 'POST', headers: value });
        })
        .catch(() => {
          if (pending.current === headers) pending.current = null;
        });
    }, 80);
  };

  return {
    prepare,
    cancel,
    headers() {
      cancel();
      return pending.current ?? mutationHeaders(false);
    },
  };
}

/** 在选择区展示实际大小，与上传限制使用同一组二进制单位。 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.ceil(bytes / 1024))} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** 按所选格式说明解析方式，给扫描版 PDF 提供可用的导入路径。 */
function fileSummary(file: File | PickedFile): string {
  const size = formatFileSize(file.size);
  const type = 'type' in file ? file.type : '';
  if (type.startsWith('image/') || /\.(?:jpe?g|png)$/i.test(file.name)) {
    return `${size} · 后台 OCR 识别中英文`;
  }
  if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return `${size} · 提取 PDF 文本，扫描件请使用 JPG 或 PNG`;
  }
  return size;
}

/** 用户确认文件后导入简历，跟踪当前资料提取任务。 */
export function ResumeImport({
  profileId,
  hasCurrentVersion = false,
  pendingReview,
}: Readonly<{
  profileId?: string;
  hasCurrentVersion?: boolean;
  pendingReview?: { id: string; content: ReactNode } | undefined;
}>): ReactElement {
  const router = useRouter();
  const fileLabelId = useId();
  const hintId = useId();
  const errorId = useId();
  const reviewId = useId();
  const taskAbortReference = useRef<AbortController | null>(null);
  const { showToast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const picker = useResumePickerIntent();
  const [selectedFile, setSelectedFile] = useState<File | PickedFile | null>(null);
  const disabled = picking || busy;
  const [review, setReview] = useState<{ id: string; expanded: boolean } | null>(null);
  const canReview = !selectedFile && pendingReview !== undefined;
  const reviewLoaded = canReview && review?.id === pendingReview.id;
  const reviewOpen = reviewLoaded && review.expanded;

  useEffect(
    () => () => {
      taskAbortReference.current?.abort();
    },
    [],
  );

  const chooseFile = (file: File | PickedFile): void => {
    // 1、选择和拖入共用反馈，在提交前即可更换空文件或超限文件。
    setSelectedFile(file);
    setReview(null);
    if (file.size === 0) setError('所选文件为空，请重新选择简历。');
    else if (file.size > maximumFileBytes) setError('简历文件不能超过 10 MiB。');
    else setError(null);
  };

  /** 取消本机选择时保留之前的文件或已展开的审核内容。 */
  const pickLocal = async (): Promise<void> => {
    setPicking(true);
    try {
      const response = await fetch('/api/profile/resume?pick=1', {
        method: 'POST',
        headers: await picker.headers(),
      });
      const result = (await response.json()) as {
        data?: PickedFile | null;
        error?: { message?: string };
      };
      if (!response.ok) {
        setError(result.error?.message ?? '本机选择失败，请直接拖入简历。');
      } else if (result.data) {
        chooseFile(result.data);
      }
    } catch {
      setError('本机选择失败，请直接拖入简历。');
    } finally {
      setPicking(false);
    }
  };

  const trackTask = async (taskId: string): Promise<void> => {
    taskAbortReference.current?.abort();
    const controller = new AbortController();
    taskAbortReference.current = controller;
    try {
      for (let attempt = 0; attempt < 90; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2_000));
        if (controller.signal.aborted) return;
        const response = await fetch(`/api/tasks/${taskId}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('任务状态暂时无法读取。');
        const body = (await response.json()) as TaskResponse;
        const status = body.data?.status;
        if (status === 'succeeded') {
          showToast(
            hasCurrentVersion
              ? '简历解析已完成，请查看解析结果。'
              : '简历解析已完成，个人资料已生成。',
          );
          router.refresh();
          return;
        }
        if (status === 'failed' || status === 'cancelled') {
          setError(
            status === 'cancelled'
              ? '个人资料提取任务已取消。'
              : (body.data?.errorSummary ?? '个人资料提取失败，请前往任务页查看详情并重试。'),
          );
          return;
        }
      }
      showToast('任务仍在后台运行，可前往任务页查看进度。', 'warning');
    } catch {
      if (controller.signal.aborted) return;
      showToast('任务已创建，但自动刷新暂时不可用。', 'warning');
    }
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (disabled) return;
    const file = selectedFile;
    if (!file || file.size === 0) {
      setError('请选择 PDF、DOCX、JPEG 或 PNG 简历。');
      return;
    }
    if (file.size > maximumFileBytes) {
      setError('简历文件不能超过 10 MiB。');
      return;
    }
    // 1、仅提交用户最后一次选择的文件，避免替换后又发出先前的文件。
    const data = new FormData();
    if (profileId) data.set('profileId', profileId);
    if ('id' in file) data.set('selectionId', file.id);
    else data.set('file', file);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/profile/resume', {
        method: 'POST',
        headers: await mutationHeaders(false),
        body: data,
      });
      const body = (await response.json()) as ImportResponse;
      if (!response.ok) throw new Error(body.error?.message ?? '简历导入失败。');
      const taskId = body.data?.task?.taskId;
      const usesOcr = body.data?.document?.parseStatus === 'needs_ocr';
      showToast(
        taskId
          ? usesOcr
            ? '图片已保存，OCR 与个人资料提取任务已创建。'
            : '简历已保存，个人资料提取任务已创建。'
          : `简历已保存，但当前状态为 ${body.data?.document?.parseStatus ?? '未知'}。${body.data?.document?.errorSummary ?? ''}`,
        taskId ? 'success' : 'warning',
      );
      if (taskId) void trackTask(taskId);
      setSelectedFile(null);
    } catch (cause) {
      // 2、快照标识只能用一次，失败后需重新选择。
      if ('id' in file) setSelectedFile(null);
      setError(cause instanceof Error ? cause.message : '简历导入失败。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-resume-import aria-labelledby="resume-import-title">
      <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
        <h2 id="resume-import-title">导入简历</h2>
        {profileId ? <input type="hidden" name="profileId" value={profileId} /> : null}
        <button
          type="button"
          className={styles.dropzone}
          data-resume-dropzone
          data-selected={Boolean(selectedFile)}
          aria-busy={picking}
          aria-labelledby={fileLabelId}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          disabled={disabled}
          onPointerEnter={(event) => {
            if (!disabled && event.pointerType === 'mouse' && !event.buttons) picker.prepare();
          }}
          onPointerLeave={picker.cancel}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) picker.prepare();
          }}
          onBlur={picker.cancel}
          onClick={() => void pickLocal()}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) event.currentTarget.dataset.dragging = 'true';
          }}
          onDragLeave={(event) => {
            if (!(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            ))
              delete event.currentTarget.dataset.dragging;
          }}
          onDrop={(event) => {
            event.preventDefault();
            delete event.currentTarget.dataset.dragging;
            const file = event.dataTransfer.files[0];
            if (disabled || !file) return;
            chooseFile(file);
          }}
        >
          <span className={styles.fileIcon}>
            <Icon name={selectedFile ? 'profile' : 'upload'} size={22} />
          </span>
          <span className={styles.fileCopy}>
            <strong id={fileLabelId}>
              {picking ? '选择中…' : (selectedFile?.name ?? '点击选择或拖入简历')}
            </strong>
            <span id={hintId}>
              {selectedFile ? fileSummary(selectedFile) : 'PDF、DOCX、JPG、PNG · 最大 10 MiB'}
            </span>
          </span>
        </button>
        {canReview ? (
          <button
            type="button"
            className={styles.submit}
            aria-expanded={reviewOpen}
            disabled={disabled}
            aria-controls={reviewId}
            onClick={() => {
              setReview({ id: pendingReview.id, expanded: !reviewOpen });
            }}
          >
            解析覆盖
          </button>
        ) : (
          <button
            type="submit"
            className={styles.submit}
            disabled={
              disabled ||
              !selectedFile ||
              selectedFile.size === 0 ||
              selectedFile.size > maximumFileBytes
            }
          >
            {busy ? '正在上传…' : hasCurrentVersion ? '解析覆盖' : '导入并生成资料'}
          </button>
        )}
      </form>
      {canReview && (
        <>
          {!reviewOpen && <p className={styles.pending}>有待确认的解析结果</p>}
          <div id={reviewId} hidden={!reviewOpen} className={styles.review}>
            {reviewLoaded && pendingReview.content}
          </div>
        </>
      )}
      {error ? (
        <p id={errorId} className="form-feedback error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
