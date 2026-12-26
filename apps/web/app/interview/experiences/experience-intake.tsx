'use client';

import type { ExperienceDocumentSummary } from '@jobhunter/user/interview';
import { useRouter } from 'next/navigation.js';
import { NavigationLink } from '../../components/layout/navigation-pending.js';
import type { DragEvent, ReactElement, SyntheticEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { mutationHeaders } from '../../../src/client/csrf.js';
import { DatePicker } from '../../components/forms/date-picker.js';
import { useLeaveConfirmation } from '../../components/use-leave-confirmation.js';
import { Icon } from '../../components/ui-icon.js';
import styles from './experience-intake.module.css';

interface ApiEnvelope<T> {
  readonly data?: T;
  readonly error?: { readonly message?: string };
}

interface OnlineQuestion {
  readonly key: number;
  readonly question: string;
  readonly answer: string;
  readonly reflection: string;
}

const maximumFileBytes = 10 * 1024 * 1024;
const acceptedExtensions = ['.md', '.markdown', '.txt', '.pdf', '.docx'];

function nullable(value: string): string | null {
  return value.trim() || null;
}

function formValue(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

/** 在应用内模态层中展示只读模板，并在关闭后恢复预览入口的焦点。 */
function TemplatePreviewDialog({
  markdown,
  version,
  onClose,
  returnFocusTo,
}: Readonly<{
  markdown: string;
  version: string;
  onClose: () => void;
  returnFocusTo: HTMLButtonElement | null;
}>): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // 1. 由浏览器建立模态焦点范围，避免页面其他控件在预览期间被误操作。
    if (dialog.current && !dialog.current.open) dialog.current.showModal();

    // 2. 不论通过按钮、Escape 或遮罩退出，都把键盘上下文还给原触发按钮。
    return () => {
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  return (
    <dialog
      ref={dialog}
      className={styles.templateDialog}
      aria-labelledby="experience-template-dialog-title"
      aria-describedby="experience-template-dialog-description"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="experience-template-dialog-title">个人面经 Markdown 模板</h2>
          <p id="experience-template-dialog-description">{version}</p>
        </div>
        <button
          type="button"
          className="button-close"
          autoFocus
          onClick={onClose}
          aria-label="关闭"
          title="关闭"
        >
          <Icon name="close" />
        </button>
      </header>
      <pre aria-label="个人面经模板内容" tabIndex={0}>
        {markdown}
      </pre>
    </dialog>
  );
}

export function ExperienceIntake({
  template,
  documents,
}: Readonly<{
  template: {
    readonly version: string;
    readonly fileName: string;
    readonly markdown: string;
  };
  documents: readonly ExperienceDocumentSummary[];
}>): ReactElement {
  const router = useRouter();
  const firstError = useRef<HTMLParagraphElement>(null);
  const templatePreviewTrigger = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [templatePreviewOpen, setTemplatePreviewOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useLeaveConfirmation(dirty, '在线填写的面经尚未保存，确定放弃填写并离开吗？');
  // 每次只在产生错误的表单旁显示反馈，键盘焦点可直接返回该表单。
  const [error, setError] = useState<{ form: 'upload' | 'online'; message: string } | null>(null);
  useEffect(() => {
    if (error) firstError.current?.focus();
  }, [error]);
  const [nextQuestionKey, setNextQuestionKey] = useState(2);
  const [questions, setQuestions] = useState<readonly OnlineQuestion[]>([
    { key: 1, question: '', answer: '', reflection: '' },
  ]);

  const chooseFile = (candidate: File | null): void => {
    setError(null);
    if (!candidate) {
      setFile(null);
      return;
    }
    const lower = candidate.name.toLowerCase();
    if (!acceptedExtensions.some((extension) => lower.endsWith(extension))) {
      setFile(null);
      setError({ form: 'upload', message: '请选择 Markdown、TXT、PDF 或 DOCX 文件。' });
      return;
    }
    if (candidate.size < 1 || candidate.size > maximumFileBytes) {
      setFile(null);
      setError({ form: 'upload', message: '文件必须大于 0 且不超过 10 MiB。' });
      return;
    }
    setFile(candidate);
  };

  const goToDraft = (body: ApiEnvelope<{ documentId: string }>): void => {
    if (!body.data) throw new Error(body.error?.message ?? '没有生成可校对的面经草稿。');
    setDirty(false);
    router.push(`/interview/experiences/${body.data.documentId}`);
  };

  const handleUpload = async (
    event: SyntheticEvent<HTMLFormElement, SubmitEvent>,
  ): Promise<void> => {
    event.preventDefault();
    if (!file) {
      setError({ form: 'upload', message: '请先选择一份面经文件。' });
      return;
    }
    if (dirty && !window.confirm('导入文件会离开当前页面，确定放弃在线填写的内容吗？')) return;
    setUploadBusy(true);
    setError(null);
    try {
      const data = new FormData();
      data.set('file', file);
      const response = await fetch('/api/interview/experiences/imports', {
        method: 'POST',
        headers: await mutationHeaders(false),
        body: data,
      });
      goToDraft((await response.json()) as ApiEnvelope<{ documentId: string }>);
    } catch (caught) {
      setError({
        form: 'upload',
        message: caught instanceof Error ? caught.message : '无法导入面经文件。',
      });
      setUploadBusy(false);
    }
  };

  const handleOnlineEntry = async (
    event: SyntheticEvent<HTMLFormElement, SubmitEvent>,
  ): Promise<void> => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const prepared = questions.map((question) => ({
      question: question.question.trim(),
      answer: nullable(question.answer),
      reflection: nullable(question.reflection),
    }));
    if (prepared.some((question) => !question.question)) {
      setError({ form: 'online', message: '每一项都需要填写问题；暂时不需要的空问题可以删除。' });
      return;
    }
    setOnlineBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/interview/experiences/online', {
        method: 'POST',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          company: nullable(formValue(form, 'company')),
          role: nullable(formValue(form, 'role')),
          stage: nullable(formValue(form, 'stage')),
          occurredOn: nullable(formValue(form, 'occurredOn')),
          outcome: nullable(formValue(form, 'outcome')),
          difficulty: nullable(formValue(form, 'difficulty')),
          tags: formValue(form, 'tags')
            .split(/[,，、]/)
            .map((item) => item.trim())
            .filter(Boolean),
          notes: nullable(formValue(form, 'notes')),
          questions: prepared,
        }),
      });
      goToDraft((await response.json()) as ApiEnvelope<{ documentId: string }>);
    } catch (caught) {
      setError({
        form: 'online',
        message: caught instanceof Error ? caught.message : '无法保存在线面经。',
      });
      setOnlineBusy(false);
    }
  };

  const errorFeedback = error ? (
    <p className="form-feedback error" role="alert" tabIndex={-1} ref={firstError}>
      {error.message}
    </p>
  ) : null;
  return (
    <div className={styles.root}>
      <div className={styles.intakeGrid}>
        <section className={styles.archive} aria-labelledby="experience-archive-title">
          <div className={styles.archiveHeading}>
            <div>
              <h2 id="experience-archive-title">草稿与历史记录</h2>
              <span className={styles.count}>{documents.length}</span>
            </div>
            <a href="#online-entry-title" className={styles.writeAction}>
              <Icon name="plus" size={16} />
              写面经
            </a>
          </div>
          {documents.length === 0 ? (
            <div className={styles.archiveEmpty}>
              <span className={styles.emptyIcon}>
                <Icon name="interview" size={25} />
              </span>
              <h3>还没有个人面经</h3>
            </div>
          ) : (
            <ol className={styles.archiveList}>
              {documents.map((item) => (
                <li key={item.document.id}>
                  <NavigationLink
                    href={`/interview/experiences/${item.document.id}`}
                    pendingUnderline={false}
                  >
                    <span className={styles.recordIcon}>
                      <Icon name="interview" size={19} />
                    </span>
                    <span className={styles.archiveCopy}>
                      <strong>
                        {[item.company, item.role].filter(Boolean).join(' · ') || '面试记录'}
                      </strong>
                      <small>
                        {[
                          item.stage,
                          item.occurredOn,
                          `${String(item.questionCount)} 个问题`,
                          item.unansweredCount > 0
                            ? `${String(item.unansweredCount)} 题未回答`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <span
                      className={styles.archiveStatus}
                      data-accepted={item.document.status === 'accepted'}
                    >
                      {item.document.status === 'accepted' ? '已入历史' : '待校对'}
                    </span>
                    <Icon name="chevronRight" size={16} />
                  </NavigationLink>
                </li>
              ))}
            </ol>
          )}
        </section>
        <div className={styles.importPanel}>
          <form
            className={styles.uploadForm}
            inert={onlineBusy || uploadBusy}
            aria-labelledby="upload-experience-title"
            noValidate
            onSubmit={(event) => {
              void handleUpload(event);
            }}
          >
            <div className={styles.formHeading}>
              <h2 id="upload-experience-title">导入已有文档</h2>
            </div>
            <label
              className={styles.dropzone}
              data-experience-dropzone
              onDragOver={(event: DragEvent<HTMLLabelElement>) => {
                event.preventDefault();
                event.currentTarget.dataset.dragging = 'true';
              }}
              onDragLeave={(event) => {
                delete event.currentTarget.dataset.dragging;
              }}
              onDrop={(event: DragEvent<HTMLLabelElement>) => {
                event.preventDefault();
                delete event.currentTarget.dataset.dragging;
                chooseFile(event.dataTransfer.files[0] ?? null);
              }}
            >
              <Icon name="download" size={22} />
              <strong>{file?.name ?? '点击选择或拖入面经文件'}</strong>
              <span>Markdown、TXT、PDF、DOCX · 最大 10 MiB</span>
              <input
                type="file"
                name="file"
                accept=".md,.markdown,.txt,.pdf,.docx,text/markdown,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(event) => {
                  chooseFile(event.currentTarget.files?.[0] ?? null);
                }}
              />
            </label>
            {error?.form === 'upload' ? errorFeedback : null}
            <button
              className="button-secondary"
              type="submit"
              disabled={uploadBusy || onlineBusy || !file}
            >
              {uploadBusy ? '正在整理…' : '导入并生成草稿'}
            </button>
          </form>
          <div className={styles.templateTools}>
            <span>Markdown 模板</span>
            <div className={styles.templateActions}>
              <a
                className={['button-secondary', styles.templateAction].join(' ')}
                href="/api/interview/experiences/template"
              >
                <Icon name="download" size={16} />
                下载
              </a>
              <button
                ref={templatePreviewTrigger}
                type="button"
                className={['button-secondary', styles.templateAction].join(' ')}
                onClick={() => {
                  setTemplatePreviewOpen(true);
                }}
              >
                <Icon name="eye" size={16} />
                预览
              </button>
            </div>
          </div>
        </div>
      </div>
      {templatePreviewOpen ? (
        <TemplatePreviewDialog
          markdown={template.markdown}
          version={template.version}
          returnFocusTo={templatePreviewTrigger.current}
          onClose={() => {
            setTemplatePreviewOpen(false);
          }}
        />
      ) : null}

      <form
        className={styles.onlineForm}
        inert={onlineBusy || uploadBusy}
        onInput={() => {
          setDirty(true);
        }}
        aria-labelledby="online-entry-title"
        noValidate
        onSubmit={(event) => {
          void handleOnlineEntry(event);
        }}
      >
        <div className={styles.formHeading}>
          <h2 id="online-entry-title" tabIndex={-1}>
            在线填写
          </h2>
        </div>
        <div className={styles.fieldGrid}>
          <label>
            公司
            <input name="company" maxLength={200} />
          </label>
          <label>
            岗位
            <input name="role" maxLength={200} />
          </label>
          <label>
            面试阶段
            <input name="stage" placeholder="例如：一面 / HR 面" maxLength={100} />
          </label>
          <DatePicker label="面试日期" name="occurredOn" />
          <label>
            结果
            <input name="outcome" placeholder="例如：待定 / 通过" maxLength={100} />
          </label>
          <label>
            难度
            <input name="difficulty" placeholder="例如：中等" maxLength={100} />
          </label>
          <label className={styles.tagField}>
            标签
            <input name="tags" placeholder="Java、数据库、项目经历" maxLength={3_000} />
          </label>
        </div>
        <div className={styles.questionHeading}>
          <h3>问题与回答</h3>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              const key = nextQuestionKey;
              setNextQuestionKey(key + 1);
              setQuestions([...questions, { key, question: '', answer: '', reflection: '' }]);
            }}
          >
            <Icon name="plus" size={16} />
            添加问题
          </button>
        </div>
        <ol className={styles.questionList}>
          {questions.map((question, index) => (
            <li key={question.key}>
              <div className={styles.questionNumber}>
                <span>第 {index + 1} 题</span>
                {questions.length > 1 ? (
                  <button
                    type="button"
                    className="button-ghost"
                    onClick={() => {
                      setQuestions(questions.filter((item) => item.key !== question.key));
                    }}
                  >
                    删除此题
                  </button>
                ) : null}
              </div>
              <label>
                问题
                <textarea
                  className="resize-none"
                  rows={3}
                  maxLength={5_000}
                  value={question.question}
                  onChange={(event) => {
                    setQuestions(
                      questions.map((item) =>
                        item.key === question.key
                          ? { ...item, question: event.target.value }
                          : item,
                      ),
                    );
                  }}
                />
              </label>
              <label>
                当时的回答（可留空）
                <textarea
                  className="resize-none"
                  rows={3}
                  maxLength={20_000}
                  value={question.answer}
                  onChange={(event) => {
                    setQuestions(
                      questions.map((item) =>
                        item.key === question.key ? { ...item, answer: event.target.value } : item,
                      ),
                    );
                  }}
                />
              </label>
              <label>
                复盘（可选）
                <textarea
                  className="resize-none"
                  rows={3}
                  maxLength={10_000}
                  value={question.reflection}
                  onChange={(event) => {
                    setQuestions(
                      questions.map((item) =>
                        item.key === question.key
                          ? { ...item, reflection: event.target.value }
                          : item,
                      ),
                    );
                  }}
                />
              </label>
            </li>
          ))}
        </ol>
        <label className={styles.notesField}>
          过程与备注
          <textarea className="resize-none" name="notes" rows={3} maxLength={20_000} />
        </label>
        {error?.form === 'online' ? errorFeedback : null}
        <button type="submit" disabled={onlineBusy || uploadBusy}>
          {onlineBusy ? '正在整理…' : '生成校对草稿'}
        </button>
      </form>
    </div>
  );
}
