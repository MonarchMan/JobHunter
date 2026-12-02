'use client';

import type { DragEvent, ReactElement, ReactNode, SyntheticEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import styles from './resume-import.module.css';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';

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

/** 在选择区展示实际大小，与上传限制使用同一组二进制单位。 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.ceil(bytes / 1024))} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** 按所选格式说明解析方式，给扫描版 PDF 提供可用的导入路径。 */
function fileSummary(file: File): string {
  const size = formatFileSize(file.size);
  if (file.type.startsWith('image/') || /\.(?:jpe?g|png)$/i.test(file.name)) {
    return `${size} · 后台 OCR 识别中英文`;
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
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
  const formReference = useRef<HTMLFormElement>(null);
  const inputReference = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const errorId = useId();
  const reviewId = useId();
  const taskAbortReference = useRef<AbortController | null>(null);
  const { showToast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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

  const chooseFile = (file: File | undefined): void => {
    // 1、选择和拖入共用反馈，在提交前即可更换空文件或超限文件。
    setSelectedFile(file ?? null);
    setReview(null);
    if (file?.size === 0) setError('所选文件为空，请重新选择简历。');
    else if (file && file.size > maximumFileBytes) setError('简历文件不能超过 10 MiB。');
    else setError(null);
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
    const form = formReference.current;
    if (!form || busy) return;
    // 1、禁用文件控件前保存表单快照，保证上传包含已确认的文件与画像标识。
    const data = new FormData(form);
    const file = data.get('file');
    if (!(file instanceof File) || file.size === 0) {
      setError('请选择 PDF、DOCX、JPEG 或 PNG 简历。');
      return;
    }
    if (file.size > maximumFileBytes) {
      setError('简历文件不能超过 10 MiB。');
      return;
    }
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
      form.reset();
      setSelectedFile(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '简历导入失败。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-resume-import aria-labelledby="resume-import-title">
      <form
        ref={formReference}
        className={styles.form}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <h2 id="resume-import-title">导入简历</h2>
        {profileId ? <input type="hidden" name="profileId" value={profileId} /> : null}
        <label
          className={styles.dropzone}
          data-resume-dropzone
          data-selected={Boolean(selectedFile)}
          data-busy={busy}
          onDragOver={(event: DragEvent<HTMLLabelElement>) => {
            event.preventDefault();
            if (!busy) event.currentTarget.dataset.dragging = 'true';
          }}
          onDragLeave={(event: DragEvent<HTMLLabelElement>) => {
            if (!(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            ))
              delete event.currentTarget.dataset.dragging;
          }}
          onDrop={(event: DragEvent<HTMLLabelElement>) => {
            event.preventDefault();
            delete event.currentTarget.dataset.dragging;
            const file = event.dataTransfer.files[0];
            if (busy || !file) return;
            const input = inputReference.current;
            if (input) {
              const transfer = new DataTransfer();
              transfer.items.add(file);
              input.files = transfer.files;
            }
            chooseFile(file);
          }}
        >
          <span className={styles.fileIcon}>
            <Icon name={selectedFile ? 'profile' : 'upload'} size={22} />
          </span>
          <span className={styles.fileCopy}>
            <strong>{selectedFile?.name ?? '将简历拖到此处'}</strong>
            <span id={hintId}>
              {selectedFile ? fileSummary(selectedFile) : 'PDF、DOCX、JPG、PNG · 最大 10 MiB'}
            </span>
          </span>
          <span className={styles.choose}>{selectedFile ? '更换文件' : '选择文件'}</span>
          <input
            ref={inputReference}
            className="sr-only"
            aria-label={selectedFile ? '更换简历文件' : '选择简历文件'}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            disabled={busy}
            name="file"
            type="file"
            accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png"
            required
            onChange={(event) => {
              chooseFile(event.currentTarget.files?.[0]);
            }}
          />
        </label>
        {canReview ? (
          <button
            type="button"
            className={styles.submit}
            aria-expanded={reviewOpen}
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
              busy ||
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
