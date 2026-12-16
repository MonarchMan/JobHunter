import { ZodError } from 'zod';
import { badRequestResponse, dataResponse, errorResponse } from '../../../../src/server/http.js';
import { readJobsPage } from '../../../../src/server/job-list-page.js';

/** 仅提供分页展示所需的只读字段，直接访问和局部请求均沿用相同的参数校验。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const raw = new URL(request.url).searchParams;
    const parameters = Object.fromEntries(
      Array.from(raw.keys(), (name) => [name, raw.get(name) ?? '']),
    );
    return dataResponse(await readJobsPage(parameters), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof ZodError || error instanceof TypeError) return badRequestResponse();
    return errorResponse(error, request);
  }
}
