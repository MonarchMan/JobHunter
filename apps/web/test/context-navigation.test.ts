import { expect, it } from 'vitest';
import { safeReturnHref, withReturnHref } from '../src/shared/context-navigation.js';

it('keeps nested business filters and rejects unrelated or external return targets', () => {
  const origin = '/tasks?range=all&type=sourcing&taskPage=3&agentPage=2';
  const jobs = withReturnHref('/jobs?source=official&company=腾讯&page=2', origin);
  const detail = withReturnHref('/jobs/018f0000-0000-7000-8000-000000000401', jobs);
  const target = new URL(detail, 'http://localhost');
  expect(safeReturnHref(target.searchParams.get('returnTo'))).toBe(jobs);
  expect(new URL(jobs, 'http://localhost').searchParams.get('returnTo')).toBe(origin);
  for (const href of [
    'https://example.com/jobs',
    '//example.com/jobs',
    '/\\example.com/jobs',
    '/jobs/../api/tasks',
    'javascript:alert(1)',
  ])
    expect(safeReturnHref(href)).toBeNull();
});
