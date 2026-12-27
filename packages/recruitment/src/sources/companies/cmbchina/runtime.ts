import { convert } from 'html-to-text';
import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createRequiredJsonAdapter, parsePublic } from '../../shared/required-json/adapter.js';
import { companySourceMember, origin, projects } from './catalog.js';

const hosts = [new URL(origin).hostname];
const envelope = z.object({ returnCode: z.literal('SUC0000'), body: z.unknown() });
const summary = z.object({
  publishGID: z.guid(),
  jobDisplay: z.string().trim().min(1),
  branchCodeName: z.string().trim().min(1),
});
const list = z.object({ total: z.number().int().nonnegative(), data: z.array(summary) });
const detail = summary.extend({
  recruitmentTypeID: z.guid().nullish(),
  locationName: z.string().trim(),
  jobResponsibility: z.string().nullish(),
  jobRequirement: z.string().nullish(),
});

/** 以发布编号而非岗位名称去重。社招使用独立服务，校园详情还必须属于当前招聘项目。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => {
        const social = channel.type === 'social';
        const project = channel.type === 'social' ? null : projects[channel.type];
        const category = channel.type === 'intern' ? 'internship' : channel.type;
        const api = origin + '/api/' + (social ? 'social' : 'campus') + 'RecruitmentWebsite/job/';
        const detailUrl = (id: string): string =>
          origin + '/positionDetail/' + (social ? 'social' : 'school') + '?publishId=' + id;
        const adapter = createRequiredJsonAdapter({
          company: { slug: company.slug, name: company.name },
          channel: channel.type,
          entryUrl: source.baseUrl,
          hosts,
          pageSize: officialSyncPageSize,
          allowEmptyList: true,
          detailUrl,
          async readPage(context, page, pageSize) {
            const response = await context.http.request({
              sourceKey: source.adapterKey,
              requestId: context.requestId,
              signal: context.signal,
              timeoutMs: context.timeoutMs,
              url: api + 'getList',
              allowedHosts: hosts,
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                orgIdList: [],
                jobTypeIdList: [],
                pageIndex: page,
                pageSize,
                ...(project
                  ? { recruitmentTypeId: project, keywords: '', locationIdList: [] }
                  : {}),
              }),
              responseType: 'json',
            });
            const { total, data } = parsePublic(list, parsePublic(envelope, response.body).body);
            return {
              total,
              records: data.map((row) => ({ id: row.publishGID, category, ...row })),
            };
          },
          async readDetail(context, id, raw) {
            const expected = parsePublic(summary, raw);
            const response = await context.http.request({
              sourceKey: source.adapterKey,
              requestId: context.requestId,
              signal: context.signal,
              timeoutMs: context.timeoutMs,
              url: api + 'getDetail?publishId=' + parsePublic(z.guid(), id),
              allowedHosts: hosts,
              responseType: 'json',
            });
            const row = parsePublic(
              detail.extend({
                publishGID: z.literal(id),
                // 社招列表在总行部门前含「总行」前缀，详情只展示部门本名。
                branchCodeName: z.literal(
                  social
                    ? [expected.branchCodeName, expected.branchCodeName.replace(/^总行(?=.)/u, '')]
                    : [expected.branchCodeName],
                ),
                jobDisplay: z.literal(expected.jobDisplay),
                ...(project ? { recruitmentTypeID: z.literal(project) } : {}),
              }),
              parsePublic(envelope, response.body).body,
            );
            const description = [row.jobResponsibility, row.jobRequirement]
              .map((text) => convert(text ?? '', { wordwrap: false }).trim())
              .filter(Boolean)
              .join('\n\n');
            return {
              externalJobId: id,
              title: row.jobDisplay,
              description,
              locations: row.locationName
                .split(/[,，、]/u)
                .map((s) => s.trim())
                .filter(Boolean),
              department: expected.branchCodeName,
              detailUrl: detailUrl(id),
              recruitmentCategory: category,
            };
          },
        });
        return [
          source.adapterKey,
          (registry) => {
            registry.register(adapter);
          },
        ];
      }),
    ),
  ),
};
