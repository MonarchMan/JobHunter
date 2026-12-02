import type {
  CommunityInterviewExperienceRecord,
  CommunityInterviewQuestionRecord,
} from '@jobhunter/user/ports/index';
import type { ReactElement, ReactNode } from 'react';
import styles from './research.module.css';
import indexStyles from './research-index.module.css';

function formatSourceDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

/** 已接受记录默认收起题目，审核工作区则直接展示供逐条核对。 */
export function CommunityExperienceRecord({
  experience,
  questions,
  occurrenceCounts,
  actions,
  compact = false,
}: Readonly<{
  experience: CommunityInterviewExperienceRecord;
  questions: readonly CommunityInterviewQuestionRecord[];
  occurrenceCounts: Readonly<Record<string, number>>;
  actions?: ReactNode;
  compact?: boolean;
}>): ReactElement {
  const context = [experience.company, experience.role, experience.stage].filter(Boolean);
  const questionList = (
    <ol className={styles.questionList}>
      {questions.map((question, index) => {
        const occurrences = occurrenceCounts[question.questionFingerprint] ?? 1;
        return (
          <li key={question.id}>
            <div className={styles.questionHeading}>
              <span>Q{String(index + 1).padStart(2, '0')}</span>
              <small>{occurrences > 1 ? `${String(occurrences)} 个来源提及` : '单一来源'}</small>
            </div>
            <strong>{question.question}</strong>
            {question.answerExcerpt ? (
              <p>
                <b>回答摘录：</b>
                {question.answerExcerpt}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
  return (
    <article className={styles.experienceRecord}>
      <header className={styles.experienceHeader}>
        <div>
          <p className={styles.recordMeta}>{context.join(' · ') || '岗位信息待核对'}</p>
          <h3>{experience.sourceTitle}</h3>
        </div>
        {actions ? <div className={styles.recordActions}>{actions}</div> : null}
      </header>
      <div className={styles.sourceLine}>
        <a
          href={experience.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${experience.sourceTitle}（在新窗口打开来源）`}
        >
          查看原始来源
        </a>
        {experience.occurredOn || !compact ? (
          <span>{experience.occurredOn ? `面试 ${experience.occurredOn}` : '面试日期未知'}</span>
        ) : null}
        {experience.sourcePublishedAt || !compact ? (
          <span>
            {experience.sourcePublishedAt
              ? `发布 ${formatSourceDate(experience.sourcePublishedAt)}`
              : '发布日期未知'}
          </span>
        ) : null}
        <span>检索 {formatSourceDate(experience.sourceRetrievedAt)}</span>
        <span>外部内容 · 未核验</span>
      </div>
      {experience.tags.length > 0 ? (
        <ul className={styles.tags} aria-label="主题标签">
          {experience.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
      {compact && questions.length ? (
        <details className={indexStyles.recordQuestions}>
          <summary>{questions.length} 个面试问题</summary>
          {questionList}
        </details>
      ) : (
        questionList
      )}
    </article>
  );
}
