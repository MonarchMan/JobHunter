import type { ReactElement } from 'react';
import { SectionLoading } from '../components/layout/section-loading.js';

/** 入口由工作台布局持有，等待期间仅占用数据区域。 */
export default function Loading(): ReactElement {
  return (
    <>
      <SectionLoading label="正在加载日程" />
      <SectionLoading label="正在加载工作台概览" />
    </>
  );
}
