import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { parsePublic } from '../../shared/required-json/adapter.js';

const entryUrl = 'https://www.montage-tech.com/cn/Open_Positions';
const hosts = ['www.montage-tech.com'];
const configSchema = z.object({}).strict();
const jobSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1),
  type: z.string(),
  addr: z.string(),
  desc: z.string(),
  jobDesc: z.array(z.string()),
  jobReq: z.array(z.string()),
  email: z.string(),
});

/** 只读取官网 jobData 的静态字面量，不执行脚本、表达式、函数或原型访问。 */
export function parseMontageJobs(
  html: string,
  channel: 'campus' | 'social',
): z.infer<typeof jobSchema>[] {
  const marker = /\bjobData\s*:\s*/g.exec(html);
  if (!marker) throw new SourceError('parse_changed', 'Montage public job data is missing.');
  let offset = marker.index + marker[0].length;
  const fail = (): never => {
    throw new SourceError('parse_changed', 'Montage static job data changed.');
  };
  /** 有限语法：字符串、非负整数、数组、普通对象；最多四层、五千个值。 */
  let count = 0;
  const read = (depth: number): unknown => {
    if (depth > 4 || ++count > 5000) return fail();
    while (/\s/.test(html[offset] ?? '') && offset < html.length) offset++;
    const first = html[offset];
    if (first === '"' || first === "'") {
      const quote = first;
      const start = offset++;
      let escaped = false;
      while (offset < html.length) {
        const char = html[offset++];
        if (!escaped && char === quote) {
          const raw = html.slice(start + 1, offset - 1);
          if (quote === '"') {
            try {
              return JSON.parse(`"${raw}"`) as unknown;
            } catch {
              return fail();
            }
          }
          // 单引号字段只允许官网使用的常规转义；转为 JSON 后统一解码。
          try {
            return JSON.parse(
              `"${raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"')}"`,
            ) as unknown;
          } catch {
            return fail();
          }
        }
        escaped = !escaped && char === '\\';
      }
      return fail();
    }
    if (first === '{' || first === '[') {
      offset++;
      const end = first === '{' ? '}' : ']';
      const object: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      const array: unknown[] = [];
      while (offset < html.length) {
        while (/\s/.test(html[offset] ?? '') && offset < html.length) offset++;
        if (html[offset] === end) {
          offset++;
          return first === '{' ? object : array;
        }
        if (first === '{') {
          const match = /^(?:[a-zA-Z][a-zA-Z0-9]*|\d+)\s*:/.exec(html.slice(offset));
          if (!match) return fail();
          const key = match[0].replace(/\s*:\s*$/, '');
          if (
            ![
              '4',
              '5',
              'id',
              'name',
              'type',
              'addr',
              'desc',
              'jobDesc',
              'jobReq',
              'email',
            ].includes(key) ||
            Object.hasOwn(object, key)
          )
            return fail();
          offset += match[0].length;
          object[key] = read(depth + 1);
        } else array.push(read(depth + 1));
        while (/\s/.test(html[offset] ?? '') && offset < html.length) offset++;
        if (html[offset] === ',') offset++;
        else if (html[offset] !== end) return fail();
      }
      return fail();
    }
    const number = /^\d+/.exec(html.slice(offset));
    if (!number) return fail();
    offset += number[0].length;
    return Number(number[0]);
  };
  const data = parsePublic(
    z.object({ '4': z.array(jobSchema), '5': z.array(jobSchema) }).strict(),
    read(0),
  );
  const jobs = data[channel === 'social' ? '4' : '5'];
  if (new Set(jobs.map((j) => j.id)).size !== jobs.length) fail();
  return jobs;
}

/** 官网提供整个职位集合，页面分页只是前端切片；没有额外分页请求或占位详情。 */
export function createMontageAdapter(
  channel: 'campus' | 'social',
): JobSourceAdapter<Record<string, never>, never> {
  const key = `montage.${channel}`;
  const unavailable = (): never => {
    throw new SourceError('parse_changed', 'Montage uses its embedded HTML job collection.');
  };
  const base = createInlinePagedJsonAdapter({
    metadata: {
      key,
      version: '1.0.0',
      company: { slug: 'montage', name: '澜起科技' },
      recruitmentType: channel,
      canonicalEntryUrl: entryUrl,
      officialHosts: hosts,
      capabilities: { detail: 'inline', pagination: 'none', transport: 'embedded_json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema,
    pageSize: () => 1000,
    request: unavailable,
    parsePage: unavailable,
    parseRecord: (value) => parsePublic(jobSchema, value),
    fields(job) {
      const body = [
        job.desc,
        job.jobDesc.length && `岗位职责\n${job.jobDesc.join('\n')}`,
        job.jobReq.length && `任职要求\n${job.jobReq.join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n');
      const description = convert(body, { wordwrap: false }).trim();
      if (!description)
        throw new SourceError('parse_changed', 'Montage official job body is missing.');
      return {
        externalJobId: String(job.id),
        title: job.name,
        description,
        taxonomyText: job.type,
        recruitmentCategory: channel,
        // 官网海外地址以 US 标明国家，显式归一为美国，不能把美国地址误算成未知国内地区。
        locations: /,\s*US$/i.test(job.addr)
          ? [`美国·${job.addr}`]
          : job.addr.split(/[,，、]/).filter(Boolean),
        detailUrl: entryUrl,
        provenance: {
          title: 'jobData[].name',
          description: 'jobData[].desc + jobDesc + jobReq',
          recruitmentCategory: 'official social/campus tab (4/5)',
        },
      };
    },
  });
  /** 只请求公开入口并校验两类集合；有效零岗位和结构缺失严格区分。 */
  const collect = async (
    context: Parameters<typeof base.discover>[0],
  ): Promise<z.infer<typeof jobSchema>[]> => {
    const result = await context.http.request({
      sourceKey: key,
      requestId: context.requestId,
      url: entryUrl,
      allowedHosts: hosts,
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      responseType: 'text',
    });
    if (typeof result.body !== 'string') return unavailable();
    return parseMontageJobs(result.body, channel);
  };
  return {
    ...base,
    async *discover(context) {
      const jobs = await collect(context);
      for (const job of jobs)
        yield {
          type: 'job' as const,
          job: { externalJobId: String(job.id), sourceUrl: entryUrl, raw: job },
        };
      yield { type: 'page' as const, page: 1, discoveredCount: jobs.length };
      yield {
        type: 'complete' as const,
        coverage: 'complete' as const,
        cursor: null,
        pages: 1,
        discoveredCount: jobs.length,
        diagnostics: {
          reason: null,
          retryable: false,
          absenceReliable: true,
          expectedCount: jobs.length,
          discoveredCount: jobs.length,
        },
      };
    },
    async healthCheck(context) {
      const start = Date.now();
      try {
        await collect({ ...context, cursor: null });
        return {
          status: 'healthy' as const,
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'official_embedded_list', ok: true, diagnostic: null }],
          errorCategory: null,
        };
      } catch (error) {
        const e =
          error instanceof SourceError
            ? error
            : new SourceError('temporary', 'Montage public list failed.');
        return {
          status: 'unhealthy' as const,
          checkedAt: Date.now(),
          latencyMs: Date.now() - start,
          signals: [{ key: 'official_embedded_list', ok: false, diagnostic: e.safeDiagnostic }],
          errorCategory: e.category,
        };
      }
    },
  };
}
