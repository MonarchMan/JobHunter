import type { IndustrySourceRuntime } from '../runtime.js';
import { gamingIndustryPackage } from './gaming.js';
import { companySourceRuntime as mihoyo } from '../../companies/mihoyo/runtime.js';
import { companySourceRuntime as lilithgames } from '../../companies/lilithgames/runtime.js';
import { companySourceRuntime as boke } from '../../companies/boke/runtime.js';
import { companySourceRuntime as elex } from '../../companies/elex/runtime.js';
import { companySourceRuntime as herogames } from '../../companies/herogames/runtime.js';
import { companySourceRuntime as xd } from '../../companies/xd/runtime.js';
import { companySourceRuntime as centurygame } from '../../companies/centurygame/runtime.js';
import { companySourceRuntime as bingchuan } from '../../companies/bingchuan/runtime.js';
import { companySourceRuntime as wooduan } from '../../companies/wooduan/runtime.js';
import { companySourceRuntime as hypergryph } from '../../companies/hypergryph/runtime.js';
import { companySourceRuntime as pwrd } from '../../companies/pwrd/runtime.js';
import { companySourceRuntime as games37 } from '../../companies/37games/runtime.js';
import { companySourceRuntime as jzyxgames } from '../../companies/jzyxgames/runtime.js';
import { companySourceRuntime as papegames } from '../../companies/papegames/runtime.js';
import { companySourceRuntime as kurogame } from '../../companies/kurogame/runtime.js';

/** 仅在执行宿主加载游戏招聘协议，与纯目录保持同序并复用米哈游注册函数。 */
export const gamingRuntime: IndustrySourceRuntime = {
  manifest: gamingIndustryPackage,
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
