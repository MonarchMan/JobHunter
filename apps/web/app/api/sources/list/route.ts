import { dataResponse, errorResponse } from '../../../../src/server/http.js';
import { getWebContainer } from '../../../../src/server/container.js';
import { readOfficialSources } from '../../../../src/server/official-sources.js';

/** 与官网来源页共用同一分页和可见性边界。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const { services } = await getWebContainer();
    const query = new URL(request.url).searchParams;
    return dataResponse(
      readOfficialSources(services, {
        page: query.get('page') ?? undefined,
        pageSize: query.get('pageSize') ?? undefined,
        pageRows: query.get('pageRows') ?? undefined,
        industry: query.get('industry') ?? undefined,
        q: query.get('q') ?? undefined,
      }),
    );
  } catch (error) {
    return errorResponse(error, request);
  }
}
