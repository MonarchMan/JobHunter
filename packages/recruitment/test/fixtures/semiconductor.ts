/** 合成中芯旧版 HTML：显式分区、连续页码及注释中的无效演示记录。 */
export function smicListFixture(
  channel: 'intern' | 'campus' | 'social',
  page = 1,
  lastPage = 1,
  ids = ['90001'],
): string {
  const rows = ids
    .map((id) =>
      channel === 'intern'
        ? `<tr><td><a href="/zpdetail/${id}">合成职位</a></td><td>中文版</td><td>上海</td><td>2026-12-01</td></tr>`
        : `<li><a href="/${channel}xq?jobId=${id}&amp;jc=${channel === 'campus' ? '2' : '1'}"><span>技术研发类</span><span>合成职位</span><span>本科</span><span>上海</span><span>查看职位</span></a></li>`,
    )
    .join('');
  const next =
    page < lastPage
      ? `<a href="/${channel}/?PageIndex=${page + 1}">下一页</a><a href="/${channel}/?PageIndex=${lastPage}">${lastPage}</a>`
      : '';
  return channel === 'intern'
    ? `<title>中芯--实习生招聘</title><table class="jobsTable"><tr><td>职位名称</td></tr>${rows}</table><div class="pager"></div>`
    : `<div class="zwm"><ul>${rows}<!--<li><a href="/bad">演示职位</a></li>--></ul></div><div class="page pt50"><a class="now" href="#">${page}</a>${next}</div>`;
}

/** 合成详情含无关申请条款，只有职位区域的正文与元数据应被读取。 */
export function smicDetailFixture(id = '90001', employment = '全职'): string {
  return `<div class="xqtitle"><h2>合成职位</h2></div><div class="xqt"><ul><li><span>工作类型：</span><b>${employment}</b></li><li><span>职位学历：</span><b>硕士</b></li><li><span>工作地点：</span><b>上海市、北京市</b></li><li><span>职位类别：</span><b>技术研发类</b></li></ul></div><h3>职位描述</h3><div class="xqm">开发平台<br>维护系统</div><h3>职位要求</h3><div class="xqm">具备研发经验</div><div>无关申请条款</div><script>const request={'jobAdId':'${id}'};</script>`;
}

/** 合成北森数据包含官方类别和 UUID，正文与测试身份无官网数据。 */
export const ymtcFixture = {
  Id: '018f0000-0000-4000-8000-000000009001',
  JobAdName: '合成研发工程师',
  CategoryId: '2',
  LocNames: ['湖北省·武汉市'],
  Duty: '开发平台',
  Require: '具备研发经验',
  Kind: '全职',
  Degree: '硕士研究生',
  ChangeDate: '2026-12-01T08:00:00+08:00',
};
