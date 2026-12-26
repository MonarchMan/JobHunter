'use client';

import {
  canonicalJobFamilies,
  jobDirections,
  normalizeJobTaxonomy,
} from '@jobhunter/recruitment/domain/taxonomy';
import type { CandidateProfileData } from '@jobhunter/user/domain';
import type { ResumeTemplateKey } from '@jobhunter/user/templates';
import type { ReactElement, ReactNode, SyntheticEvent } from 'react';
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import { DatePicker } from '../components/forms/date-picker.js';
import { CascaderField } from '../components/forms/cascader-field.js';
import { SelectField } from '../components/forms/select-field.js';
import { NumberField } from '../components/forms/number-field.js';
import { useToast } from '../components/toast-provider.js';
import { useLeaveConfirmation } from '../components/use-leave-confirmation.js';
import { ResumeTemplateEntry } from './resume-template-entry.js';
import { ResumePolish } from './resume-polish.js';
import { emptyConstraints, MatchingConstraintsFields } from './matching-constraints.js';
import styles from './resume-editor.module.css';

function classNames(...names: readonly (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
import { Icon } from '../components/ui-icon.js';

type Draft = CandidateProfileData;
type Experience = Draft['workExperience'][number];
type Project = Draft['projects'][number];

const emptyEvidence = (): [] => [];
const text = (value: string): string | null => value.trim() || null;
const list = (value: string): string[] =>
  value
    .split(/[，,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

/** 仅处理用户改动的匹配字段，按输入顺序去重，允许从简历逐行粘贴。 */
function keywords(value: string): string[] {
  return [...new Set(list(value.replaceAll('、', '，')))];
}

/** 在原版本中按名称查找，保留未改名技能的等级和证据，新内容不沿用旧证据。 */
function matchingSkills(value: string, saved: Draft['skills']): Draft['skills'] {
  const original = new Map(saved.map((skill) => [skill.name, skill]));
  return keywords(value).map(
    (name) => original.get(name) ?? { name, level: null, evidence: emptyEvidence() },
  );
}

const professionalSkillSentences = (value: string | null | undefined): string[] =>
  (value ?? '')
    .split(/\r?\n|(?<=[。；;])\s*/u)
    .map((item) => item.replace(/^\s*[-•·]\s*/u, '').trim())
    .filter(Boolean);
const fallbackProfessionalSkills = (profile: Draft): string | null => {
  const sentences: string[] = [];
  if (profile.skills.length > 0)
    sentences.push(`技术技能：${profile.skills.map((skill) => skill.name).join('、')}。`);
  if (profile.domains.length > 0) sentences.push(`相关领域：${profile.domains.join('、')}。`);
  return sentences.length > 0 ? sentences.join('\n') : null;
};
const filled = (value: string | null | undefined): value is string => Boolean(value?.trim());
const meaningful = (value: string | null | undefined): value is string =>
  filled(value) && !value.startsWith('待填写');
const dateInputValue = (value: string | null): string =>
  value && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : (value ?? '');
const selectableJobFamilies = canonicalJobFamilies.filter((family) => family !== '其他');
// 按插件声明的父类分组，不对显示名称再次做关键词推断。
const subfamiliesByFamily = new Map<string, string[]>();
for (const { family, name } of jobDirections) {
  const names = subfamiliesByFamily.get(family) ?? [];
  names.push(name);
  subfamiliesByFamily.set(family, names);
}
const targetRoleOptions = [
  { value: '', label: '请选择职位大类' },
  ...selectableJobFamilies.map((family) => ({
    value: family,
    label: family,
    children: [
      { value: `${family}/`, label: '不限' },
      ...(subfamiliesByFamily.get(family) ?? []).map((subfamily) => ({
        value: `${family}/${subfamily}`,
        label: subfamily,
      })),
    ],
  })),
];
const remoteAcceptedOptions = [
  { value: 'unknown', label: '未设置' },
  { value: 'true', label: '接受' },
  { value: 'false', label: '不接受' },
];
const managementExperienceOptions = [
  { value: 'unknown', label: '未设置' },
  { value: 'true', label: '有' },
  { value: 'false', label: '无' },
];
const resumeSections = [
  ['resume-basic', '基本信息'],
  ['resume-intention', '求职意向'],
  ['resume-education', '教育经历'],
  ['resume-work', '工作经历'],
  ['resume-projects', '项目经历'],
  ['resume-works', '作品'],
  ['resume-competitions', '竞赛'],
  ['resume-certificates', '证书'],
  ['resume-languages', '语言能力'],
  ['resume-skills', '专业技能'],
  ['resume-evaluation', '自我评价'],
] as const;
type ResumeSectionId = (typeof resumeSections)[number][0];

function cleanDraft(profile: Draft): Draft {
  return {
    ...profile,
    education: profile.education
      .filter((item) =>
        [item.institution, item.degree, item.field, item.startDate, item.endDate].some(filled),
      )
      .map((item) => ({
        ...item,
        startDate: text(item.startDate ?? ''),
        endDate: text(item.endDate ?? ''),
      })),
    workExperience: profile.workExperience
      .filter(
        (item) =>
          meaningful(item.organization) ||
          meaningful(item.title) ||
          item.highlights.some(filled) ||
          filled(item.startDate) ||
          filled(item.endDate),
      )
      .map((item) => ({
        ...item,
        title: filled(item.title) ? item.title : '待填写职位',
        startDate: text(item.startDate ?? ''),
        endDate: text(item.endDate ?? ''),
      })),
    projects: profile.projects
      .filter(
        (item) =>
          meaningful(item.name) ||
          filled(item.role) ||
          item.highlights.some(filled) ||
          filled(item.startDate) ||
          filled(item.endDate),
      )
      .map((item) => ({
        ...item,
        name: filled(item.name) ? item.name : '待填写项目',
        startDate: text(item.startDate ?? ''),
        endDate: text(item.endDate ?? ''),
      })),
    works: profile.works
      .filter((item) => meaningful(item.name) || filled(item.description) || filled(item.url))
      .map((item) => ({ ...item, name: filled(item.name) ? item.name : '待填写作品' })),
    competitions: profile.competitions
      .filter((item) => meaningful(item.name) || filled(item.award) || filled(item.date))
      .map((item) => ({ ...item, name: filled(item.name) ? item.name : '待填写竞赛' })),
    certificates: profile.certificates
      .filter((item) => meaningful(item.name) || filled(item.issuer) || filled(item.date))
      .map((item) => ({ ...item, name: filled(item.name) ? item.name : '待填写证书' })),
    languages: profile.languages
      .filter((item) => meaningful(item.name) || filled(item.proficiency))
      .map((item) => ({ ...item, name: filled(item.name) ? item.name : '待填写语言' })),
    skills: profile.skills.filter((item) => meaningful(item.name)),
  };
}

/** 旧类别值只归一化到下拉选项，独立意向保留原词、不从类别补齐。 */
function prepareDraft(profile: Draft): Draft {
  // 1、沿用官网同步类别的兼容映射，不改变新增意向字段。
  const targetFamily = normalizeJobTaxonomy(profile.targetRoles[0]).jobFamily;
  // 2、日期与展示草稿继续使用原有规范化规则。
  return {
    ...profile,
    targetRoles: targetFamily === '其他' ? [] : [targetFamily],
    education: profile.education.map((item) => ({
      ...item,
      startDate: dateInputValue(item.startDate),
      endDate: dateInputValue(item.endDate),
    })),
    workExperience: profile.workExperience.map((item) => ({
      ...item,
      startDate: dateInputValue(item.startDate),
      endDate: dateInputValue(item.endDate),
    })),
    projects: profile.projects.map((item) => ({
      ...item,
      startDate: dateInputValue(item.startDate),
      endDate: dateInputValue(item.endDate),
    })),
  };
}

/** 编辑章节只显示标题和字段；章节职责由调用处与字段标签表达。 */
function EditorSection({
  id,
  title,
  children,
}: Readonly<{
  id: string;
  title: string;
  children: ReactNode;
}>): ReactElement {
  return (
    <section className={styles['resume-edit-section']} id={id} aria-labelledby={`${id}-title`}>
      <header>
        <div>
          <h3 id={`${id}-title`}>{title}</h3>
        </div>
      </header>
      {children}
    </section>
  );
}

/** 目录独立跟踪可见章节，滚动切换高亮时不更新整份简历表单。 */
function ResumeSectionNavigation({
  collapsed,
  onCollapsedChange,
}: Readonly<{
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}>): ReactElement {
  const [activeSection, setActiveSection] = useState<ResumeSectionId>('resume-basic');
  useEffect(() => {
    let frame = 0;
    const updateActiveSection = (): void => {
      frame = 0;
      const firstSection = document.getElementById(resumeSections[0][0]);
      const scrollMargin = firstSection
        ? Number.parseFloat(window.getComputedStyle(firstSection).scrollMarginTop) || 0
        : 0;
      const marker = Math.min(window.innerHeight - 1, scrollMargin + 1);
      let currentSection: ResumeSectionId = resumeSections[0][0];
      for (const [section] of resumeSections) {
        const element = document.getElementById(section);
        if (!element || element.getBoundingClientRect().top > marker) break;
        currentSection = section;
      }
      setActiveSection((current) => (current === currentSection ? current : currentSection));
    };
    const scheduleUpdate = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateActiveSection);
    };

    scheduleUpdate();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav
      className={styles['resume-edit-outline']}
      data-resume-edit-outline
      aria-label="在线简历章节"
    >
      <div className={styles['resume-edit-outline-heading']}>
        <strong>章节目录</strong>
        <button
          type="button"
          className={styles['resume-edit-outline-toggle']}
          aria-controls="resume-section-links"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开章节目录' : '收起章节目录'}
          onClick={() => {
            onCollapsedChange(!collapsed);
          }}
        >
          {collapsed ? '展开' : '收起'}
        </button>
      </div>
      <div
        id="resume-section-links"
        className={styles['resume-edit-outline-links']}
        hidden={collapsed}
      >
        {resumeSections.map(([href, label]) => (
          <a
            key={href}
            href={`#${href}`}
            aria-current={activeSection === href ? 'location' : undefined}
            onClick={(event) => {
              event.preventDefault();
              window.history.pushState(null, '', `#${href}`);
              document.getElementById(href)?.scrollIntoView({ block: 'start' });
              setActiveSection(href);
            }}
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
}: Readonly<{
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  type?: 'text' | 'email' | 'tel' | 'url' | 'date';
}>): ReactElement {
  return (
    <label>
      {label}
      <input
        type={type}
        lang={type === 'date' ? 'en-CA' : undefined}
        value={type === 'date' ? dateInputValue(value) : (value ?? '')}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(text(event.currentTarget.value));
        }}
      />
    </label>
  );
}

function IsoDateInput({
  label,
  value,
  onChange,
}: Readonly<{
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}>): ReactElement {
  return (
    <DatePicker
      compact
      label={label}
      value={dateInputValue(value)}
      onChange={(date) => {
        onChange(text(date));
      }}
    />
  );
}

function DateRangeField({
  start,
  end,
  onStartChange,
  onEndChange,
}: Readonly<{
  start: string | null;
  end: string | null;
  onStartChange: (value: string | null) => void;
  onEndChange: (value: string | null) => void;
}>): ReactElement {
  const titleId = useId();
  return (
    <div
      className={styles['resume-date-range']}
      data-resume-date-range
      role="group"
      aria-labelledby={titleId}
    >
      <span className={styles['resume-date-range-title']} data-resume-date-range-title id={titleId}>
        起止时间
      </span>
      <div className={styles['resume-date-range-controls']}>
        <IsoDateInput label="开始日期" value={start} onChange={onStartChange} />
        <span aria-hidden="true">—</span>
        <IsoDateInput label="结束日期" value={end} onChange={onEndChange} />
      </div>
    </div>
  );
}

function Repeater({
  title,
  count,
  onAdd,
  children,
}: Readonly<{
  title: string;
  count: number;
  onAdd: () => void;
  children: ReactNode;
}>): ReactElement {
  return (
    <div className={styles['resume-repeater']}>
      <div className={styles['resume-repeater-heading']}>
        <span>{count ? `${String(count)} 项` : '尚未填写'}</span>
        <button type="button" className="button-secondary" onClick={onAdd}>
          ＋ 添加{title}
        </button>
      </div>
      {children}
    </div>
  );
}

/** 以垃圾桶图标删除单个条目，保留具体条目名称供辅助技术和悬停识别。 */
function RemoveButton({
  label,
  onRemove,
}: Readonly<{ label: string; onRemove: () => void }>): ReactElement {
  return (
    <button
      type="button"
      className={styles['resume-remove']}
      onClick={onRemove}
      aria-label={`删除${label}`}
      title={`删除${label}`}
    >
      <Icon name="trash" />
    </button>
  );
}

function PreviewSection({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): ReactElement {
  return (
    <section className={styles['resume-preview-section']}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function PreviewEntries({
  entries,
}: Readonly<{
  entries: readonly { title: string; meta?: string; detail?: readonly string[] }[];
}>): ReactElement {
  return (
    <div className={styles['resume-preview-entries']}>
      {entries.map((entry, index) => (
        <article key={`${entry.title}-${String(index)}`}>
          <div>
            <strong>{entry.title}</strong>
            {entry.meta ? <span>{entry.meta}</span> : null}
          </div>
          {entry.detail?.length ? (
            <ul>
              {entry.detail.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function ResumePreview({ draft: source }: Readonly<{ draft: Draft }>): ReactElement {
  const draft = cleanDraft(source);
  // 与模板预览一致，旧资料缺失正文时才生成摘要，不将展示用的摘要写回草稿。
  const professionalSkills = draft.professionalSkills ?? fallbackProfessionalSkills(draft);
  const basic = [
    draft.basicInfo.phone,
    draft.basicInfo.email,
    draft.basicInfo.location,
    draft.basicInfo.website,
  ].filter(filled);
  const intentions = [
    ...draft.targetRoles,
    ...(draft.intendedRoles ?? []),
    ...draft.preferences.locations,
    ...draft.preferences.employmentTypes,
  ];
  return (
    <article className={styles['resume-preview-paper']}>
      {filled(draft.basicInfo.name) || basic.length ? (
        <header className={styles['resume-preview-person']}>
          <div>{filled(draft.basicInfo.name) ? <h2>{draft.basicInfo.name}</h2> : null}</div>
          {basic.length ? <p>{basic.join(' · ')}</p> : null}
        </header>
      ) : null}
      {intentions.length ? (
        <PreviewSection title="求职意向">
          <p>{intentions.join(' · ')}</p>
        </PreviewSection>
      ) : null}
      {draft.education.length ? (
        <PreviewSection title="教育经历">
          <PreviewEntries
            entries={draft.education.map((item) => ({
              title: item.institution ?? '',
              meta: [
                item.degree,
                item.field,
                item.startDate && item.endDate
                  ? `${item.startDate} — ${item.endDate}`
                  : (item.startDate ?? item.endDate),
              ]
                .filter(filled)
                .join(' · '),
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.workExperience.length ? (
        <PreviewSection title="实习与工作经历">
          <PreviewEntries
            entries={draft.workExperience.map((item) => ({
              title: [item.organization, item.title].filter(filled).join(' · '),
              meta: [item.startDate, item.endDate].filter(filled).join(' — '),
              detail: item.highlights,
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.projects.length ? (
        <PreviewSection title="项目经历">
          <PreviewEntries
            entries={draft.projects.map((item) => ({
              title: item.name,
              meta: [item.role, [item.startDate, item.endDate].filter(filled).join(' — ')]
                .filter(filled)
                .join(' · '),
              detail: item.highlights,
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.works.length ? (
        <PreviewSection title="作品">
          <PreviewEntries
            entries={draft.works.map((item) => ({
              title: item.name,
              ...(item.url ? { meta: item.url } : {}),
              detail: filled(item.description) ? [item.description] : [],
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.competitions.length ? (
        <PreviewSection title="竞赛">
          <PreviewEntries
            entries={draft.competitions.map((item) => ({
              title: item.name,
              meta: [item.award, item.date].filter(filled).join(' · '),
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.certificates.length ? (
        <PreviewSection title="证书">
          <PreviewEntries
            entries={draft.certificates.map((item) => ({
              title: item.name,
              meta: [item.issuer, item.date].filter(filled).join(' · '),
            }))}
          />
        </PreviewSection>
      ) : null}
      {draft.languages.length ? (
        <PreviewSection title="语言能力">
          <p>
            {draft.languages
              .map((item) => [item.name, item.proficiency].filter(filled).join(' · '))
              .join('　')}
          </p>
        </PreviewSection>
      ) : null}
      {filled(professionalSkills) ? (
        <PreviewSection title="专业技能">
          <ul className={styles['resume-preview-skills']}>
            {professionalSkillSentences(professionalSkills).map((skill) => (
              <li key={skill}>{skill}</li>
            ))}
          </ul>
        </PreviewSection>
      ) : null}
      {filled(draft.selfEvaluation) ? (
        <PreviewSection title="自我评价">
          <p className={styles['resume-preview-copy']}>{draft.selfEvaluation}</p>
        </PreviewSection>
      ) : null}
    </article>
  );
}

function PreviewDialog({
  draft,
  onClose,
}: Readonly<{ draft: Draft; onClose: () => void }>): ReactElement {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !panel.current) return;
      const focusable = [
        ...panel.current.querySelectorAll<HTMLElement>(
          'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => !element.hasAttribute('disabled'));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === panel.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', keydown);
    };
  }, [onClose]);
  return createPortal(
    <div className={styles['resume-preview-backdrop']} data-resume-preview-backdrop>
      <div
        ref={panel}
        className={styles['resume-preview-dialog']}
        data-resume-preview-dialog
        role="dialog"
        aria-modal="true"
        aria-labelledby="resume-preview-title"
        tabIndex={-1}
      >
        <header>
          <div>
            <h2 id="resume-preview-title">简历预览</h2>
          </div>
          <button
            type="button"
            className="button-close"
            onClick={onClose}
            aria-label="关闭预览"
            title="关闭预览"
          >
            <Icon name="close" />
          </button>
        </header>
        <div className={styles['resume-preview-scroll']} data-resume-preview-scroll>
          <ResumePreview draft={draft} />
        </div>
        <footer>
          <span>空白章节已自动隐藏</span>
          <button type="button" className="button-secondary" onClick={onClose}>
            返回编辑
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** 仅用于招聘平台列表预筛，空条件不限制采集。 */
type PlatformFilters = NonNullable<Draft['preferences']['platformFilters']>;

const emptyPlatformFilters: PlatformFilters = {
  blockedCompanies: [],
  excludedTitleTerms: [],
  recruitmentCategories: [],
  minMonthlySalary: null,
  maxMonthlySalary: null,
};

/** 与普通求职偏好分开编辑，清空时也提交完整对象以覆盖上一版本。 */
function PlatformFilterFields({
  value = emptyPlatformFilters,
  onChange,
}: Readonly<{
  value: PlatformFilters | undefined;
  onChange: (next: PlatformFilters) => void;
}>): ReactElement {
  // 1、保留刚输入的分隔符，只有写入资料草稿时才拆分、去重。
  const [raw, setRaw] = useState(() => ({
    blockedCompanies: value.blockedCompanies.join('，'),
    excludedTitleTerms: value.excludedTitleTerms.join('，'),
  }));
  // 2、允许单边月薪，两个边界均明确时才比较。
  const { minMonthlySalary, maxMonthlySalary, recruitmentCategories } = value;
  const inverted =
    minMonthlySalary !== null && maxMonthlySalary !== null && minMonthlySalary > maxMonthlySalary;
  return (
    <fieldset className={styles.platformFilters}>
      <legend>招聘平台筛选</legend>
      <div className={styles['resume-field-grid']}>
        {(
          [
            ['blockedCompanies', '屏蔽公司全名'],
            ['excludedTitleTerms', '职位标题排除词'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              value={raw[key]}
              placeholder="多个用逗号分隔"
              onChange={(event) => {
                const input = event.currentTarget.value;
                setRaw({ ...raw, [key]: input });
                onChange({ ...value, [key]: keywords(input) });
              }}
            />
          </label>
        ))}
        {(
          [
            ['minMonthlySalary', '最低月薪（元）'],
            ['maxMonthlySalary', '最高月薪（元）'],
          ] as const
        ).map(([key, label]) => {
          const salary = value[key];
          const invalid = salary !== null && (!Number.isSafeInteger(salary) || salary < 0);
          const error = invalid
            ? '月薪应为非负整数。'
            : key === 'maxMonthlySalary' && inverted
              ? '月薪上限不能低于下限。'
              : null;
          return (
            <label key={key}>
              {label}
              <NumberField
                label={label}
                min="0"
                step="1"
                value={salary ?? ''}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? key : undefined}
                onChange={(event) => {
                  const input = event.currentTarget.value;
                  onChange({ ...value, [key]: input ? Number(input) : null });
                }}
              />
              {error ? (
                <span className="risk" id={key}>
                  {error}
                </span>
              ) : null}
            </label>
          );
        })}
        <fieldset
          className={classNames(styles['resume-checkbox-group'], styles['resume-wide-field'])}
        >
          <legend>招聘类型</legend>
          {(
            [
              ['internship', '实习'],
              ['campus', '校招'],
              ['social', '社招'],
            ] as const
          ).map(([category, label]) => (
            <label key={category}>
              <input
                type="checkbox"
                checked={recruitmentCategories.includes(category)}
                onChange={(event) => {
                  onChange({
                    ...value,
                    recruitmentCategories: event.currentTarget.checked
                      ? [...recruitmentCategories, category]
                      : recruitmentCategories.filter((item) => item !== category),
                  });
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
    </fieldset>
  );
}

/** “我的”切换到应聘进展或另一个档案时会卸载简历编辑器，目录和版本分页仍可直接使用。 */
function leavesResume(destination: URL): boolean {
  const current = new URL(window.location.href);
  return (
    destination.searchParams.get('tab') === 'applications' ||
    destination.searchParams.get('profile') !== current.searchParams.get('profile')
  );
}

export function ResumeEditor({
  templateOptions,
  profileId,
  versionId,
  profile,
}: Readonly<{
  profileId: string;
  versionId: string;
  profile: Draft;
  templateOptions: readonly { value: ResumeTemplateKey; label: string }[];
}>): ReactElement {
  const router = useRouter();
  const { showToast } = useToast();
  const initialDraft = useMemo(() => prepareDraft(profile), [profile]);
  const [draft, setDraft] = useState(initialDraft);
  const [intendedRolesText, setIntendedRolesText] = useState(() =>
    (profile.intendedRoles ?? []).join('，'),
  );
  const [saving, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(false);
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const previewButton = useRef<HTMLButtonElement>(null);
  const baseline = useMemo(() => JSON.stringify(cleanDraft(initialDraft)), [initialDraft]);
  const dirty = useMemo(
    () => !saved && draft !== initialDraft && JSON.stringify(cleanDraft(draft)) !== baseline,
    [baseline, draft, initialDraft, saved],
  );

  useEffect(() => {
    // 资料流式挂载可能晚于 URL 锚点生效，挂载后补做一次章节定位。
    const section = window.location.hash.slice(1);
    if (resumeSections.some(([id]) => id === section)) {
      document.getElementById(section)?.scrollIntoView({ block: 'start' });
    }
  }, []);

  useLeaveConfirmation(dirty, '简历尚未保存，确定放弃修改并离开吗？', leavesResume);

  const updateArray = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const save = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    // 1、资格和平台筛选字段的应用内校验先于请求，保留草稿并聚焦首个错误。
    const invalid = event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (invalid) {
      setFeedback({ kind: 'error', text: '请先修正标记的字段。' });
      invalid.focus();
      return;
    }
    // 2. 沿用整份版本保存，失败不清空用户输入。
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/profile', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({
          kind: 'replace',
          profileId,
          expectedVersionId: versionId,
          profile: cleanDraft(draft),
        }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? '结构化简历保存失败。');
      setSaved(true);
      // 保存会替换版本及表单，提示与刷新一起提交，避免下一次输入被迟到的快照覆盖。
      startRefresh(() => {
        router.refresh();
        showToast('结构化简历已保存为新版本。');
      });
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : '结构化简历保存失败。',
      });
      setBusy(false);
    }
  };
  const closePreview = (): void => {
    setPreview(false);
    window.setTimeout(() => previewButton.current?.focus(), 0);
  };

  // 保存表单后创建新的画像版本；资格信息留空表示待确认，随简历统一提交。
  return (
    <form
      className={classNames(styles['structured-resume'], styles['resume-editor-form'])}
      data-resume-editor
      inert={busy}
      aria-busy={busy}
      onSubmit={(event) => {
        void save(event);
      }}
      noValidate
    >
      <header className={styles['structured-resume-heading']} data-resume-editor-heading>
        <div>
          <h2>在线简历</h2>
        </div>
        <span className="status status-succeeded">可编辑</span>
      </header>
      <ResumePolish
        profileId={profileId}
        versionId={versionId}
        draft={draft}
        hasUnsavedChanges={dirty}
        onApply={(result, sections) => {
          setDraft((current) => ({
            ...current,
            workExperience:
              sections.includes('workExperience') && result.workExperience
                ? current.workExperience.map((item, index) => ({
                    ...item,
                    highlights: result.workExperience?.[index] ?? item.highlights,
                  }))
                : current.workExperience,
            projects:
              sections.includes('projects') && result.projects
                ? current.projects.map((item, index) => ({
                    ...item,
                    highlights: result.projects?.[index] ?? item.highlights,
                  }))
                : current.projects,
          }));
          setSaved(false);
        }}
      />
      <div
        className={classNames(
          styles['resume-editor-layout'],
          outlineCollapsed && styles['is-outline-collapsed'],
        )}
      >
        <ResumeSectionNavigation
          collapsed={outlineCollapsed}
          onCollapsedChange={setOutlineCollapsed}
        />

        <div className={styles['resume-edit-document']} data-resume-edit-document>
          <EditorSection id="resume-basic" title="基本信息">
            <div className={styles['resume-field-grid']}>
              <Field
                label="姓名"
                value={draft.basicInfo.name}
                onChange={(name) => {
                  setDraft((current) => ({
                    ...current,
                    basicInfo: { ...current.basicInfo, name },
                  }));
                }}
                placeholder="请输入姓名"
              />
              <Field
                label="手机号码"
                type="tel"
                value={draft.basicInfo.phone}
                onChange={(phone) => {
                  setDraft((current) => ({
                    ...current,
                    basicInfo: { ...current.basicInfo, phone },
                  }));
                }}
              />
              <Field
                label="邮箱"
                type="email"
                value={draft.basicInfo.email}
                onChange={(email) => {
                  setDraft((current) => ({
                    ...current,
                    basicInfo: { ...current.basicInfo, email },
                  }));
                }}
              />
              <Field
                label="所在城市"
                value={draft.basicInfo.location}
                onChange={(location) => {
                  setDraft((current) => ({
                    ...current,
                    basicInfo: { ...current.basicInfo, location },
                  }));
                }}
              />
              <Field
                label="个人主页"
                type="url"
                value={draft.basicInfo.website}
                onChange={(website) => {
                  setDraft((current) => ({
                    ...current,
                    basicInfo: { ...current.basicInfo, website },
                  }));
                }}
              />
            </div>
          </EditorSection>

          <EditorSection id="resume-intention" title="求职意向">
            <div className={classNames(styles['resume-field-grid'], styles.intentionFields)}>
              <label className={styles['resume-wide-field']}>
                意向岗位
                <input
                  name="intendedRoles"
                  value={intendedRolesText}
                  maxLength={1000}
                  placeholder="填写具体职位名称，多个岗位用逗号分隔"
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setIntendedRolesText(value);
                    updateArray('intendedRoles', list(value));
                  }}
                />
              </label>
              <label>
                职位类别
                <CascaderField
                  columns
                  name="jobCategory"
                  label="职位类别"
                  options={targetRoleOptions}
                  value={
                    draft.targetRoles[0]
                      ? `${draft.targetRoles[0]}/${draft.matchingConstraints?.targetSubfamily ?? ''}`
                      : ''
                  }
                  onValueChange={(value) => {
                    // 1、只有两级选择完成才同步更新类别与细分，不携带旧类别的子项。
                    const [family, subfamily] = value.split('/');
                    setDraft((current) => ({
                      ...current,
                      targetRoles: family ? [family] : [],
                      matchingConstraints: {
                        ...(current.matchingConstraints ?? emptyConstraints),
                        targetSubfamily: text(subfamily ?? ''),
                      },
                    }));
                  }}
                />
              </label>
              <MatchingConstraintsFields
                value={draft.matchingConstraints}
                onChange={(value) => {
                  updateArray('matchingConstraints', value);
                }}
              />
              <label>
                期望地点
                <input
                  value={draft.preferences.locations.join('，')}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      preferences: {
                        ...current.preferences,
                        locations: list(event.currentTarget.value),
                      },
                    }));
                  }}
                />
              </label>
              <label>
                用工类型
                <input
                  value={draft.preferences.employmentTypes.join('，')}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      preferences: {
                        ...current.preferences,
                        employmentTypes: list(event.currentTarget.value),
                      },
                    }));
                  }}
                />
              </label>
              <label>
                排除关键词
                <input
                  value={draft.preferences.excludedTerms.join('，')}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      preferences: {
                        ...current.preferences,
                        excludedTerms: list(event.currentTarget.value),
                      },
                    }));
                  }}
                />
              </label>
              <label>
                接受远程
                <SelectField
                  name="remoteAccepted"
                  label="接受远程"
                  options={remoteAcceptedOptions}
                  value={
                    draft.preferences.remoteAccepted === null
                      ? 'unknown'
                      : String(draft.preferences.remoteAccepted)
                  }
                  onValueChange={(value) => {
                    setDraft((current) => ({
                      ...current,
                      preferences: {
                        ...current.preferences,
                        remoteAccepted: value === 'unknown' ? null : value === 'true',
                      },
                    }));
                  }}
                />
              </label>
              <label>
                经验年限
                <NumberField
                  label="经验年限"
                  min="0"
                  step="0.5"
                  value={draft.yearsOfExperience ?? ''}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    updateArray('yearsOfExperience', value ? Number(value) : null);
                  }}
                />
              </label>
              <label>
                管理经验
                <SelectField
                  name="managementExperience"
                  label="管理经验"
                  options={managementExperienceOptions}
                  value={
                    draft.managementExperience === null
                      ? 'unknown'
                      : String(draft.managementExperience)
                  }
                  onValueChange={(value) => {
                    updateArray(
                      'managementExperience',
                      value === 'unknown' ? null : value === 'true',
                    );
                  }}
                />
              </label>
              <fieldset
                className={classNames(styles['resume-checkbox-group'], styles['resume-wide-field'])}
              >
                <legend>期望公司规模</legend>
                {(
                  [
                    ['large', '大型企业'],
                    ['medium', '中型企业'],
                    ['other', '其他规模'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      checked={draft.preferences.companySizes.includes(value)}
                      onChange={(event) => {
                        setDraft((current) => ({
                          ...current,
                          preferences: {
                            ...current.preferences,
                            companySizes: event.currentTarget.checked
                              ? [...current.preferences.companySizes, value]
                              : current.preferences.companySizes.filter((item) => item !== value),
                          },
                        }));
                      }}
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            </div>
            <PlatformFilterFields
              value={draft.preferences.platformFilters}
              onChange={(platformFilters) => {
                updateArray('preferences', { ...draft.preferences, platformFilters });
              }}
            />
          </EditorSection>

          <EditorSection id="resume-education" title="教育经历">
            <Repeater
              title="教育经历"
              count={draft.education.length}
              onAdd={() => {
                updateArray('education', [
                  ...draft.education,
                  {
                    institution: null,
                    degree: null,
                    field: null,
                    startDate: null,
                    endDate: null,
                    evidence: emptyEvidence(),
                  },
                ]);
              }}
            >
              {draft.education.map((item, index) => (
                <div className={styles['resume-edit-entry']} key={index}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div className={styles['resume-field-grid']}>
                    <Field
                      label="学校"
                      value={item.institution}
                      onChange={(institution) => {
                        const next = [...draft.education];
                        next[index] = { ...item, institution };
                        updateArray('education', next);
                      }}
                    />
                    <Field
                      label="学历"
                      value={item.degree}
                      onChange={(degree) => {
                        const next = [...draft.education];
                        next[index] = { ...item, degree };
                        updateArray('education', next);
                      }}
                    />
                    <Field
                      label="专业"
                      value={item.field}
                      onChange={(field) => {
                        const next = [...draft.education];
                        next[index] = { ...item, field };
                        updateArray('education', next);
                      }}
                    />
                    <DateRangeField
                      start={item.startDate}
                      end={item.endDate}
                      onStartChange={(startDate) => {
                        const next = [...draft.education];
                        next[index] = { ...item, startDate };
                        updateArray('education', next);
                      }}
                      onEndChange={(endDate) => {
                        const next = [...draft.education];
                        next[index] = { ...item, endDate };
                        updateArray('education', next);
                      }}
                    />
                  </div>
                  <RemoveButton
                    label={`第 ${String(index + 1)} 段教育经历`}
                    onRemove={() => {
                      updateArray(
                        'education',
                        draft.education.filter((_, position) => position !== index),
                      );
                    }}
                  />
                </div>
              ))}
            </Repeater>
          </EditorSection>

          <ExperienceEditor
            id="resume-work"
            title="实习与工作经历"
            entries={draft.workExperience}
            onChange={(value) => {
              updateArray('workExperience', value);
            }}
          />
          <ProjectEditor
            entries={draft.projects}
            onChange={(value) => {
              updateArray('projects', value);
            }}
          />
          <SimpleRepeater
            id="resume-works"
            title="作品"
            itemLabel="作品"
            items={draft.works}
            fields={[
              ['name', '作品名称'],
              ['description', '作品说明'],
              ['url', '作品链接'],
            ]}
            onChange={(value) => {
              updateArray('works', value as Draft['works']);
            }}
          />
          <SimpleRepeater
            id="resume-competitions"
            title="竞赛"
            itemLabel="竞赛"
            items={draft.competitions}
            fields={[
              ['name', '竞赛名称'],
              ['award', '奖项'],
              ['date', '获奖时间'],
            ]}
            onChange={(value) => {
              updateArray('competitions', value as Draft['competitions']);
            }}
          />
          <SimpleRepeater
            id="resume-certificates"
            title="证书"
            itemLabel="证书"
            items={draft.certificates}
            fields={[
              ['name', '证书名称'],
              ['issuer', '颁发机构'],
              ['date', '取得时间'],
            ]}
            onChange={(value) => {
              updateArray('certificates', value as Draft['certificates']);
            }}
          />
          <SimpleRepeater
            id="resume-languages"
            title="语言能力"
            itemLabel="语言"
            items={draft.languages}
            fields={[
              ['name', '语言'],
              ['proficiency', '熟练程度 / 成绩'],
            ]}
            onChange={(value) => {
              updateArray('languages', value as Draft['languages']);
            }}
          />

          <EditorSection id="resume-skills" title="专业技能">
            <textarea
              aria-label="专业技能"
              className={classNames('resize-none', styles['resume-professional-skills'])}
              rows={8}
              value={draft.professionalSkills ?? ''}
              onChange={(event) => {
                updateArray('professionalSkills', text(event.currentTarget.value));
              }}
              placeholder={
                fallbackProfessionalSkills(draft) ??
                '例如：熟练使用 TypeScript 与 React，具备大模型应用、Agent 工作流和评测体系建设经验……'
              }
            />
            <details className={styles.matchingFields}>
              <summary>职位匹配信息</summary>
              <div className={styles['resume-field-grid']}>
                <label>
                  匹配技能
                  <textarea
                    rows={3}
                    defaultValue={profile.skills.map((skill) => skill.name).join('、')}
                    placeholder="多个技能用逗号或换行分隔"
                    onChange={(event) => {
                      updateArray(
                        'skills',
                        matchingSkills(event.currentTarget.value, profile.skills),
                      );
                    }}
                  />
                </label>
                <label>
                  行业领域
                  <textarea
                    rows={3}
                    defaultValue={profile.domains.join('、')}
                    placeholder="多个领域用逗号或换行分隔"
                    onChange={(event) => {
                      updateArray('domains', keywords(event.currentTarget.value));
                    }}
                  />
                </label>
              </div>
            </details>
          </EditorSection>
          <EditorSection id="resume-evaluation" title="自我评价">
            <textarea
              aria-label="自我评价"
              className="resize-none"
              rows={7}
              value={draft.selfEvaluation ?? ''}
              onChange={(event) => {
                updateArray('selfEvaluation', text(event.currentTarget.value));
              }}
              placeholder="建议控制在 200–400 字"
            />
          </EditorSection>
        </div>
      </div>

      {feedback ? (
        <p
          className={`form-feedback ${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </p>
      ) : null}
      <footer className={styles['resume-editor-actions']} data-resume-editor-actions>
        {dirty ? <span>有尚未保存的修改</span> : null}
        <div>
          <ResumeTemplateEntry profileId={profileId} options={templateOptions} dirty={dirty} />
          <button
            ref={previewButton}
            type="button"
            className="button-secondary"
            onClick={() => {
              setPreview(true);
            }}
          >
            预览
          </button>
          <button type="submit" aria-label="保存简历" disabled={busy}>
            {busy ? '正在保存…' : '保存'}
          </button>
        </div>
      </footer>
      {preview ? <PreviewDialog draft={draft} onClose={closePreview} /> : null}
    </form>
  );
}

/** 编辑工作经历，职责、产出及量化结果由各条经历的描述字段承载。 */
function ExperienceEditor({
  id,
  title,
  entries,
  onChange,
}: Readonly<{
  id: string;
  title: string;
  entries: readonly Experience[];
  onChange: (value: Experience[]) => void;
}>): ReactElement {
  return (
    <EditorSection id={id} title={title}>
      <Repeater
        title="经历"
        count={entries.length}
        onAdd={() => {
          onChange([
            ...entries,
            {
              organization: null,
              title: '待填写职位',
              startDate: null,
              endDate: null,
              highlights: [],
              evidence: emptyEvidence(),
            },
          ]);
        }}
      >
        {entries.map((item, index) => (
          <div className={styles['resume-edit-entry']} key={index}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles['resume-field-grid']}>
              <Field
                label="公司 / 组织"
                value={item.organization}
                onChange={(organization) => {
                  const next = [...entries];
                  next[index] = { ...item, organization };
                  onChange(next);
                }}
              />
              <label>
                职位
                <input
                  value={item.title}
                  onChange={(event) => {
                    const next = [...entries];
                    next[index] = { ...item, title: event.currentTarget.value };
                    onChange(next);
                  }}
                />
              </label>
              <DateRangeField
                start={item.startDate}
                end={item.endDate}
                onStartChange={(startDate) => {
                  const next = [...entries];
                  next[index] = { ...item, startDate };
                  onChange(next);
                }}
                onEndChange={(endDate) => {
                  const next = [...entries];
                  next[index] = { ...item, endDate };
                  onChange(next);
                }}
              />
              <label className={styles['resume-wide-field']}>
                成果与职责
                <textarea
                  className="resize-none"
                  rows={4}
                  value={item.highlights.join('\n')}
                  onChange={(event) => {
                    const next = [...entries];
                    next[index] = { ...item, highlights: list(event.currentTarget.value) };
                    onChange(next);
                  }}
                />
              </label>
            </div>
            <RemoveButton
              label={`第 ${String(index + 1)} 段工作经历`}
              onRemove={() => {
                onChange(entries.filter((_, position) => position !== index));
              }}
            />
          </div>
        ))}
      </Repeater>
    </EditorSection>
  );
}

function ProjectEditor({
  entries,
  onChange,
}: Readonly<{ entries: readonly Project[]; onChange: (value: Project[]) => void }>): ReactElement {
  return (
    <EditorSection id="resume-projects" title="项目经历">
      <Repeater
        title="项目"
        count={entries.length}
        onAdd={() => {
          onChange([
            ...entries,
            {
              name: '待填写项目',
              role: null,
              startDate: null,
              endDate: null,
              highlights: [],
              evidence: emptyEvidence(),
            },
          ]);
        }}
      >
        {entries.map((item, index) => (
          <div className={styles['resume-edit-entry']} key={index}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles['resume-field-grid']}>
              <label>
                项目名称
                <input
                  value={item.name}
                  onChange={(event) => {
                    const next = [...entries];
                    next[index] = { ...item, name: event.currentTarget.value };
                    onChange(next);
                  }}
                />
              </label>
              <Field
                label="项目角色"
                value={item.role}
                onChange={(role) => {
                  const next = [...entries];
                  next[index] = { ...item, role };
                  onChange(next);
                }}
              />
              <Field
                label="本地路径"
                value={item.local_path ?? null}
                onChange={(local_path) => {
                  const next = [...entries];
                  next[index] = { ...item, local_path };
                  onChange(next);
                }}
              />
              <DateRangeField
                start={item.startDate}
                end={item.endDate}
                onStartChange={(startDate) => {
                  const next = [...entries];
                  next[index] = { ...item, startDate };
                  onChange(next);
                }}
                onEndChange={(endDate) => {
                  const next = [...entries];
                  next[index] = { ...item, endDate };
                  onChange(next);
                }}
              />
              <label className={styles['resume-wide-field']}>
                项目描述
                <textarea
                  className="resize-none"
                  rows={4}
                  value={item.highlights.join('\n')}
                  onChange={(event) => {
                    const next = [...entries];
                    next[index] = { ...item, highlights: list(event.currentTarget.value) };
                    onChange(next);
                  }}
                />
              </label>
            </div>
            <RemoveButton
              label={`第 ${String(index + 1)} 个项目`}
              onRemove={() => {
                onChange(entries.filter((_, position) => position !== index));
              }}
            />
          </div>
        ))}
      </Repeater>
    </EditorSection>
  );
}

type SimpleItem = Record<string, string | null>;
/** 按字段定义编辑作品、竞赛、证书和语言列表，不额外重复字段含义。 */
function SimpleRepeater({
  id,
  title,
  itemLabel,
  items,
  fields,
  onChange,
}: Readonly<{
  id: string;
  title: string;
  itemLabel: string;
  items: readonly SimpleItem[];
  fields: readonly (readonly [string, string])[];
  onChange: (value: SimpleItem[]) => void;
}>): ReactElement {
  return (
    <EditorSection id={id} title={title}>
      <Repeater
        title={itemLabel}
        count={items.length}
        onAdd={() => {
          onChange([
            ...items,
            Object.fromEntries(
              fields.map(([key]) => [key, key === 'name' ? `待填写${itemLabel}` : null]),
            ),
          ]);
        }}
      >
        {items.map((item, index) => (
          <div className={styles['resume-edit-entry']} key={index}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles['resume-field-grid']}>
              {fields.map(([key, label]) => (
                <Field
                  key={key}
                  label={label}
                  type={key === 'date' ? 'date' : 'text'}
                  value={item[key] ?? null}
                  onChange={(value) => {
                    const next = [...items];
                    next[index] = { ...item, [key]: value };
                    onChange(next);
                  }}
                />
              ))}
            </div>
            <RemoveButton
              label={`第 ${String(index + 1)} 项${itemLabel}`}
              onRemove={() => {
                onChange(items.filter((_, position) => position !== index));
              }}
            />
          </div>
        ))}
      </Repeater>
    </EditorSection>
  );
}
