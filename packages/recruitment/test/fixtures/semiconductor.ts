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

/** Moka 合成公开记录，包含无关内部字段以验证白名单剥离。 */
export const mokaSemiconductorFixture = {
  id: '018f0000-0000-4000-8000-000000009011',
  orgId: 'cambricon',
  status: 'open',
  hireMode: 2,
  title: '合成研发工程师',
  locations: [{ cityName: '上海市', country: '中国' }],
  commitment: '实习',
  projectFolder: { name: '合成实习项目' },
  jobDescription: '<p>开发芯片平台</p><p>具备相关能力</p>',
  pipelineId: 99999,
};
/** 澜起合成字面量，不使用真实职位正文；前端页容量不影响整个数组的采集。 */
export const montageSemiconductorFixture = `<script>new Vue({ data: { jobData: {4:[{id:901,name:"合成研发工程师",type:"研发",addr:"上海,昆山",desc:'',jobDesc:["开发平台"],jobReq:["具备研发能力"],email:''},],5:[]} } });</script>`;

/** 长电合成校园 HTML，同方向多地点使用不同官方式数字 ID，注释中的职位必须忽略。 */
export const jcetCampusFixture = `<title>长电校园招聘</title><div class="jobContent"><p class="jobname">合成研发</p><div class="jobinfo"><p>硕士及以上，具备芯片研发能力</p><div class="item"><a href="https://xyz.51job.com/external/apply.aspx?jobid=90001&amp;ctmid=6628681"><img src="submit.png"><p>上海</p></a><a href="https://xyz.51job.com/external/apply.aspx?jobid=90002&amp;ctmid=6628681"><p>江阴</p></a></div></div><!--<p class="jobname">历史示例</p>--></div>`;
/** 长电合成 SAP 详情仅职责和资格可成为正文，理念与政策均不是职位内容。 */
export function jcetSapBodyFixture(id = '90001', body = '开发平台'): string {
  return `<input name="career_job_req_id" value="${id}"><a href="/career?career_job_req_id=${id}&amp;company=JCET">职位</a><div class="joqReqDescription"><div class="externalPosting"><h2>注重人才</h2></div><div>企业宣传</div><div><h2>主要职责</h2></div><div>${body}</div><div><h2>任职资格</h2></div><div></div><div><h2>无歧视政策</h2></div><div>政策模板</div></div></div>`;
}
