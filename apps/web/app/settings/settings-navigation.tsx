'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { Icon } from '../components/ui-icon.js';
import { SettingsSaveButton } from './settings-save.js';
import styles from './settings.module.css';

const sections = [
  { id: 'settings-workflow', label: '工作流偏好', icon: 'sources' },
  { id: 'settings-mailbox', label: '邮箱连接', icon: 'mail' },
  { id: 'settings-runtime', label: '运行设置', icon: 'settings' },
  { id: 'settings-maintenance', label: '数据管理', icon: 'database' },
] as const;

/** 使用原生页内链接保留历史和表单，滚动时按实际可见的分区更新目录。 */
export function SettingsNavigation(): ReactElement {
  const [active, setActive] = useState<string>(sections[0].id);

  useEffect(() => {
    const content = document.getElementById('settings-content');
    if (!content) return;
    let frame = 0;
    let requested = window.location.hash.slice(1);
    const update = (): void => {
      frame = 0;
      const panels = Array.from(content.querySelectorAll<HTMLElement>(':scope > section[id]'));
      const first = panels[0];
      if (!first) return;
      // 1、深链接可能先落在占位区。前面的表单加载完毕后，按真实高度定位一次。
      const targetIndex = panels.findIndex((panel) => panel.id === requested);
      if (
        targetIndex >= 0 &&
        !panels.slice(0, targetIndex + 1).some((panel) => panel.querySelector('[aria-busy="true"]'))
      ) {
        panels[targetIndex]?.scrollIntoView({ block: 'start' });
        requested = '';
      }
      // 2、依据锚点偏移避开吸顶导航；到达页尾时最后一组可能不足一屏。
      const marker = Number.parseFloat(getComputedStyle(first).scrollMarginTop) + 2;
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = atEnd
        ? panels.at(-1)
        : panels.filter((panel) => panel.getBoundingClientRect().top <= marker).at(-1);
      setActive(current?.id ?? first.id);
    };
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const followHash = (): void => {
      // 已加载的锚点由浏览器直接定位，避免下一帧再次滚动覆盖用户紧接着的操作。
      requested = content.querySelector('section [role="status"][aria-busy="true"]')
        ? window.location.hash.slice(1)
        : '';
      schedule();
    };
    const cancelRequest = (): void => {
      requested = '';
    };
    // 3、用户开始自行滚动或编辑后，后到的表单不能将其拉回原处。
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    window.addEventListener('hashchange', followHash);
    window.addEventListener('wheel', cancelRequest, { passive: true });
    window.addEventListener('pointerdown', cancelRequest);
    window.addEventListener('keydown', cancelRequest);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', followHash);
      window.removeEventListener('wheel', cancelRequest);
      window.removeEventListener('pointerdown', cancelRequest);
      window.removeEventListener('keydown', cancelRequest);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav className={styles.navigation} aria-label="设置分区">
      {sections.map(({ id, label, icon }) => (
        <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined}>
          <Icon name={icon} size={18} />
          <span>{label}</span>
        </a>
      ))}
      <SettingsSaveButton shortcut />
    </nav>
  );
}
