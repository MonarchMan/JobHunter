/** 在前程无忧企业专题的匿名页面中，按项目参数或职位 ID 调用公开方法。 */
export function read51JobProject(
  input: string | { ctmid: string; pagesize?: number; pagenum?: number },
): Promise<unknown> {
  const api = (
    globalThis as unknown as {
      coapi: {
        getJobList(
          params: Exclude<typeof input, string>,
          callback: (result: unknown) => void,
        ): void;
        getJobDetail(id: string, callback: (result: unknown) => void): void;
      };
    }
  ).coapi;
  return new Promise((resolve) => {
    if (typeof input === 'string') api.getJobDetail(input, resolve);
    else api.getJobList(input, resolve);
  });
}
