# JATAS

Job Application Tracking and Analytics System 是一个以 PostgreSQL 为中心的全栈求职申请管理系统，面向求职者，支持个人资料、公司、职位、申请、面试、Offer 和仪表盘分析。

公开源码位于 [goal1821/jatas](https://github.com/goal1821/jatas)，在线体验为 [JATAS](https://goal1821.github.io/jatas/)。新版 UI 整合了 [winne-wang0505 的 UI 优化分支](https://github.com/winne-wang0505/jatas/tree/ui-optimization)，并按求职者视角调整个人资料与日期筛选。

[观看项目演示视频](https://www.dropbox.com/scl/fi/ia3drr2uvjkj7r69fiuhw/JATAS-video.mp4?rlkey=qhp0s70cr3iwq74gdglmp4w58&st=87vqe9qq&dl=0)。

预览使用浏览器内合成数据，每位访问者的数据保存在本机浏览器；顶部可通过 Reset demo 恢复样例。完整 PostgreSQL 版本按下文 Docker 步骤运行。

前端使用 Next.js、React、TypeScript、Tailwind CSS 和 Recharts。后端使用 FastAPI、Pydantic、SQLAlchemy 与 Psycopg。数据库版本为 PostgreSQL 17，迁移由 Alembic 管理。

## 快速运行

安装 Docker Desktop 和 Docker Compose，启动 Docker 后，在仓库根目录执行。

```bash
cp .env.example .env
docker compose build
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm seed --profile demo --seed 42
docker compose up -d api web
```

页面入口为 [本机应用](http://127.0.0.1:3000)，后端文档为 [Swagger UI](http://127.0.0.1:8000/docs)。首次运行导入 3 位候选人、12 家公司、60 个职位和 120 份合成申请。页面默认载入一个演示档案，通过 My profile 查看和编辑自己的资料；侧栏提供申请、职位和公司入口。界面不提供候选人名录或任意切换器。

系统用于可信本机环境，Compose 将网页和 API 端口绑定到回环地址。数据库默认通过 Compose 内部网络访问。数据库凭据在 `.env` 中配置，示例凭据用于本地开发。

日常重启执行 `docker compose up -d api web`，数据保存在 `pgdata` 卷。种子脚本会验证已存在数据，相同且完整的数据集可以重复调用，修改过的数据集会要求使用空数据库。

## UI/UX 工作区

- Overview 将四项真实 API 指标放在筛选栏之前；常用趋势日期快捷选项只控制活动趋势，创建日期和公司筛选控制 cohort 快照。导航与常用操作使用轻量 Lucide 风格线性 SVG 图标，不增加运行时依赖。
- Application Insights 只展示 Dashboard API 返回的数量与转化率，不推断未返回的结论。图表提示、空数据提示和加载骨架帮助区分真实零值与等待状态。
- Applications 支持 Table 与 Board 切换。Board 按七种现有状态分列，卡片只来自当前 API 分页；使用页脚翻页浏览其余结果。进入详情后，通过 Next status 提交服务端提供的合法状态转换。
- 详情页的 Recorded progress 与 Timeline 仅显示状态历史 API 中实际记录的阶段；跳过的阶段不会被补成完成状态。面试和 Offer 仍通过现有 API / Demo Adapter 编辑。
- 公开演示保留 Reset demo。完整数据库版继续用 Docker Compose 连接原 PostgreSQL 与 API。

## 使用流程

1. 在 My profile 建立或编辑自己的求职资料，在 Companies 和 Job listings 保存公司与岗位。
2. 在 Applications 点击 New application，搜索职位并建立 Draft；用 Table / Board 切换浏览方式。
3. 进入申请详情，通过 Update status 选择服务端允许的下一状态。
4. 添加多轮面试或 Offer，详情中的 Recorded progress / Timeline 显示已保存的历史记录。
5. 在 Overview 使用 Submission date 查看首次投递趋势；可选的 Application created date 筛选整批申请，影响 KPI 与趋势图。两组日期同时设置时叠加生效。

Application 与 Candidate、Job 的组合唯一。Offer、Rejected、Withdrawn 为申请终态。Offer 的接受、拒绝或过期在 Offer 详情记录。删除面试和 Offer 详情保留阶段历史，删除申请会级联删除该申请的子记录。

## 仓库结构

| 路径 | 内容 |
|---|---|
| `backend/app/models` | 八张表的 ORM 模型、约束和状态表 |
| `backend/alembic` | 固定 schema 与优化索引迁移 |
| `backend/app/schemas` | 请求、响应和筛选模型 |
| `backend/app/services` | CRUD、事务、行锁、版本检查及仪表盘组装 |
| `backend/app/queries` | API 和性能实验共享的分析 SQL |
| `backend/scripts` | 数据、验证、建库、实验、负载和图表入口 |
| `backend/tests` | 真实 PostgreSQL 集成测试 |
| `frontend/src` | 页面、交互组件、图表和生成的 API 类型 |
| `frontend/e2e` | 桌面及移动视口的完整操作流程 |
| `database/schema.sql` | 从已迁移 PostgreSQL 导出的 schema |
| `evaluation` | 数据 manifest、原始 CSV、执行计划及图表 |
| `docs` | 需求、技术设计与验收记录 |

根目录的银行系统练习文件与 JATAS 的 `database/` 分别保存。

实现与检查结果见 [验收记录](docs/verification.md)，实测数据见 [性能评估](evaluation/README.md)。

本次 UI/UX 优化前后差异、调整内容与使用收益见[优化说明](docs/ui-ux-redesign.md)。

## 测试与视觉验收

完整数据库版的 Playwright E2E 使用单独的 Compose project、测试端口及项目专属数据库卷。运行公开演示 E2E 时也应使用隔离的浏览器存储，不要连接真实业务数据库。

```bash
cd frontend
npm ci
npm run typecheck
npm run build
cd ..

export DB_HOST_PORT=65432 API_HOST_PORT=18000 WEB_HOST_PORT=13000

docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml up -d db
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml run --rm migrate
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml run --rm seed --profile demo --seed 42
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml up -d --build api web
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml exec -T web npm run test:e2e
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml run --rm api python -m scripts.validate_data --database runtime
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml down --volumes --remove-orphans
```

[Verify job seeker UI 工作流](https://github.com/goal1821/jatas/actions/workflows/verify-ui.yml) 对 main 和 PR 执行类型检查、两种生产构建、公开演示 E2E 与 PostgreSQL 全栈 E2E。完整数据库 E2E 使用独立的 Compose 项目、65432/18000/13000 端口和数据库卷。

Playwright 使用运行中的 web 和 api，创建独立求职者档案和岗位验证生命周期，结束后清理本次创建的记录。公开演示测试使用独立浏览器，验证个人资料保存、Table/Board、投递、面试、Offer 和统计增量。PostgreSQL 测试每例清理 jatas_test，测试连接串必须指向该数据库。

黄金样例可在测试库重建后导入。

```bash
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml run --rm api python -m scripts.manage_database --database test --recreate --migrate --confirm-database jatas_test
docker compose -p jatas-ui-check -f compose.yaml -f compose.ui-e2e.yaml run --rm api python -m scripts.seed --database test --profile golden
```

黄金样例包含 8 份申请和 25 条历史，状态分布为 `1,1,1,1,2,1,1`，面试率 3/7，Offer 率 2/7，面试到 Offer 转化率 1/3，四种已完成阶段的平均时长均为 24 小时。

## 数据和性能实验

在独立实验数据库中准备指定规模的数据，启动对应 API。

```bash
docker compose run --rm api python -m scripts.manage_database --database benchmark --create --migrate
docker compose run --rm api python -m scripts.seed --database benchmark --profile benchmark --applications 10000 --seed 42
docker compose --profile evaluation up -d api-benchmark
docker compose run --rm api python -m scripts.benchmark --database benchmark --query all --compare-indexes
docker compose run --rm api python -m scripts.load_test --database benchmark --concurrency 10 --duration 60
docker compose run --rm api python -m scripts.plot_results
```

改用 100000、1000000 规模前，先显式重建实验库。

```bash
docker compose run --rm api python -m scripts.manage_database --database benchmark --recreate --migrate --confirm-database jatas_benchmark
```

SQL 实验默认预热 5 次、测量 30 次，保留主键、唯一约束和固定支持索引，对比三项查询索引。实验结束恢复原索引配置。CSV 记录完整结果抓取的客户端往返时间，执行计划另存数据库节点与缓冲信息。负载测试默认预热 5 秒、持续 60 秒，p50、p95 针对成功响应，失败数独立报告。

`evaluation/manifests` 记录种子、时间范围、各表规模、数据摘要及环境，`raw` 保存逐次结果，`plans` 保存 EXPLAIN JSON，`figures` 保存由 CSV 生成的图。数据库 reset 仅接受测试或实验数据库名及匹配的确认参数。

## 本地开发

需要 Python 3.12、uv、Node.js 22 和 Docker。通过附加 Compose 文件将数据库端口映射到本机 55432。

```bash
docker compose -f compose.yaml -f compose.local.yaml up -d db
cd backend
uv sync --frozen
export DATABASE_URL=postgresql+psycopg://jatas:jatas_local@127.0.0.1:55432/jatas
uv run alembic upgrade head
uv run python -m scripts.seed --profile demo
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

在另一终端运行前端。

```bash
cd frontend
npm ci
npm run dev
```

公开演示复用同一套页面和组件，`public-demo` 提供静态路由，`src/lib/demo.ts` 提供浏览器内数据操作。构建 GitHub Pages 文件使用以下命令。

```bash
NEXT_PUBLIC_BASE_PATH=/jatas npm run build:pages
```

输出在 `frontend/public-demo/out`。将完整输出（包含 `.nojekyll`）发布到 gh-pages 分支根目录，GitHub Pages 继续使用该分支。CI 负责验证代码，不直接覆盖发布分支。在线演示详情使用 `/application/?id=...`，完整版本继续支持 `/applications/{id}`。

本地测试将 TEST_DATABASE_URL 设为回环地址 55432 的 jatas_test，实验同理配置 BENCHMARK_DATABASE_URL 与 BENCHMARK_API_URL。前端默认将 API 转发到 127.0.0.1:8000。修改 API 后，从 backend 导出 OpenAPI 并重新生成类型。

```bash
uv run python -c 'import json; from pathlib import Path; from app.main import app; Path("../frontend/openapi.json").write_text(json.dumps(app.openapi(), indent=2))'
cd ../frontend
npm run generate:api
```

## 故障定位

通过 `docker compose logs api`、`docker compose logs web` 和 `docker compose ps` 查看状态。ready 检查确认数据库连接与迁移版本，API 错误携带 request_id，便于关联服务端日志。409 版本冲突可在表单内加载最新值并检查输入后再次保存。

性能结果受硬件、Docker 配额、缓存和并发影响，报告需同时引用原始数据与环境记录。最终提交还需按课程要求上传仓库、录制 5–8 分钟视频，并在 `XXXX-report.pdf` 中填写交付链接。

## 个人资料与数据归属

Candidate 是数据库中求职者档案的实体名称，界面统一呈现为 My profile。页面通过已有的 candidate_id 关联自己的申请；旧 /candidates 书签显示个人资料，不展示人员列表。空数据库提供 Create profile，已有演示数据默认载入一个样例档案。

当前 PostgreSQL 版仍是可信本机课程原型，未实现登录认证或服务端按账户授权；URL 中的 candidate_id 是工作区引用，不能作为安全隔离。公开 Pages 的操作只保存到访问者自己的浏览器。面向真实多用户部署时需增加认证与服务端所有权校验。
