import type { ChannelLinks } from './channel-link.js';

/** 公司来源目录的纯数据契约，不加载采集实现。 */
export type SourceSupportStatus = 'experimental' | 'supported' | 'blocked';
/** 逻辑招聘渠道。 */
export type SourceChannel = 'intern' | 'campus' | 'social';
/** 物理来源对渠道覆盖的贡献。 */
export type SourceCoverageRole = 'required' | 'supplemental';
/** 一个物理来源的稳定身份、配置和默认限流。 */
export interface FirstPartyPhysicalSourceSeed {
  readonly id: string;
  readonly slug: string;
  readonly adapterKey: string;
  readonly recruitmentType: 'social' | 'campus' | 'mixed';
  readonly baseUrl: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly enabledByDefault: boolean;
  readonly supportStatus: SourceSupportStatus;
  readonly supportNote: string | null;
  readonly coverageRole: SourceCoverageRole;
  readonly defaultRateLimit: { readonly requestsPerMinute: number; readonly burst: number };
}
/** 公司及其一个逻辑渠道，来源事实只在此处声明。 */
export interface FirstPartySourceChannelSeed {
  readonly company: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly industry: string | null;
    readonly sizeTag: 'large' | 'medium' | 'other';
  };
  readonly channel: {
    readonly id: string;
    readonly slug: string;
    readonly type: SourceChannel;
    readonly links?: ChannelLinks;
    readonly enabledByDefault: boolean;
    readonly supportNote: string | null;
  };
  readonly sources: readonly FirstPartyPhysicalSourceSeed[];
}
/** 从渠道目录派生的物理来源视图。 */
export interface FirstPartySourceSeed {
  readonly company: FirstPartySourceChannelSeed['company'];
  readonly channel: FirstPartySourceChannelSeed['channel'];
  readonly source: FirstPartyPhysicalSourceSeed;
}
