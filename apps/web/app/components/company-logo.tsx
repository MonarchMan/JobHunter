'use client';
import type { ReactElement } from 'react';
import { PluginMediaImage, useCompanyLogo } from './plugin-media.js';
import styles from './company-logo.module.css';

export function CompanyLogo({
  name,
  size = 'medium',
  variant = 'default',
}: Readonly<{
  name: string;
  size?: 'small' | 'medium';
  variant?: 'default' | 'source-heading';
}>): ReactElement {
  const source = useCompanyLogo(name);
  const sizeClass = size === 'small' ? styles.small : styles.medium;
  const variantClass = variant === 'source-heading' ? styles.sourceHeading : undefined;
  return (
    <span
      className={[styles.logo, sizeClass, variantClass].filter(Boolean).join(' ')}
      aria-hidden="true"
      data-company-logo
    >
      {source ? (
        <PluginMediaImage
          src={source}
          alt=""
          width={32}
          height={32}
          fetchPriority={size === 'small' ? 'low' : 'auto'}
        />
      ) : (
        <span>{name.slice(0, 1)}</span>
      )}
    </span>
  );
}
