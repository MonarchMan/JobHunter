/** 合成公开门户。两个职位在不同页重复出现，以实际分页控件作为边界。 */
export const portalIds = [
  'ef94512b-3526-4830-9768-d4265b6c1038',
  'f65e3edc-1082-4732-be8f-965b73ab0df7',
] as const;

/** 合成可见详情字段，国内城市标签与职位性质相互独立。 */
export const portalDetail = {
  id: portalIds[0],
  title: '研发助理',
  description: '参与产品测试并记录实验结果。',
  metadata: { 工作城市: '合肥', 职位性质: '实习' },
  headerFields: ['材料公司'],
  headerLocations: [],
};

/** CSS 中未选中的地区同样属于本页；招聘数据仅可取自实际表格。 */
export const shotoList = `<div class="job-info"><table>
  <tr><th>职位名称</th><th>职位类别</th><th>招聘人数</th><th>工作地点</th><th>发布日期</th></tr>
  <tr><td><a href="/view-234-567.html">测试工程师</a></td><td></td><td>2</td><td>南京</td><td>2026年1月1日</td></tr>
</table></div>`;

/** 同名岗位来自不同城市和投递编号；后面的渲染代码不属于数据。 */
export const campusCampaign = `var joblist=[
  {"name":"研发工程师","value":"岗位职责：参与研发<br>工作地点：北京","attr3":"https://xyz.51job.com/external/apply.aspx?jobid=101&ctmid=8011511"},
  {"name":"研发工程师","value":"岗位职责：参与测试<br>工作地点：西安","attr3":"https://xyz.51job.com/external/apply.aspx?jobid=102&ctmid=8011511"}
]
// 交互绑定
$(".jobtitle").click(render);`;

/** 合成分页只放一条职位，官网明确给出下一页时短页仍须继续。 */
export const growatt = `<div class="jryc"><div class="jryca">
  <div class="jryca_a"><p>测试工程师</p><p>深圳</p></div>
  <div class="jryca_b"><div>负责样机测试。</div></div>
</div></div><div class="ym"><p class="on">1</p>
<p class="b"><a href="https://www.growatt.com/about/join-us?page=2">下一页</a></p></div>`;

/** 旭派没有岗位时仍保留当前页码和职位列表。 */
export const xupai =
  '<ul class="job-list"></ul><input id="metPageT"><div class="met_pager"><a class="Ahover">1</a></div>';
