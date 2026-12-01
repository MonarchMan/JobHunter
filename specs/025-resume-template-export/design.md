# 025 多模板简历制作与本地导出设计

> 状态：In Progress

## 模块与渲染

user 拥有模板注册、公开投递 Schema、草稿、头像和渲染器。Web 装配草稿用例并创建不可变 HTML 快照，Worker 用同一定义生成 PDF。公开字段与画像内部证据分开，编辑不回写个人资料。[ADR-0016](../../docs/adr/0016-resume-template-rendering-and-export.md)

## 数据模型

投递内容新增可选 `sectionVisibility` 记录章节是否已添加；旧草稿按已有内容推导，基本信息默认已添加。章节删除清空该章节字段、分栏行、隐藏块和排版设置，再记录 false；新增记录 true 并创建空白输入。专业技能新增可选 `professionalSkillBlocks`，兼容旧完整句子文本并保留退格后的普通段落。上述字段仅属于模板草稿。

进入制作页时将旧草稿推导结果固定为显式章节状态，避免用户清空文字后章节消失。编辑工具颜色从 Web 根令牌（action／action-soft／danger／danger-soft）传入 iframe，仅作用于悬浮按钮与块轮廓，不改写模板正文色板。

画布委托必须在 iframe 当前文档加载后注册，并在卸载时释放；结构按钮以完整属性描述操作，不依赖隐式焦点或按钮内文本。粉底悬浮工具高 24px，不占布局空间，键盘 Enter 不得被正文单行编辑拦截。列表退格在当前项内切换列表类型而非单纯减少缩进，使用浏览器编辑事务保留撤销栈。

`resume_template_drafts` 以 `(profile_id, template_key, template_version)` 唯一，保存源画像版本、公开内容 JSON、头像文件和 revision。`resume_export_requests` 保存一次不可变导出快照对应的输入 HTML、输出文件、任务状态和过期时间。源画像版本 ID 仅用于陈旧检测，不建立外键，以免阻止画像历史修剪。

## 画布与沙箱

编辑 iframe 采用 allow-same-origin allow-scripts 兼容 WebKit 对父页面事件回调的检查，同时由文档头首部 CSP 禁止文档脚本、网络、子框架、表单与 base，仅允许内置样式和 data 头像。只接受受控模板渲染结果，不接收任意 HTML；预览保持仅 allow-same-origin。

描述新增可选 `descriptionBlocks`（paragraph/bullet + text），旧草稿缺失时从 highlights 派生。普通章节新增可选 `textRows`，每组 1–3 栏，每栏为段落／列表数组，兼容纯文本；一栏为全宽内容块，没有单行限制。只持久化白名单结构与纯文本，不保存任意 HTML；两套模板及导出共用渲染。编辑中的 DOM 由浏览器维护，失焦仅提交快照；结构／排版变更才重新生成画布。

- 所有 mutation 使用现有 CSRF 双提交校验。
- HTML 对用户内容进行转义，内置模板不得插入任意 HTML。
- HTML 编辑脚本不访问网络，仅切换 contenteditable、保存当前文档和打印。
- 头像同时验证声明 MIME、文件签名、非空和大小，不接受 SVG。

## 交互与导出

制作页画布中的投递字段使用受控 `contenteditable` 文本块，点击后直接原位编辑；iframe 只向外层传递字段路径和值，外层仍通过草稿 API、Zod 和 revision 完成持久化。左栏提供章节索引和新增／删除按钮，未添加章节由 + 创建首个可编辑块。求职方向属于基本信息并紧邻模板姓名右侧，以灰蓝色粗体次标题显示，不生成独立 section。专业技能把换行分隔的完整事实句子渲染为一个可编辑无序列表。顶部对当前章节提供字号、字距和行高控制，控件组在桌面端与 A4 画布水平中心对齐；这些版本化排版值写入 `content_json.formatting` 并由同源渲染器消费。当前 section 的靛蓝轮廓和珊瑚色光标只存在于编辑模式。“预览”对当前本地输入取快照，并调用同源 HTML 渲染器的非交互模式；它不发起导出请求、不复用在线简历预览，且关闭后恢复触发按钮焦点。保存反馈为持久 `role=status`；冲突为 `role=alert` 并阻止导出。资料刷新使用应用自有确认对话框。

1. Web 在导出前完成草稿保存，并把同源渲染器生成的 HTML 写入临时 `export` 文件。
2. HTML 请求直接交付该文件；PDF 请求入队，只把导出请求 ID 放入任务 payload。
3. Worker 读取 HTML，等待字体就绪，以 A4/背景图形生成 PDF，登记输出文件并完成任务。
4. Web 轮询请求状态，完成后交付文件；交付后清理输入和输出。清理任务每天 04:15（Asia/Shanghai）兜底删除超过 24 小时的中转文件；保留旧计划键 `resume-export-cleanup-hourly` 原位更新，避免残留小时计划。
