import { gamingDirections } from '../../../domain/job/industries/gaming.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as mihoyo } from '../../companies/mihoyo/catalog.js';
import { companySourceMember as lilithgames } from '../../companies/lilithgames/catalog.js';
import { companySourceMember as boke } from '../../companies/boke/catalog.js';
import { companySourceMember as elex } from '../../companies/elex/catalog.js';
import { companySourceMember as herogames } from '../../companies/herogames/catalog.js';
import { companySourceMember as xd } from '../../companies/xd/catalog.js';
import { companySourceMember as centurygame } from '../../companies/centurygame/catalog.js';
import { companySourceMember as bingchuan } from '../../companies/bingchuan/catalog.js';
import { companySourceMember as wooduan } from '../../companies/wooduan/catalog.js';
import { companySourceMember as hypergryph } from '../../companies/hypergryph/catalog.js';
import { companySourceMember as pwrd } from '../../companies/pwrd/catalog.js';
import { companySourceMember as games37 } from '../../companies/37games/catalog.js';
import { companySourceMember as jzyxgames } from '../../companies/jzyxgames/catalog.js';
import { companySourceMember as papegames } from '../../companies/papegames/catalog.js';
import { companySourceMember as kurogame } from '../../companies/kurogame/catalog.js';

/** 游戏行业复用互联网已有的米哈游成员和媒体标识。 */
export const gamingIndustryPackage: IndustrySourcePackage = {
  ...gamingDirections,
  industry: '游戏',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.gaming': 'gamepad.svg',
      'company.lilithgames': 'lilithgames.png',
      'company.boke': 'boke.jpg',
      'company.elex': 'elex.png',
      'company.herogames': 'herogames.png',
      'company.xd': 'xd.jpg',
      'company.centurygame': 'centurygame.png',
      'company.bingchuan': 'bingchuan.jpg',
      'company.wooduan': 'wooduan.png',
      'company.hypergryph': 'hypergryph.ico',
      'company.pwrd': 'pwrd.ico',
      'company.37games': '37games.ico',
      'company.jzyxgames': 'jzyxgames.png',
      'company.papegames': 'papegames.png',
      'company.kurogame': 'kurogame.png',
    },
    description: '覆盖游戏研发、策划、美术、发行与运营等岗位的企业官方招聘渠道。',
  },
  companies: [
    mihoyo,
    lilithgames,
    boke,
    elex,
    herogames,
    xd,
    centurygame,
    bingchuan,
    wooduan,
    hypergryph,
    pwrd,
    games37,
    jzyxgames,
    papegames,
    kurogame,
  ],
};
