import type { OfficialCategory } from '@jobhunter/recruitment/source-contracts';
import { beisenCategories } from './categories/beisen.js';
import { companyCategories } from './categories/company.js';
import { dayeeCategories } from './categories/dayee.js';
import { feishuCategories } from './categories/feishu.js';
import { mokaCategories } from './categories/moka.js';

/** 仅按物理入口绑定，不根据公司名或相似的职能名称跨门户套用编号。 */
export const officialCategories = new Map<string, readonly OfficialCategory[]>();
for (const [keys, rows] of [
  ...beisenCategories,
  ...companyCategories,
  ...dayeeCategories,
  ...feishuCategories,
  ...mokaCategories,
]) {
  for (const key of keys) {
    if (officialCategories.has(key)) throw new TypeError(`Duplicate official categories: ${key}`);
    officialCategories.set(key, rows);
  }
}
