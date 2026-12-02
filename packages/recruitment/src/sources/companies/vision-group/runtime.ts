import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { createRequiredHtmlAdapter } from '../../shared/official-portal/required-html.js';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';

/** 只读取主列表，详情以应聘表隐藏字段核对职位身份。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'vision-group.campus': (registry) => {
      const detailUrl = (id: string): string =>
        'http://ehr.vision-batt.com:5000/OHR/oem/campusRecruit/campusRecruit/campusApply.html?id=' +
        encodeURIComponent(id);
      registry.register(
        createRequiredHtmlAdapter(companySourceMember, 'campus', {
          detailUrl,
          listIds(html) {
            if (!select(html, 'div#positions').length)
              throw new SourceError('parse_changed', '雄韬校招列表缺失。');
            return select(html, 'div.cp-position-item').map((row) => {
              const link = descendants(row, 'a')[0];
              const id =
                link && /^viewPosition\('(\d+)'\)$/.exec(attribute(link, 'onclick') ?? '')?.[1];
              if (!id) throw new SourceError('parse_changed', '雄韬职位编号缺失。');
              return id;
            });
          },
          parseDetail(html, id) {
            const identity = select(html, 'input#id')[0];
            const title = select(html, 'h1').map(text)[0]?.trim();
            if (!identity || attribute(identity, 'value') !== id || !title)
              throw new SourceError('parse_changed', '雄韬详情身份或标题缺失。');
            const location = select(html, 'span.cp-tag').find((tag) =>
              descendants(tag, 'path').some((path) => attribute(path, 'd')?.startsWith('M12 21s')),
            );
            return {
              externalJobId: id,
              title,
              description: select(html, 'div.cp-prose').map(text).join('\n').trim(),
              recruitmentCategory: 'campus',
              locations: location ? [text(location).trim()] : [],
              detailUrl: detailUrl(id),
            };
          },
        }),
      );
    },
  },
};
