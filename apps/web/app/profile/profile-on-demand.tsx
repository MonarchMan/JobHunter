'use client';

import { lazy, Suspense, type ComponentProps, type ReactElement } from 'react';

const Review = lazy(() =>
  import('./extraction-review.js').then(({ ExtractionReview }) => ({ default: ExtractionReview })),
);

/** 导入卡展开候选差异时才加载审核组件。 */
export function ExtractionReviewEntry(props: ComponentProps<typeof Review>): ReactElement {
  return (
    <Suspense fallback={<p role="status">正在加载提取结果…</p>}>
      <Review {...props} />
    </Suspense>
  );
}
