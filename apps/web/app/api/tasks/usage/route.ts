import { getWebContainer } from '../../../../src/server/container.js';
import { dataResponse, errorResponse } from '../../../../src/server/http.js';
import { queryRecord } from '../../../../src/server/job-query.js';
import { readUsagePage } from '../../../../src/server/usage-page.js';

/** 读取当前筛选集，不改变展示偏好或历史账单。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams;
    const currency = query.get('currency') === 'CNY' ? 'CNY' : 'USD';
    if (query.get('summary') === '1') {
      const { services } = await getWebContainer();
      return dataResponse({ todayTotal: services.usage.today(currency) });
    }
    return dataResponse(await readUsagePage(queryRecord(query), currency));
  } catch (error) {
    return errorResponse(error, request);
  }
}
