'use client';

import type { SystemSettings } from '@jobhunter/recruitment/settings';
import type { WebSettingsMutation } from '@jobhunter/recruitment/contracts/web';
import type { ReactElement, ReactNode } from 'react';
import { useId, useState } from 'react';
import { mutationHeaders } from '../../src/client/csrf.js';
import { SelectField } from '../components/forms/select-field.js';
import { TimePicker } from '../components/forms/time-picker.js';
import { useToast } from '../components/toast-provider.js';
import { Icon } from '../components/ui-icon.js';
import { useSettingsForm } from './settings-save.js';
import styles from './workflow-settings.module.css';

interface SettingsFormProperties {
  readonly settings: SystemSettings;
}

interface ApiFailure {
  readonly error?: { readonly message?: string };
}

/** 标题为同组控件提供可访问名称，窄屏时移到控件上方。 */
function PreferenceGroup({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): ReactElement {
  const titleId = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      <div className={styles.controls}>{children}</div>
    </div>
  );
}

/** 整行可点，保留复选框的键盘操作，并单独读出可选的影响说明。 */
function PreferenceToggle({
  title,
  description,
  checked,
  onChange,
}: Readonly<{
  title: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}>): ReactElement {
  const descriptionId = useId();
  return (
    <label className={styles.toggleRow}>
      <span className={styles.rowCopy}>
        <strong>{title}</strong>
        {description && <small id={descriptionId}>{description}</small>}
      </span>
      <input
        type="checkbox"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
    </label>
  );
}

