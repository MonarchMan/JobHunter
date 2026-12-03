'use client';

import type { ReactElement } from 'react';
import { useRouter } from 'next/navigation.js';
import type { PlatformProviderKey } from '@jobhunter/recruitment/platform-contracts';
import { RouteSelectField } from '../components/forms/route-select-field.js';
import { platformOptions } from '../components/forms/platform-options.js';
import styles from './source-tabs.module.css';

/** 平台选择跟随当前路由；切换只加载所选平台的本地状态。 */
export function PlatformSelect({
  active,
  enabledProviders,
}: Readonly<{
  active: PlatformProviderKey;
  enabledProviders: readonly PlatformProviderKey[];
}>): ReactElement {
  const router = useRouter();
  return (
    <div className={styles.selector}>
      <RouteSelectField
        name="provider"
        label="招聘平台选择"
        value={active}
        options={platformOptions.filter((option) => enabledProviders.includes(option.value))}
        onValueChange={(provider) => {
          router.push(`/sources?channel=platform&provider=${provider}`, { scroll: false });
        }}
      />
    </div>
  );
}
