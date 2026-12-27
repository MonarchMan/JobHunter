import type { FirstPartyPhysicalSourceSeed, SourceChannel, SourceSupportStatus } from '../types.js';

/** 北森公开门户已核实的分类、列表与详情路由；同一渠道可一次请求多个官方分类。 */
export interface BeisenPortalSource {
  readonly direction?: 'ClassificationOne' | 'Classification4';
  readonly id: number;
  readonly channel: SourceChannel;
  readonly host: string;
  readonly route: string;
  readonly categories: readonly string[];
  readonly portalId: string;
  readonly entryPath?: string;
  readonly detailRouteByCategory?: Readonly<Record<string, string>>;
  /** 已核实校园、社招栏目混发实习时，按 Kind 优先识别实习，其他公司仍按栏目分流。 */
  readonly separateInterns?: true;
  /** 已核实的混合门户将全职实习标在职位编号之前，原职位所属栏目决定详情地址。 */
  readonly internRoleSuffix?: true;
  /** 已核实「其他」为校园项目时沿用校招归属，仅对该混合栏目生效。 */
  readonly allowOtherCampusKind?: true;
  readonly supportStatus?: SourceSupportStatus;
}

/** 大易分区的职位列表与详情共享同一套租户和子公司约束。 */
export interface DayeeSite {
  readonly entryUrl: string;
  readonly type: number;
  readonly postType: string;
  /** 列表支持编码并集查询与摘要可用于提前分类须分别核实。 */
  readonly direction?: 'postTypeCode';
  readonly summaryFamily?: 'postTypeName';
  /** 地点字段只标「全部地区」时，允许从公开正文的工作地点或实习地点行补全。 */
  readonly bodyLocation?: true;
  readonly employer?: {
    readonly orgCode: string;
    readonly name: string;
    readonly includeDescendants?: true;
  };
}

/** 直接使用官方职位地址的协议。只有企业已核实的分区和招聘项目可以回退分类。 */
export type PortalProtocol =
  | {
      readonly kind: 'feishu';
      /** 明汯的社会门户将带明确届别的校招标为普通全职。 */
      readonly campusYearSuffix?: true;
      /** 官网职位类别与职能使用不同的请求参数和结果字段。 */
      readonly direction?: 'category' | 'functionCategory';
      /** 不同门户的分类协议可能不同，按完整物理来源键覆盖。 */
      readonly directionBySource?: Readonly<Record<string, 'category' | 'functionCategory'>>;
      readonly fallback?: Readonly<
        Partial<Record<SourceChannel, 'internship' | 'campus' | 'social'>>
      >;
      readonly subjects?: Readonly<Record<string, 'internship' | 'campus'>>;
      /** 按物理来源声明互补的招聘性质筛选，仅用于隐藏性质的混合门户。 */
      readonly recruitment?: Readonly<
        Record<string, { readonly selected: string; readonly other: string }>
      >;
    }
  | { readonly kind: 'moka'; readonly employer?: string }
  | { readonly kind: 'moka-card'; readonly employer?: string }
  | { readonly kind: 'moka-jobs' }
  | { readonly kind: 'xym'; readonly ctmId: string };

/** 标准协议仅携带纯数据。执行工厂由 Worker 静态选择，目录不导入适配器。 */
export type CompanyProtocol =
  | PortalProtocol
  | {
      readonly kind: 'beisen';
      readonly portals: readonly BeisenPortalSource[];
      /** 同名字段也可能表示招聘单位，仅声明已核实的职位类型。 */
      readonly direction?: 'ClassificationOne';
    }
  | { readonly kind: 'dayee'; readonly sites: Readonly<Record<string, DayeeSite>> };

/** 共享入口只比较该物理来源实际使用的参数，允许另一行业另有专属分区。 */
export function sourceProtocolSettings(
  protocol: CompanyProtocol | undefined,
  channel: SourceChannel,
  source: FirstPartyPhysicalSourceSeed,
): unknown {
  if (!protocol) return null;
  const key = source.adapterKey;
  switch (protocol.kind) {
    case 'beisen': {
      const portals = protocol.portals.filter((portal) => portal.channel === channel);
      const portal = portals[0];
      if (!portal || portals.length !== 1 || !portal.categories.length)
        throw new TypeError(`Invalid Beisen portal: ${key}`);
      return { kind: protocol.kind, portal, direction: protocol.direction };
    }
    case 'dayee': {
      const site = protocol.sites[key];
      if (site?.entryUrl !== source.baseUrl) throw new TypeError(`Invalid Dayee site: ${key}`);
      return { kind: protocol.kind, site };
    }
    case 'feishu':
      return {
        kind: protocol.kind,
        campusYearSuffix: protocol.campusYearSuffix,
        direction: protocol.directionBySource?.[key] ?? protocol.direction,
        fallback: protocol.fallback?.[channel],
        recruitment: protocol.recruitment?.[key],
        subjects: source.recruitmentType === 'campus' ? protocol.subjects : undefined,
      };
    case 'xym':
      if (channel !== 'campus' || !/^\d+$/u.test(protocol.ctmId))
        throw new TypeError(`Invalid campus project: ${key}`);
      return protocol;
    case 'moka':
    case 'moka-card':
    case 'moka-jobs':
      return protocol;
    default:
      throw new TypeError(`Unknown source protocol: ${key}`);
  }
}
