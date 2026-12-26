import { ResumeMediaError } from '@jobhunter/user/media';
import { ZodError, z } from 'zod';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
} from '../../../../src/server/http.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  pickResumeFile,
  prepareResumePicker,
  takePickedResume,
} from '../../../../src/server/resume-picker.js';

export const dynamic = 'force-dynamic';

const profileIdSchema = z.uuid().optional();
const maximumFileBytes = 10 * 1024 * 1024;

/** 浏览器只提交文件内容和文件名，不接受表单提供的本机路径。 */
async function uploadedResume(file: File): Promise<{ bytes: Uint8Array; importLocation?: string }> {
  const name = file.name
    .split(/[\\/]/u)
    .at(-1)
    ?.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '');
  return {
    bytes: new Uint8Array(await file.arrayBuffer()),
    ...(name && name.length <= 255 ? { importLocation: name } : {}),
  };
}

/** 同一入口处理本机选择与确认，确保一次性标识和快照在同一个服务实例内使用。 */
export async function POST(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  // 1、预热只初始化隐藏面板，必须另一次经过校验的选择请求才能显示窗口。
  const query = new URL(request.url).searchParams;
  if (query.has('prepare')) {
    prepareResumePicker();
    return new Response(null, { status: 204 });
  }
  if (query.has('pick')) {
    try {
      return dataResponse(await pickResumeFile(request.signal), {
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (error) {
      return badRequestResponse(
        error instanceof TypeError
          ? '请选择不超过 10 MiB 的 PDF、DOCX、JPEG 或 PNG 文件。'
          : '无法打开本机选择器，请直接拖入简历。',
      );
    }
  }
  try {
    // 2、本机快照和浏览器文件只能选其一，失效后必须重新选择。
    const form = await request.formData();
    const file = form.get('file');
    const selectionId = form.get('selectionId');
    const profileId = profileIdSchema.parse(form.get('profileId') ?? undefined);
    if (selectionId !== null && file !== null) return badRequestResponse('请只选择一份简历。');
    if (selectionId === null && !(file instanceof File)) {
      return badRequestResponse('请选择 PDF、DOCX、JPEG 或 PNG 简历文件。');
    }
    if (file instanceof File && (file.size < 1 || file.size > maximumFileBytes)) {
      return badRequestResponse('简历文件必须大于 0 且不超过 10 MiB。');
    }
    const resume =
      file instanceof File
        ? await uploadedResume(file)
        : takePickedResume(z.uuid().parse(selectionId));
    if (!resume) return badRequestResponse('文件选择已失效，请重新选择简历。');
    // 3、确认导入后才装配写服务与结果校验，打开系统窗口不需要任务运行时。
    const [{ getWebMutationContainer }, { webResumeImportResultSchema }] = await Promise.all([
      import('../../../../src/server/container.js'),
      import('@jobhunter/user/contracts/web'),
    ]);
    const container = await getWebMutationContainer();
    const result = await container.services.resumes.importBytes({
      ...resume,
      ...(profileId ? { profileId } : {}),
      signal: request.signal,
    });
    const data = webResumeImportResultSchema.parse({
      document: result.document,
      deduplicated: result.deduplicated,
      profileId: result.profileId,
      task: result.task
        ? {
            taskId: result.task.id,
            status: result.task.status,
            deduplicated: result.taskDeduplicated,
            statusUrl: `/api/tasks/${result.task.id}`,
          }
        : null,
    });
    return dataResponse(data, { status: result.task ? 202 : 200 });
  } catch (error) {
    if (
      error instanceof ResumeMediaError ||
      error instanceof ZodError ||
      error instanceof TypeError
    ) {
      return badRequestResponse('简历文件或画像标识无效。');
    }
    return errorResponse(error, request);
  }
}