/** 编辑本地工作流偏好，一次提交渠道、自动化和职位列表的当前选择。 */
export function SettingsForm({ settings }: SettingsFormProperties): ReactElement {
  const [sourceSyncChannel, setSourceSyncChannel] = useState(settings.sourceSync.channel);
  const [sourceCategoryFilterEnabled, setSourceCategoryFilterEnabled] = useState(
    settings.sourceSync.categoryFilterEnabled,
  );
  const [syncEnabled, setSyncEnabled] = useState(settings.sourceAutomation.enabled);
  const [syncFrequency, setSyncFrequency] = useState(settings.sourceAutomation.frequency);
  const [syncTime, setSyncTime] = useState(settings.sourceAutomation.time);
  const [rulesEnabled, setRulesEnabled] = useState(settings.matchingAutomation.rulesEnabled);
  const [modelSelected, setModelSelected] = useState(settings.matchingAutomation.modelEnabled);
  const [adviceSelected, setAdviceSelected] = useState(settings.matchingAutomation.adviceEnabled);
  const [showModelSettingsLink, setShowModelSettingsLink] = useState(false);
  const modelEnabled = settings.analysisModelAvailable && modelSelected;
  const adviceEnabled = settings.analysisModelAvailable && adviceSelected;
  const scoreEnabled = rulesEnabled || modelEnabled;
  const [defaultSort, setDefaultSort] = useState(settings.jobListPreferences.defaultSort);
  const [rememberFilters, setRememberFilters] = useState(
    settings.jobListPreferences.rememberFilters,
  );
  const [aiStreamOutput, setAiStreamOutput] = useState(settings.aiConversations.streamOutput);
  const { showToast } = useToast();
  const draft: WebSettingsMutation = {
    sourceSyncChannel,
    sourceCategoryFilterEnabled,
    sourceAutomationEnabled: syncEnabled,
    sourceAutomationFrequency: syncFrequency,
    sourceAutomationTime: syncTime,
    automaticRuleScoringEnabled: rulesEnabled,
    automaticModelScoringEnabled: modelEnabled,
    automaticAdviceEnabled: adviceEnabled,
    defaultJobSort: defaultSort,
    rememberJobFilters: rememberFilters,
    aiStreamOutputEnabled: aiStreamOutput,
  };
  const [saved, setSaved] = useState(draft);
  const dirty = (Object.keys(draft) as (keyof WebSettingsMutation)[]).some(
    (key) => draft[key] !== saved[key],
  );
  const form = useSettingsForm('工作流偏好', dirty, async () => {
    const response = await fetch('/api/settings', {
      method: 'PATCH',
      headers: await mutationHeaders(),
      body: JSON.stringify(draft),
    });
    const body = (await response.json()) as ApiFailure;
    if (!response.ok) throw new Error(body.error?.message ?? '设置保存失败。');
    setSaved(draft);
  });

  /** 阻止在缺少有效模型时开启输出，并提供配置入口。 */
  const changeModelOutput = (checked: boolean, update: (value: boolean) => void): void => {
    if (checked && !settings.analysisModelAvailable) {
      showToast('请先配置职位分析模型。', 'error');
      setShowModelSettingsLink(true);
      return;
    }
    update(checked);
  };

  return (
    <form {...form} className={styles.settingsForm}>
      <PreferenceGroup title="同步招聘渠道">
        <div className={styles.channelOptions}>
          {(
            [
              ['intern', '实习'],
              ['campus', '校招'],
              ['social', '社招'],
            ] as const
          ).map(([value, label]) => (
            <label className={styles.channelOption} key={value}>
              <input
                type="radio"
                name="source-sync-channel"
                value={value}
                checked={sourceSyncChannel === value}
                onChange={() => {
                  setSourceSyncChannel(value);
                }}
              />
              <span>{label}</span>
              <Icon name="check" size={14} />
            </label>
          ))}
        </div>
        <p className={styles.fieldHelp}>切换渠道会取消原渠道尚未执行的同步任务。</p>
        <PreferenceToggle
          title="分类过滤"
          checked={sourceCategoryFilterEnabled}
          onChange={setSourceCategoryFilterEnabled}
        />
      </PreferenceGroup>
      <PreferenceGroup title="自动同步">
        <PreferenceToggle title="定时同步职位" checked={syncEnabled} onChange={setSyncEnabled} />
        <div className={styles.schedule}>
          <label className={styles.scheduleField}>
            <span>同步频率</span>
            <SelectField
              name="sync-frequency"
              compact
              label="同步频率"
              value={syncFrequency}
              disabled={!syncEnabled}
              onValueChange={(value) => {
                setSyncFrequency(value as 'daily' | 'weekly');
              }}
              options={[
                { value: 'daily', label: '每天' },
                { value: 'weekly', label: '每周一' },
              ]}
            />
          </label>
          <div className={styles.scheduleField}>
            <span>执行时间</span>
            <TimePicker
              label="执行时间"
              value={syncTime}
              disabled={!syncEnabled}
              onChange={setSyncTime}
            />
          </div>
        </div>
      </PreferenceGroup>
      <PreferenceGroup title="自动匹配">
        <PreferenceToggle
          title="同步后自动评分"
          checked={scoreEnabled}
          onChange={(checked) => {
            setRulesEnabled(checked);
            setModelSelected(checked && settings.analysisModelAvailable);
          }}
        />
        {scoreEnabled && (
          <div className={styles.scoringOptions}>
            <PreferenceToggle title="规则评分" checked={rulesEnabled} onChange={setRulesEnabled} />
            <PreferenceToggle
              title="模型评分"
              checked={modelEnabled}
              onChange={(checked) => {
                changeModelOutput(checked, setModelSelected);
              }}
            />
          </div>
        )}
        <PreferenceToggle
          title="自动生成求职建议"
          checked={adviceEnabled}
          onChange={(checked) => {
            changeModelOutput(checked, setAdviceSelected);
          }}
        />
        {showModelSettingsLink && !settings.analysisModelAvailable && (
          <a href="#settings-model">配置职位分析模型</a>
        )}
      </PreferenceGroup>
      <PreferenceGroup title="默认职位视图">
        <label className={styles.selectRow}>
          <strong>默认排序</strong>
          <SelectField
            name="default-job-sort"
            label="默认职位排序"
            compact
            value={defaultSort}
            onValueChange={(value) => {
              setDefaultSort(value as typeof defaultSort);
            }}
            options={[
              { value: 'updated_desc', label: '最近更新' },
              { value: 'published_desc', label: '最近发布' },
              { value: 'score_desc', label: '匹配分数' },
            ]}
          />
        </label>
        <PreferenceToggle
          title="记住筛选条件"
          description="下次打开职位页时恢复上次筛选。"
          checked={rememberFilters}
          onChange={setRememberFilters}
        />
      </PreferenceGroup>
      <PreferenceGroup title="AI 模拟面试">
        <PreferenceToggle title="流式输出" checked={aiStreamOutput} onChange={setAiStreamOutput} />
      </PreferenceGroup>
    </form>
  );
}
