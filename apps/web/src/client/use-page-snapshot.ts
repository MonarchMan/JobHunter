import { useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { canonicalSearch, readPage, type QueryArea } from './query-client.js';

/** 首屏直接使用服务端快照。手动刷新获得的新快照优先于旧缓存，历史导航不能反向覆盖更新后的结果。 */
export function usePageSnapshot<T extends object>(
  area: QueryArea,
  search: string,
  url: string,
  initial: T | undefined,
  at: number,
  enabled = true,
): {
  data: T | undefined;
  dataUpdatedAt: number;
  isError: boolean;
  isPlaceholderData: boolean;
  refetch: () => Promise<unknown>;
} {
  const client = useQueryClient();
  const key = canonicalSearch(search);
  const result = useQuery<T>({
    queryKey: [area, key],
    enabled,
    queryFn: ({ signal }) => readPage<T>(url, signal),
    ...(initial ? { initialData: initial, initialDataUpdatedAt: at } : {}),
    ...(area === 'jobs' || area === 'sources' ? { placeholderData: keepPreviousData } : {}),
  });
  const newer = initial && (result.isPlaceholderData || at > result.dataUpdatedAt);
  useEffect(() => {
    if (!newer) return;
    const queryKey = [area, key];
    if ((client.getQueryState(queryKey)?.dataUpdatedAt ?? 0) >= at) return;
    void client.cancelQueries({ queryKey, exact: true });
    client.setQueryData(queryKey, initial, { updatedAt: at });
  }, [area, key, at, client, initial, newer]);
  return {
    refetch: result.refetch,
    isError: result.isError,
    isPlaceholderData: result.isPlaceholderData,
    data: newer ? initial : result.data,
    dataUpdatedAt: newer ? at : result.dataUpdatedAt,
  };
}
