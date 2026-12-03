# JATAS UI/UX 优化说明

初版 UI 优化由 [winne-wang0505/ui-optimization](https://github.com/winne-wang0505/jatas/tree/ui-optimization) 提供。本说明记录其设计及 2026-12-03 集成到 goal1821/jatas 的调整。目标是让求职者更快看清申请全貌、定位下一步操作，同时保留项目现有的数据和业务规则。

## 变化一览

| 区域 | 优化前 | 优化后 | 带来的好处 |
|---|---|---|---|
| 全局视觉 | 页面风格、间距和控件层级较分散 | 统一 teal 色系、字体、间距、圆角、边框和阴影；用轻量线性图标表达导航和常用动作 | 页面更一致，重点更易识别；没有增加图标运行时依赖 |
| Dashboard 首屏 | KPI 和筛选/图表的阅读顺序不够直接 | 四项真实 API KPI 前置；趋势图和 cohort 快照筛选分开说明 | 先看整体，再按时间或公司分析；避免把两种日期语义混为一谈 |
| 筛选与日期 | 高级筛选可用，但常用时间范围入口不突出 | 增加常用趋势时间范围，同时保留创建日期、公司等高级筛选；日期上限限制在今天 | 常见分析少操作几步，过滤口径仍清晰；未来日期无法通过控件或提交进入查询 |
| 数据图表 | 图表的解释、提示和无结果反馈偏弱 | 优化图表排布、Tooltip、标签和无结果提示；加载时显示 Skeleton | 更容易读懂图表；明确区分加载、真实零值和筛选后无匹配数据 |
| Application Insights | 指标虽可查看，但缺少靠近 KPI 的简要解读 | 基于 Dashboard API 已返回的数量和转化率生成确定性提示 | 便于快速理解现有统计；不会编造趋势或没有数据支撑的因果结论 |
| 新建申请 | 常用新建入口不够突出 | Dashboard 增加 New Application 快捷入口 | 减少从总览进入申请录入所需的导航步骤 |
| 申请列表 | 以表格为主，状态横向比较不够直观 | 保留 Table View，增加按七种既有状态分组的 Kanban Board；两种视图可切换 | 可按个人习惯浏览；看板能快速看出各阶段分布 |
| 看板数据与状态 | 需要避免看板把当前页误显示为全部数据，或允许非法跳转 | 看板展示 API 当前分页结果，并保留分页提示/操作；状态更新仍调用现有 API 提供的合法转换 | 看板数量与当前查询一致，业务状态约束仍由原有服务端/API 执行 |
| 申请详情 | 状态进度的呈现较弱，容易把阶段顺序误读为实际经历 | 增加基于真实状态历史的 Recorded progress，并优化 Timeline、面试记录和 Offer 区域 | 可以追溯实际发生过的阶段；跳过的阶段不会被误标为完成 |
| 操作反馈 | 加载、成功、失败和空列表的状态提示不足 | 增加 Skeleton、成功 Toast、明确错误反馈和空数据引导 | 用户能知道操作是否生效，也更容易从空状态继续操作 |
| 响应式与无障碍 | 小屏信息密度和操作可发现性有提升空间 | 调整桌面、平板、移动端布局；状态文字与颜色并用，保留键盘导航和语义标注 | 不只依赖颜色辨认状态；窄屏和键盘操作更易用 |
| 公共演示 | 演示数据需与真实数据库区分 | 保留 Public Demo 的 Reset Demo，并使用浏览器本地演示适配器 | 体验 UI 时不触碰业务数据库；可以恢复演示初始数据 |

## 用户能直接感受到的改进

1. **更快掌握申请概况**：进入 Dashboard 后先看到申请总量、面试、Offer、转化等真实统计，再继续筛选。
2. **减少筛选歧义**：趋势快捷范围作用于活动趋势；创建日期和公司筛选用于 cohort 快照。页面保留原有高级筛选能力。
3. **列表按任务切换**：想比较字段时用表格，想按阶段整理申请时切换看板；进入详情后按系统允许的状态推进。
4. **过程更可信**：阶段进度来自已保存历史，不会把未经历或跳过的阶段显示成已完成。
5. **操作状态更明确**：页面加载中、无匹配数据、保存成功或失败都有相应反馈。

## 数据与架构边界

此次工作集中在前端体验与 UI 自动化验证：

- 不修改 PostgreSQL Schema，不改变后端 API Contract 和既有业务规则。
- 不更换 KPI 定义、统计口径或性能评估代码；Dashboard KPI 仍来自原 API。
- Kanban 状态来源于现有七种申请状态，合法状态变更由现有 API / Demo Adapter 执行。
- 完整版继续使用 Docker PostgreSQL；Public Demo 使用独立模拟数据并保留 Reset Demo。
- 正式页面发布到 goal1821/jatas 的 Pages 根路径；个人 Fork 预览保留为原设计来源。

## 修改文件

这次 UI/UX 优化涉及以下文件：

- `frontend/src/app/dashboard/page.tsx)：KPI 排序、日期范围、图表反馈、Insights 和新建入口。
- `frontend/src/app/globals.css)：全局视觉规范、响应式布局、状态、骨架和 Toast 样式。
- `frontend/src/components/workspace.tsx)：导航图标、申请表格/看板切换、分页和申请创建反馈。
- `frontend/src/components/application-detail.tsx)：历史阶段进度、Timeline 和操作反馈。
- `frontend/src/components/resource-manager.tsx)：资源页面的图标与交互细节。
- `frontend/src/lib/api.ts)：对日期边界的处理。
- `frontend/e2e/application.spec.ts)、`frontend/public-demo/e2e/demo.spec.ts)：全栈与公开演示回归用例。
- `frontend/public-demo/e2e/ui-comparison.spec.ts)：优化前后桌面与移动视口截图。
- `.github/workflows/verify-ui.yml`：正式仓库的构建和两类 E2E 检查。
- `compose.yaml`、`compose.ui-e2e.yaml`：为全栈 UI 测试提供独立端口和数据库卷。
- `README.md`：新功能、运行方式和测试说明。
- `docs/ui-ux-redesign.md`：本说明文档。

## 验证记录

对应的 GitHub Actions 工作流执行了以下检查，结果均为通过：

- TypeScript 类型检查。
- Next.js 数据库连接版生产构建及 Pages 静态构建。
- Public Demo Playwright E2E。
- 独立 PostgreSQL 环境下的全栈 Playwright E2E。
- 桌面和移动视口截图采集。

可查看[工作流记录](https://github.com/winne-wang0505/jatas/actions/runs/46833120545)及其中的 `jatas-dashboard-before-after` 截图 Artifact。优化前基线为个人 Fork 的 `main`；优化版为 `ui-optimization`。截图便于比较视觉布局，自动化通过表示主要交互流程已验证，不等同于对每种设备和浏览器进行人工验收。

## 代码与预览

- [独立预览页面](https://winne-wang0505.github.io/jatas/preview/)
- [个人 Fork 的 ui-optimization 分支](https://github.com/winne-wang0505/jatas/tree/ui-optimization)
- [与个人 Fork main 的文件差异](https://github.com/winne-wang0505/jatas/compare/main...ui-optimization)

## 求职者视角集成

- 正式源码为 [goal1821/jatas](https://github.com/goal1821/jatas)，页面为 [公开演示](https://goal1821.github.io/jatas/)。
- 移除顶部 Candidate 切换器和 Candidates 管理列表，改为 My profile 与姓名入口；可以创建或更新自己的资料。
- 数据库仍以 Candidate 表和 candidate_id 表达求职者与申请的归属，API Contract 与数据库 Schema 未改变。本机原型未新增登录认证。
- Created 统一改为 Application created date，Trend 统一改为 Submission date，说明两组筛选的叠加关系。
- 保留 KPI、看板、真实阶段历史、Toast、Skeleton 和响应式设计。
- 正式仓库 CI 验证当前分支，移除依赖个人 Fork 分支与 /preview 的发布逻辑。Pages 仍由 gh-pages 分支提供。
