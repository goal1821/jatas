# JATAS 完整代码技术设计

版本 1.1，更新日期 2026-12-01，与 [需求分析](requirements.md) 配套。本文件说明代码结构、数据库、API、页面、数据生成、测试和运行协议。实际检查与实验结果见 [验收记录](verification.md)。

## 1. 架构与技术栈

系统采用分层单体后端和独立前端。浏览器通过同源 `/api/v1` 访问 FastAPI，数据库保留完整业务数据与状态历史，分析由 PostgreSQL 执行。

```mermaid
flowchart LR
    Browser[浏览器] --> Web[Next.js 前端]
    Web -->|同源 API 转发| API[FastAPI 路由与请求校验]
    API --> Service[业务服务与事务]
    Service --> ORM[SQLAlchemy 数据访问]
    Service --> Analytics[参数化分析 SQL]
    ORM --> DB[(PostgreSQL)]
    Analytics --> DB
    Migration[Alembic 迁移] --> DB
    Seed[确定性数据生成器] --> DB
    Bench[基准与负载脚本] --> API
    Bench --> DB
```

| 层 | 技术选择 | 约定 |
|---|---|---|
| 前端 | Next.js App Router、React、TypeScript | 页面与交互组件分开，接口类型从 OpenAPI 生成 |
| 样式与图表 | Tailwind CSS、Recharts | 图表提供单位、样本数及数值说明 |
| 后端 | Python 3.12、FastAPI、Pydantic v2 | 请求校验、响应模型和 OpenAPI 作为接口事实来源 |
| 数据访问 | SQLAlchemy 2.0 系列、Psycopg 3 | 使用同步 Session 与同步路由，单请求单 Session |
| 数据库 | PostgreSQL 17 | 统一用于运行、集成测试及实验 |
| 迁移 | Alembic | 顺序迁移作为 schema 的修改入口 |
| 数据与图表 | Faker、Python random、Matplotlib | 固定种子和时间基点，生成可分享的实验图 |
| 验证 | pytest、HTTPX、Playwright | 业务、PostgreSQL 集成及关键页面流程 |
| 运行 | Docker Compose、Node.js 22 | 首次实现时固定精确依赖与镜像版本 |

Python 依赖使用 `uv.lock`，前端使用 `package-lock.json`。构建采用 `uv sync --frozen` 和 `npm ci`。基线镜像选择 Python 3.12、Node 22、PostgreSQL 17，正式实验记录其补丁版本和镜像 digest。

Next.js 将 `/api/v1/:path*` 转发到 `http://api:8000/api/v1/:path*`。浏览器使用相对地址，容器内部地址由服务端配置管理。修改构建时读取的转发目标后重建前端。该方式基于 Next.js 的 rewrites 能力。[Next.js rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites)

## 2. 仓库结构与职责

```text
.
├── README.md
├── compose.yaml
├── .env.example
├── .gitignore
├── docs/
│   ├── requirements.md
│   ├── technical-design.md
│   ├── architecture.mmd
│   └── er-diagram.mmd
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── alembic.ini
│   ├── alembic/versions/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── errors.py
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── api/
│   │   ├── services/
│   │   └── queries/
│   ├── scripts/
│   │   ├── seed.py
│   │   ├── manage_database.py
│   │   ├── validate_data.py
│   │   ├── export_schema.py
│   │   ├── benchmark.py
│   │   ├── load_test.py
│   │   ├── indexes.py
│   │   └── plot_results.py
│   └── tests/
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── package-lock.json
│   ├── next.config.ts
│   ├── src/app/
│   ├── src/components/
│   ├── src/lib/api.ts
│   ├── src/lib/api-types.ts
│   └── e2e/
├── database/
│   └── schema.sql
└── evaluation/
    ├── README.md
    ├── manifests/
    ├── raw/
    ├── plans/
    └── figures/
```

API 路由负责 HTTP、字段校验和错误映射，Service 负责业务规则与事务，模型及查询负责持久化。列表和分析 SQL 保留在 `queries/`，方便性能实验复用。脚本复用枚举、约束和状态规则。

根目录现有 `schema.sql`、`er_design.md` 和 `constraints_notes.md` 的主题为银行系统练习。JATAS 的 schema 放在 `database/schema.sql`，由本项目的迁移导出。

## 3. 数据库设计

### 3.1 ER 关系

```mermaid
erDiagram
    COMPANY ||--o{ JOB_LISTING : publishes
    CANDIDATE ||--o{ APPLICATION : submits
    JOB_LISTING ||--o{ APPLICATION : receives
    APPLICATION ||--o{ INTERVIEW : schedules
    APPLICATION ||--o| OFFER : receives
    APPLICATION ||--|{ APPLICATION_STATUS_HISTORY : records

    COMPANY {
        bigint id PK
        varchar name
    }
    JOB_LISTING {
        bigint id PK
        bigint company_id FK
        varchar title
    }
    CANDIDATE {
        bigint id PK
        varchar email UK
    }
    APPLICATION {
        bigint id PK
        bigint candidate_id FK
        bigint job_id FK
        varchar status
        timestamptz applied_at
    }
    INTERVIEW {
        bigint id PK
        bigint application_id FK
        integer round_no
        timestamptz scheduled_at
    }
    OFFER {
        bigint id PK
        bigint application_id FK,UK
        numeric amount
    }
    APPLICATION_STATUS_HISTORY {
        bigint id PK
        bigint application_id FK
        integer sequence_no
        varchar from_status
        varchar to_status
        timestamptz occurred_at
    }
```

### 3.2 公共字段与类型

六个业务表均有以下字段，历史表单独定义。

| 字段 | PostgreSQL 类型 | 约束及含义 |
|---|---|---|
| id | BIGINT GENERATED ALWAYS AS IDENTITY | 主键，API 使用十进制字符串 |
| created_at | TIMESTAMPTZ | 必填，默认数据库当前时间，创建后固定 |
| updated_at | TIMESTAMPTZ | 必填，成功修改时更新，须 ≥ created_at |
| version | INTEGER | 必填，初值 1，须 ≥1，每次有效修改递增 |

文本输入先去除首尾空白。必填字符串须满足非空与最大长度，后端及数据库对必要的长度和空值规则分别校验。可选文本的空白输入归一为 `null`，备注允许空字符串。时间 API 使用带时区 ISO 8601，响应统一输出 UTC 的 `Z` 时间。

主键与外键在 JSON 中使用字符串，例如 `"101"`，路由和 SQL 层解析为正整数，避免 JavaScript 大整数精度问题。版本、分页和计数使用 JSON 数字。金额用十进制字符串返回。

### 3.3 Company 与 Candidate

| 表 | 字段 | 类型 | 规则 |
|---|---|---|---|
| companies | name | VARCHAR(200) | 必填，允许同名公司记录 |
| companies | industry | VARCHAR(100) | 可空 |
| companies | website | VARCHAR(2048) | 可空，后端仅接受 http/https |
| companies | location | VARCHAR(200) | 可空 |
| candidates | full_name | VARCHAR(100) | 必填 |
| candidates | email | VARCHAR(254) | 必填，小写、去空白、合法邮箱、UNIQUE |
| candidates | undergraduate_major | VARCHAR(200) | 可空，指候选人背景 |

Candidate 的专业字段用于求职背景。小组成员的本科专业属于报告 Group Information，由小组另行收集。

### 3.4 Job Listing

| 字段 | 类型 | 规则 |
|---|---|---|
| company_id | BIGINT | 必填，FK → companies.id，删除 RESTRICT |
| title | VARCHAR(200) | 必填 |
| location | VARCHAR(200) | 可空 |
| employment_type | VARCHAR(20) | 必填，FullTime / PartTime / Internship / Contract |
| source_url | VARCHAR(2048) | 可空，http/https |
| description | TEXT | 默认空字符串，API 最长 10000 字符 |
| deadline | DATE | 可空，允许保留已截止职位 |

截止日期用于提示，用户仍可为已截止职位补录申请。Job Listing 的编辑会影响申请中显示的职位信息。

### 3.5 Application

| 字段 | 类型 | 规则 |
|---|---|---|
| candidate_id | BIGINT | 必填，FK → candidates.id，删除 RESTRICT |
| job_id | BIGINT | 必填，FK → job_listings.id，删除 RESTRICT |
| status | VARCHAR(16) | 必填，七种申请状态之一，默认 Draft |
| source | VARCHAR(80) | 可空，例如官网、招聘平台、内推 |
| notes | TEXT | 默认空字符串，API 最长 10000 字符 |
| applied_at | TIMESTAMPTZ | 可空，第一次进入 Applied 时写入并固定 |

建立 `UNIQUE(candidate_id, job_id)`。候选人与职位关联在创建后固定，修改申请只允许 source、notes，状态通过专用接口变更。

数据库约束至少包括合法状态、`applied_at >= created_at`、Draft 时 applied_at 为 NULL，以及 Applied、Screening、Interview、Offer、Rejected 时 applied_at 必填。Withdrawn 可以来自 Draft，也可以来自已投递状态。

Application.status 和 applied_at 是为列表查询维护的历史投影。它们与历史的一致性由统一业务事务和数据校验脚本保证。

### 3.6 ApplicationStatusHistory

| 字段 | 类型 | 规则 |
|---|---|---|
| id | BIGINT GENERATED ALWAYS AS IDENTITY | 主键 |
| application_id | BIGINT | 必填，FK → applications.id，删除 CASCADE |
| sequence_no | INTEGER | 必填，≥1，UNIQUE(application_id, sequence_no) |
| from_status | VARCHAR(16) | 首条为 NULL，其他条为合法状态 |
| to_status | VARCHAR(16) | 必填，合法状态 |
| occurred_at | TIMESTAMPTZ | 必填，服务器记录，序号递增时允许时间相等 |

首条记录为 `NULL → Draft`，sequence_no=1，时间等于申请创建时间。后续记录要求 from_status 等于上一条 to_status，时间 ≥ 上一条时间，目标状态符合状态表。

序号唯一、合法枚举和首条形态使用数据库约束。跨行的连续性、时间顺序及合法转换通过服务验证和集成测试确认。历史记录通过状态业务写入，API 提供读取。

### 3.7 Interview

| 字段 | 类型 | 规则 |
|---|---|---|
| application_id | BIGINT | 必填，FK → applications.id，删除 CASCADE |
| round_no | SMALLINT | 必填，1–100，UNIQUE(application_id, round_no) |
| interview_type | VARCHAR(16) | 必填，Phone / Video / Onsite / Other |
| scheduled_at | TIMESTAMPTZ | 必填，可为未来时间 |
| location | VARCHAR(500) | 可空，用于地点或会议链接 |
| outcome | VARCHAR(16) | 必填，Pending / Passed / Failed / Cancelled，默认 Pending |
| notes | TEXT | 默认空字符串，API 最长 10000 字符 |

application_id 创建后固定。修改轮次时继续检查唯一约束。面试结果用于记录，申请状态由明确的状态操作管理。

### 3.8 Offer

| 字段 | 类型 | 规则 |
|---|---|---|
| application_id | BIGINT | 必填且 UNIQUE，FK → applications.id，删除 CASCADE |
| received_at | TIMESTAMPTZ | 必填，须在 applied_at 与当前服务器时间之间 |
| amount | NUMERIC(14,2) | 可空，有值时 ≥0，接口用十进制字符串 |
| currency | VARCHAR(3) | 必填，默认 HKD，三个大写英文字母 |
| pay_period | VARCHAR(8) | 必填，Monthly / Annual |
| expires_on | DATE | 可空，须 ≥ received_at 对应的香港日期 |
| decision | VARCHAR(8) | Pending / Accepted / Declined / Expired，默认 Pending |
| decided_at | TIMESTAMPTZ | Pending 时为空，其他决定必填，须在 received_at 与当前时间之间 |
| notes | TEXT | 默认空字符串，API 最长 10000 字符 |

decision=Expired 表示用户记录通知已过期，须有 expires_on 且该日期早于当前香港日期。后端检查跨表和当前时间条件，数据库检查同一行可表达的条件。

收到 Offer 的状态时间记录系统录入时刻，received_at 保留用户填写的实际收到时刻。首版阶段耗时衡量系统记录的阶段变化，报告应使用同一解释。

### 3.9 数据集元数据

增加运维表 `dataset_metadata`，用于原子记录数据导入和识别实验目标。该表最多一行，业务 ER 图展示前述七张业务表。

| 字段 | 类型 | 规则 |
|---|---|---|
| singleton_id | SMALLINT | 主键，CHECK(singleton_id=1) |
| dataset_id | VARCHAR(64) | 必填，生成参数、生成器版本及依赖锁哈希的 SHA-256 |
| profile | VARCHAR(16) | golden / demo / benchmark |
| parameters | JSONB | 必填，规模、种子、时间基点等参数 |
| generator_version | VARCHAR(64) | 必填，生成器版本 |
| table_counts | JSONB | 必填，各业务表导入记录数 |
| data_checksum | VARCHAR(64) | 必填，稳定业务字段的规范化摘要 |
| created_at | TIMESTAMPTZ | 必填，导入完成时间 |

生成器在导入业务记录的同一事务中写入元数据。提交后导出 `evaluation/manifests/{dataset_id}.json`，若文件导出中断，重试时可由数据库元数据重新生成。普通用户手工建立的空库允许没有元数据，此时健康检查中的 dataset_id 返回 null。

### 3.10 规范化、删除与迁移

Company、Job Listing、Candidate 分表存储各自属性。Application 将候选人与职位关联，Interview 与 Offer 通过 application_id 获取其上下文。

| 表 | 候选键 | 本模型采用的函数依赖 |
|---|---|---|
| companies | id | id 决定公司全部属性，公司名允许重复 |
| candidates | id、email | 任一候选键决定候选人全部属性 |
| job_listings | id | id 决定职位全部属性，company_id 为外键 |
| applications | id、(candidate_id, job_id) | 任一候选键决定申请全部属性 |
| application_status_history | id、(application_id, sequence_no) | 任一候选键决定该条事件全部属性 |
| interviews | id、(application_id, round_no) | 任一候选键决定该轮面试全部属性 |
| offers | id、application_id | 任一候选键决定 Offer 全部属性 |
| dataset_metadata | singleton_id | singleton_id 决定当前导入元数据全部属性 |

依据这些声明的函数依赖，每张表的非平凡函数依赖都以超键为决定因素，满足 BCNF，也满足 3NF。复合候选键表的业务属性依赖完整组合。公司名、候选人名、职位名和邮箱之间的其他依赖均不作假设。

当前状态和首次投递时间是明确维护的历史投影。报告需说明其读性能用途及事务一致性机制，避免把投影字段作为完全消除冗余的依据。

```text
删除 Company       存在 Job Listing 时 RESTRICT
删除 Job Listing   存在 Application 时 RESTRICT
删除 Candidate     存在 Application 时 RESTRICT
删除 Application   CASCADE 到 History、Interview、Offer
删除 Interview     删除该详情，保留阶段历史
删除 Offer         删除该详情，保留阶段历史
```

迁移分为 `0001_core_schema` 和 `0002_query_indexes`。前者创建表、约束和固定支持索引，后者创建用于性能对照的优化索引。`database/schema.sql` 从已迁移数据库导出，schema 变更提交迁移并更新快照。迁移入口持有 PostgreSQL 会话级 advisory lock，保护同时启动的迁移进程。Alembic 负责版本化升级，业务种子由独立脚本执行。[Alembic Tutorial](https://alembic.sqlalchemy.org/en/latest/tutorial.html)

## 4. 状态服务、事务与并发

### 4.1 状态图

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Applied
    Draft --> Withdrawn
    Applied --> Screening
    Applied --> Interview
    Applied --> Offer
    Applied --> Rejected
    Applied --> Withdrawn
    Screening --> Interview
    Screening --> Offer
    Screening --> Rejected
    Screening --> Withdrawn
    Interview --> Offer
    Interview --> Rejected
    Interview --> Withdrawn
    Offer --> [*]
    Rejected --> [*]
    Withdrawn --> [*]
```

状态表只定义一次，由 API、测试和数据生成器复用。页面可从申请响应的 `allowed_transitions` 获取有效选项，最终校验由后端完成。

### 4.2 事务边界

创建申请时，一次事务插入 Application 和首条 History。状态更新、新建面试及新建 Offer 以 Application 作为锁定入口。

1. Service 打开事务，使用 `SELECT ... FOR UPDATE` 读取申请。
2. 对状态命令，若目标等于当前状态，直接返回当前申请。
3. 比较 expected_version，陈旧版本返回 409。
4. 验证允许的转换及关联数据，读取最后一条历史序号。
5. 写入业务记录。若阶段变化，更新 status、首次 applied_at 并追加历史。
6. 同一次操作只将 Application.version 递增一次，同时更新 updated_at。
7. 提交后返回新状态与版本，异常时整体回滚。

记录状态时间时，在取得申请锁后读取数据库 `clock_timestamp()`，与最后事件时间取较大值，保证历史时间顺序。序号独立于 version，其他资料编辑也会改变 version。

所有对 Interview、Offer 的写操作先锁其 Application，再锁子记录，采用固定顺序。创建子记录携带 expected_application_version，编辑或删除子记录同时检查子记录版本。业务服务拥有提交边界，底层查询使用 flush 而不单独提交。

SQLAlchemy 的事务上下文支持在成功时提交、异常时回滚。PostgreSQL 的行锁用于串行处理同一申请的写入。[SQLAlchemy Transactions](https://docs.sqlalchemy.org/en/20/orm/session_transaction.html)、[PostgreSQL Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)

### 4.3 冲突、重试和删除

Candidate、Company、Job Listing 的 PATCH 和 DELETE 使用 expected_version 防止覆盖。Application 的所有修改都使用申请级版本，子记录修改后也使申请级版本递增。

并发插入重复申请、面试轮次或 Offer 由唯一约束兜底，约束异常在回滚后映射为 409。外键删除冲突同样回滚并返回 409，响应给出资源类型和关联数量。

状态命令的相同目标重试可安全返回当前申请。其他写操作因网络中断失去响应时，客户端先重新读取资源。申请以 Candidate 与 Job 唯一组合定位，面试以申请与轮次定位，Offer 以 application_id 定位。页面显示服务器已保存的结果或冲突信息。

删除申请在锁定并检查版本后执行级联删除。重复删除已经消失的资源返回 404。页面确认框显示面试、Offer、历史的关联数量。

## 5. REST API 契约

### 5.1 通用协议

前缀为 `/api/v1`，JSON 字段使用 snake_case。所有请求模型拒绝未知字段。PATCH 省略字段表示保留原值，可空字段传 `null` 表示清空，必填字段传 `null` 返回 422。

| 项目 | 约定 |
|---|---|
| 查询分页 | page 默认 1，page_size 默认 20，范围 1–100 |
| 列表响应 | `items`、`total`、`page`、`page_size` |
| 默认排序 | created_at 降序，再按 id 降序保证稳定顺序 |
| 允许排序 | created_at、updated_at；申请另支持 applied_at，空值置后 |
| 关键字 | q 去空白，最长 100 字符，按字面子串匹配，转义 LIKE 的 `%`、`_` |
| 创建 | 成功 201，返回资源及 Location 头 |
| 读取与修改 | 成功 200，返回资源 |
| 删除 | 成功 204，响应体为空 |
| 不存在 | 404，RESOURCE_NOT_FOUND |
| 业务冲突 | 409，VERSION_CONFLICT、INVALID_TRANSITION、DUPLICATE_RESOURCE、RESOURCE_IN_USE |
| 请求错误 | 422，VALIDATION_ERROR，含字段错误 |
| 数据库暂不可用或超时 | 503，DATABASE_UNAVAILABLE 或 QUERY_TIMEOUT |
| 未预期错误 | 500，INTERNAL_ERROR，返回 request_id |

响应计数和分页结果使用同一只读快照。SQL 参数使用绑定值，排序字段通过白名单映射。空列表 total=0，超出页码返回空 items 并保留实际 total。

日期字段使用 `YYYY-MM-DD`。`created_from`、`created_to` 为包含端点的香港日期，后端构造 UTC `[start, end)`。输入开始日晚于结束日返回 422，时间戳必须带时区。

### 5.2 CRUD 路由

表内每种资源均提供 GET 列表、POST 新建、GET `/{id}`、PATCH `/{id}`、DELETE `/{id}`。后续实现的 OpenAPI 应完整列出各响应模型和错误。

| 资源路径 | 新建必填字段 | 新建可选字段及默认值 | 列表筛选 |
|---|---|---|---|
| `/candidates` | full_name、email | undergraduate_major | q 匹配姓名或邮箱 |
| `/companies` | name | industry、website、location | q 匹配公司名，industry 精确匹配 |
| `/jobs` | company_id、title、employment_type | location、source_url、description、deadline | company_id、employment_type、q 匹配职位名 |
| `/applications` | candidate_id、job_id | source、notes | 必填 candidate_id，可选 status、company_id、q、created_from、created_to |
| `/applications/{application_id}/interviews` | round_no、interview_type、scheduled_at、expected_application_version | location、outcome=Pending、notes | outcome，默认按 round_no 升序 |
| `/offers` | application_id、received_at、pay_period、expected_application_version | amount、currency=HKD、expires_on、decision=Pending、decided_at、notes | 必填 candidate_id，可选 decision，返回分页 |

面试详情路由为 `/applications/{application_id}/interviews/{id}`，要求记录确实属于路径中的申请。Offer 详情路由为 `/offers/{id}`，查询单申请 Offer 可使用 `GET /offers?candidate_id=...&application_id=...`，结果为最多一条记录的列表。

各 PATCH 使用字段字典中可编辑的业务字段并必填 expected_version，至少包含一个业务字段。Interview 和 Offer 的 PATCH 还必填 expected_application_version。Candidate.email、Job.company_id 等可编辑属性继续接受约束检查。Application 只允许 source、notes 与 expected_version，Interview 与 Offer 的 application_id 在创建后固定。公共的 id、created_at、updated_at、version 由服务器管理。

终态申请的面试和 Offer 详情允许编辑与删除，以便更正记录，申请阶段继续由已有历史确定。只有新建子记录时执行第 4 节的状态联动。

DELETE 的 expected_version 通过查询参数提交。Interview 和 Offer 的 DELETE 同时提交 expected_application_version。Company、Job、Candidate 的详情响应包含各自下一层关联记录数，供确认和冲突提示使用。

### 5.3 状态、历史和分析路由

| 方法及路径 | 参数或请求体 | 响应 |
|---|---|---|
| `POST /applications/{id}/status-transitions` | target_status、expected_version | ApplicationRead，包含最新 version 和 allowed_transitions |
| `GET /applications/{id}/status-history` | 路径中的申请 id | 按 sequence_no 排序的完整历史数组 |
| `GET /analytics/dashboard` | candidate_id 必填，company_id、created_from、created_to 可选，trend_start、trend_end 必填 | 统一分析响应，趋势跨度最多 366 日 |
| `GET /health/live` | 无 | 进程可响应时 200 |
| `GET /health/ready` | 无 | 数据库可查询且迁移到预期 head 时 200，含 database、schema_revision、dataset_id，否则 503 |

健康检查的完整路径同样带 `/api/v1`。FastAPI 另外提供 `/docs` 与 `/openapi.json`，通过本机 8000 端口访问。

### 5.4 读模型

六实体的单条读取返回其公共字段和业务字段。JobRead 附 company 的 id 与 name。ApplicationRead 附 candidate 的 id 与 full_name、job 的 id 与 title、company 的 id 与 name，以及 allowed_transitions、interview_count、has_offer_details。

Interview 和 Offer 的写入响应额外携带最新 application_version，详情与列表响应也返回该字段。前端在写后重新获取申请详情，保持时间线、子记录与父版本一致。

ApplicationDetail 页面通过申请详情、历史、面试列表和 Offer 列表读取内容。后端使用有界查询批量加载列表所需的公司、职位和候选人，禁止按每一行追加独立关联查询。

### 5.5 请求与响应样例

```http
POST /api/v1/applications
Content-Type: application/json

{"candidate_id":"1","job_id":"12","source":"Company website","notes":"Graduate role"}
```

```json
{
  "id": "101",
  "candidate_id": "1",
  "job_id": "12",
  "status": "Draft",
  "source": "Company website",
  "notes": "Graduate role",
  "applied_at": null,
  "created_at": "2026-12-01T02:00:00Z",
  "updated_at": "2026-12-01T02:00:00Z",
  "version": 1,
  "candidate": {"id": "1", "full_name": "Demo Candidate"},
  "job": {"id": "12", "title": "Data Analyst"},
  "company": {"id": "3", "name": "Example Company"},
  "allowed_transitions": ["Applied", "Withdrawn"],
  "interview_count": 0,
  "has_offer_details": false
}
```

```http
POST /api/v1/applications/101/status-transitions
Content-Type: application/json

{"target_status":"Applied","expected_version":1}
```

成功后 status=Applied，version=2，applied_at 被写入，历史增加序号 2。接口写入时间以实际服务器时间为准。

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "记录已更新，请刷新后检查最新内容",
    "details": {"current_version": 3},
    "request_id": "3ca19b32-baca-450c-93bf-08798aa4fe81"
  }
}
```

422 的 details 使用数组，每项包含 field、message 和 type。客户端以 code 处理行为，以 message 显示提示。全局异常处理同时覆盖 FastAPI 的请求校验和 HTTP 错误，保持响应结构一致。[FastAPI Handling Errors](https://fastapi.tiangolo.com/tutorial/handling-errors/)

### 5.6 仪表盘响应结构

```json
{
  "as_of": "2026-01-06T00:00:00Z",
  "timezone": "Asia/Hong_Kong",
  "filters": {
    "candidate_id": "1",
    "company_id": null,
    "created_from": "2026-01-01",
    "created_to": "2026-01-01",
    "trend_start": "2026-01-01",
    "trend_end": "2026-01-03"
  },
  "summary": {
    "total_applications": 8,
    "submitted_count": 7,
    "interviewed_count": 3,
    "offered_count": 2,
    "interviewed_and_offered_count": 1
  },
  "status_distribution": [
    {"status": "Draft", "count": 1},
    {"status": "Applied", "count": 1},
    {"status": "Screening", "count": 1},
    {"status": "Interview", "count": 1},
    {"status": "Offer", "count": 2},
    {"status": "Rejected", "count": 1},
    {"status": "Withdrawn", "count": 1}
  ],
  "stage_reach": [
    {"stage": "Applied", "count": 7},
    {"stage": "Screening", "count": 3},
    {"stage": "Interview", "count": 3},
    {"stage": "Offer", "count": 2}
  ],
  "rates": {
    "interview_rate": {"numerator": 3, "denominator": 7, "value": 0.428571},
    "offer_rate": {"numerator": 2, "denominator": 7, "value": 0.285714},
    "interview_to_offer_rate": {"numerator": 1, "denominator": 3, "value": 0.333333}
  },
  "submission_trend": [
    {"date": "2026-01-01", "count": 0},
    {"date": "2026-01-02", "count": 7},
    {"date": "2026-01-03", "count": 0}
  ],
  "stage_durations": [
    {"stage": "Draft", "sample_count": 7, "avg_hours": 24.0},
    {"stage": "Applied", "sample_count": 6, "avg_hours": 24.0},
    {"stage": "Screening", "sample_count": 2, "avg_hours": 24.0},
    {"stage": "Interview", "sample_count": 2, "avg_hours": 24.0}
  ]
}
```

上例来自黄金样例的预期值。比率在 API 序列化时保留六位小数，统计前使用原始数值。没有样本时 value 或 avg_hours 返回 null。响应按固定状态顺序补齐空项。

## 6. 分析 SQL 与快照

### 6.1 一致的分析集合

仪表盘使用一次只读 REPEATABLE READ 事务，事务开始时建立快照并记录 as_of，同一请求中的所有查询使用同一 Session。created_from 与 created_to 转为 UTC 后作为 start_utc、end_utc 绑定。缺少日期边界时省略对应谓词。

以下 SQL 展示日期边界均存在的查询。可选公司过滤由查询构造器增加绑定谓词。相同逻辑由 API 和 benchmark 共享。

```sql
WITH cohort AS (
    SELECT a.id
    FROM applications AS a
    JOIN job_listings AS j ON j.id = a.job_id
    WHERE a.candidate_id = :candidate_id
      AND a.created_at >= :start_utc
      AND a.created_at < :end_utc
      AND a.created_at <= :as_of
), stage_flags AS (
    SELECT c.id,
           bool_or(h.to_status = 'Applied') AS submitted,
           bool_or(h.to_status = 'Interview') AS interviewed,
           bool_or(h.to_status = 'Offer') AS offered
    FROM cohort AS c
    JOIN application_status_history AS h ON h.application_id = c.id
    WHERE h.occurred_at <= :as_of
    GROUP BY c.id
)
SELECT count(*) AS total_applications,
       count(*) FILTER (WHERE submitted) AS submitted_count,
       count(*) FILTER (WHERE interviewed) AS interviewed_count,
       count(*) FILTER (WHERE offered) AS offered_count,
       count(*) FILTER (WHERE interviewed AND offered)
           AS interviewed_and_offered_count,
       count(*) FILTER (WHERE interviewed)::numeric
           / NULLIF(count(*) FILTER (WHERE submitted), 0) AS interview_rate,
       count(*) FILTER (WHERE offered)::numeric
           / NULLIF(count(*) FILTER (WHERE submitted), 0) AS offer_rate,
       count(*) FILTER (WHERE interviewed AND offered)::numeric
           / NULLIF(count(*) FILTER (WHERE interviewed), 0)
           AS interview_to_offer_rate
FROM stage_flags;
```

分析先聚合到每份申请，再计算指标，避免多轮面试和多条历史导致连接放大。创建时间和状态历史在同一事务内写入，保证每份正常申请至少有一条历史。

### 6.2 当前状态与投递趋势

当前状态按筛选后的 applications.status 分组，再由响应组装补齐七状态。阶段覆盖按筛选申请与历史去重，分别返回四个阶段的申请数。

投递趋势使用 applied_at，先转换为香港日期，再按日聚合。用绑定的 trend_start 与 trend_end 生成完整日期序列并左连接计数，补齐 0。以下片段中的 candidate_id、start_utc、end_utc 与同一 cohort 一致。

```sql
WITH days AS (
    SELECT CAST(:trend_start AS date) + n AS day
    FROM generate_series(
        0,
        CAST(:trend_end AS date) - CAST(:trend_start AS date)
    ) AS series(n)
), counts AS (
    SELECT (a.applied_at AT TIME ZONE 'Asia/Hong_Kong')::date AS day,
           count(*) AS count
    FROM applications AS a
    WHERE a.candidate_id = :candidate_id
      AND a.created_at >= :start_utc
      AND a.created_at < :end_utc
      AND a.applied_at IS NOT NULL
      AND a.applied_at <= :as_of
      AND a.applied_at >= :trend_start_utc
      AND a.applied_at < :trend_end_utc
    GROUP BY 1
)
SELECT days.day, COALESCE(counts.count, 0) AS count
FROM days
LEFT JOIN counts USING (day)
ORDER BY days.day;
```

启用 company_id 时，实际实现对各分析查询统一应用该过滤。查询构造器应复用候选人、公司、创建日期过滤条件，测试检查所有图表的筛选一致性。

### 6.3 阶段停留时间

```sql
WITH ordered_history AS (
    SELECT h.application_id,
           h.to_status AS stage,
           h.occurred_at,
           lead(h.occurred_at) OVER (
               PARTITION BY h.application_id
               ORDER BY h.sequence_no
           ) AS next_at
    FROM application_status_history AS h
    JOIN applications AS a ON a.id = h.application_id
    WHERE a.candidate_id = :candidate_id
      AND a.created_at >= :start_utc
      AND a.created_at < :end_utc
      AND h.occurred_at <= :as_of
)
SELECT stage,
       count(*) AS sample_count,
       avg(extract(epoch FROM (next_at - occurred_at)) / 3600.0) AS avg_hours
FROM ordered_history
WHERE next_at IS NOT NULL
  AND stage IN ('Draft', 'Applied', 'Screening', 'Interview')
GROUP BY stage;
```

窗口计算完成后再过滤已结束阶段。缺少下一事件的申请仍处于该阶段，平均值排除该开放区间。按 sequence_no 排序可处理同一时间发生的事件。窗口函数 LEAD 用于读取同一申请的下一条记录。[PostgreSQL Window Functions](https://www.postgresql.org/docs/17/functions-window.html)

## 7. 索引与查询策略

### 7.1 固定索引与优化索引

固定索引包括所有主键、唯一约束的索引，以及 job_listings(company_id)、applications(job_id)。History 的唯一索引已以前导 application_id 支持按申请读取，Interview 与 Offer 的唯一索引也支持父关联查询。

用于实验对照的初始优化索引如下。最终保留集根据实际查询计划和写入代价确定。

```sql
CREATE INDEX ix_app_candidate_created
    ON applications (candidate_id, created_at DESC, id DESC);

CREATE INDEX ix_app_candidate_status_created
    ON applications (candidate_id, status, created_at DESC, id DESC);

CREATE INDEX ix_app_candidate_applied
    ON applications (candidate_id, applied_at)
    WHERE applied_at IS NOT NULL;
```

第一项服务候选人申请列表和创建日期 cohort。第二项服务候选人加状态过滤及稳定排序。第三项用于时间趋势查询，是否采用由实测的筛选选择性确定。

组合 B-tree 的列顺序围绕等值筛选与范围、排序条件设计。索引占用空间与写入开销也纳入实验。[PostgreSQL Multicolumn Indexes](https://www.postgresql.org/docs/17/indexes-multicolumn.html)

### 7.2 查询约束

列表分页最大 100，精确 total 单独统计。性能实验同时记录计数 SQL 和取页 SQL，避免遗漏总数计算开销。深分页使用同一实现记录随 offset 增大的实际表现。

关键词搜索使用绑定的 ILIKE 字面子串匹配，并在实验中记录其实际扫描开销。首版 B-tree 索引实验聚焦候选人、状态和时间查询。

分析接口直接在数据库聚合，向前端返回紧凑结果。首版每次读取数据库，写操作后主动重新获取相关页面数据，保证演示中的图表及时更新。

## 8. 前端交互设计

| 路由 | 主要组件 | 写入后动作 |
|---|---|---|
| `/dashboard` | 个人资料入口、日期筛选、MetricCard、StatusChart、StageReachChart、TrendChart、DurationChart | 切换筛选重新读取统一分析响应 |
| `/applications` | 申请表格、筛选栏、新建表单、分页 | 保存成功后重新读取当前列表 |
| `/applications/[id]` | 申请摘要、状态操作、时间线、面试表、Offer 表单 | 任一修改后刷新申请、历史和子记录 |
| `/companies` | 公司表格与表单 | 更新关联数量和列表 |
| `/jobs` | 职位表格、公司筛选、职位表单、创建申请入口 | 创建后跳转申请详情 |
| `/profile` | 当前个人资料和表单 | 空库创建、资料查看与带版本的更新；`/candidates` 兼容旧书签 |

全局导航提供 My profile，顶部显示当前姓名，不提供候选人列表或切换器。已有 candidate_id 作为本机工作区引用继续写入链接；没有该参数时取一个演示档案，无数据时提供创建个人资料入口。查询参数不构成登录或服务端授权。

表单使用 OpenAPI 生成的类型，状态枚举与后端返回的 allowed_transitions 一致。用户点击保存后显示进度，成功后更新服务端结果。409 时保留用户输入并展示最新资源版本，供检查后再次提交。

请求档案上下文或筛选变化时取消旧请求，或用请求序号忽略旧响应，避免慢请求覆盖新页面。时间在 API 保留 UTC，界面统一显示香港时间。金额按 currency 和 pay_period 一起展示。

图表同时显示计数、单位和指标解释。比率无分母时显示“暂无数据”，已投递分母在页面可见。阶段覆盖图标记允许跳阶段，避免将四个阶段人数理解为严格逐级漏斗。

## 9. 数据生成与完整性校验

### 9.1 三种数据集

| profile | 规模及用途 |
|---|---|
| golden | 1 Candidate、8 Job Listing、8 Application、25 History，用于精确指标验证 |
| demo | 约 3 Candidate、12 Company、60 Job Listing、120 Application，覆盖页面演示 |
| benchmark | Application 为 10000、100000、1000000 三档，关联表与历史按配置生成 |

黄金样例八份申请均创建于 `2026-01-01T00:00:00Z`。每次后续状态按序号向后增加一天。因此七份申请在 1 月 2 日投递，已结束阶段时长均为 24 小时。Draft 样本数为 7，Applied 为 6，Screening 为 2，Interview 为 2。数据快照时点为 `2026-01-06T00:00:00Z`。

黄金样例为 A4、A5、A6 各生成一轮面试，为 A5、A8 生成 Offer 详情。所有明细时间遵守状态时间线与外键关系。

### 9.2 可复现生成协议

生成参数包含 profile、applications、seed、base_time、cutoff_time、生成器版本及依赖锁文件哈希。默认 seed=42，基准数据时间范围固定为 `2026-01-01T00:00:00Z` 至 `2026-11-30T23:59:59Z`。

基准数据建议使用 10000 Candidate、10000 Job Listing 和 300 Company，可容纳 100 万个唯一候选人与职位组合。以种子控制唯一组合采样，避免先构造完整笛卡尔积。对职位和投递量采用有偏分布，并保留稀有状态，记录各候选人的实际申请数量和各状态分布。

生成器先按合法状态路径生成申请，再生成连续历史、面试和 Offer。批量导入可以直接使用 COPY 或批量 INSERT，导入前复用状态规则，导入后执行完整性校验。每个固定数据集生成 manifest，包含各表记录数、参数、稳定业务字段校验摘要和运行版本。

导入在事务内完成，进程中断则该次导入回滚。首版生成器要求目标业务表为空，重复导入同一数据集且数据库元数据与当前数据摘要匹配时返回已存在。不同参数导入到非空库时返回明确错误。基准重建通过删除专用实验数据库并重新迁移完成，操作命令须显式包含目标数据库名。

数据内容和固定时间相同属于复现条件，序列主键以表内引用正确为要求。黄金样例用 A1–A8 的固定映射文件定位记录，测试依据该映射读取。

### 9.3 校验脚本

校验所有 FK、唯一组合和枚举，检查每份申请历史序号连续、初始 Draft、前后状态衔接、时间有序、最新历史与当前状态相同。applied_at 必须等于首次 Applied 的时间，历史出现 Interview 或 Offer 的申请必须已经 Applied。

校验候选人、职位与各子记录关联，校验黄金样例的阶段、比率、时长及空项。数据校验失败返回非零退出码，并报告资源 ID 与规则编号。

## 10. 测试与验收用例

测试使用独立的 PostgreSQL 测试数据库，先运行相同迁移。每个测试通过隔离事务或独立数据集清理恢复状态，并发用例使用两个独立数据库连接。

| 用例 | 操作 | 预期 |
|---|---|---|
| T01 | 创建合法申请 | Draft、version=1、恰好一条初始历史 |
| T02 | 重复创建相同候选人与职位申请 | 一个成功，重复请求 409，只有一份申请 |
| T03 | 遍历状态表所有允许转换 | 状态、applied_at、事件序号及版本符合规则 |
| T04 | Draft 直接转 Interview，终态尝试变更 | 409，申请与历史完整保留 |
| T05 | 相同目标状态重试 | 返回当前状态，版本和历史条数保持原值 |
| T06 | 追加历史前制造异常 | 事务回滚，当前状态及子记录均与操作前一致 |
| T07 | 两个连接以同一旧版本写不同目标 | 恰好一个成功，另一个 409，事件连续 |
| T08 | Applied 状态新建面试 | 面试与 Interview 事件一起提交，申请版本加 1 |
| T09 | 并发新增相同面试轮次或相同申请 Offer | 唯一约束生效，失败事务完整回滚 |
| T10 | Offer 直接录入与补录详情 | 合法状态进入 Offer，补录时只新增详情 |
| T11 | 删除有引用的公司、职位和候选人 | 409，返回关联信息 |
| T12 | 删除申请 | 该申请子记录全删除，其余申请数据一致 |
| T13 | 黄金样例查询 | 总数、七状态、阶段覆盖、比率及耗时全部符合预期 |
| T14 | 空候选人或空筛选 | 总数 0、固定项补 0、比率和平均值为 null |
| T15 | 香港 00:00 边界前后投递 | UTC 转换后的日期归组正确，结束日包含 |
| T16 | 一份申请多轮面试 | 面试率按申请计数，分子保持一份 |
| T17 | 跳过面试直接 Offer | Offer 数增长，面试到 Offer 分子仅统计交集 |
| T18 | 档案上下文或筛选变化后旧请求较晚返回 | 取消旧请求，页面继续显示当前上下文的数据 |
| T19 | 分页、排序和多条件组合 | 稳定顺序，total 与过滤一致 |
| T20 | 迁移、种子与全新克隆 | 空库升级、导入、重启和 README 主线通过 |

页面流程至少覆盖创建公司与职位、创建并投递申请、记录面试、录入 Offer、仪表盘更新及删除确认。前端构建与类型检查、后端必要测试、数据完整性验证均为提交前检查。

## 11. 性能实验设计

### 11.1 代表性查询

| 查询 | 参数及观察点 |
|---|---|
| Q1 | candidate_id 加创建时间分页，包含 total 与第一页 |
| Q2 | candidate_id、status 加创建时间筛选，观察组合索引 |
| Q3 | 固定候选人及创建日期的阶段覆盖与转化率，观察历史连接和聚合 |
| Q4 | 投递日期趋势和阶段平均时长，观察范围过滤与窗口计算 |
| Q5 | 应用→职位→公司的详情连接，检查索引与关联加载 |

每档数据至少选择一个典型候选人和一个高申请量候选人，记录其真实 cohort 大小。另以相同 SQL 的全体候选人版本做数据库聚合规模实验，明确标注是否存在 candidate_id 谓词。

### 11.2 基线与优化对照

1. 在专用实验数据库导入固定种子数据，执行完整性校验和 ANALYZE。
2. 基线保留主键、唯一约束及固定支持索引，移除第 7 节的命名优化索引。
3. 执行固定参数查询，预热 5 次，测量至少 30 次。
4. 创建指定优化索引，再 ANALYZE，使用完全相同的数据与参数重测。
5. 比较有序结果或规范化结果的哈希，确认优化前后结果一致。
6. 保存 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`，记录执行节点、实际行数和缓冲命中。
7. 保存每次测量原始值，并计算 median、p95、最小值及最大值。

多轮对照交替执行基线与优化配置，减小运行顺序偏差。暖缓存作为主结果，记录数据库和操作系统缓存条件。百万行数据中，Application 数、History 数和数据库总大小分别报告。

EXPLAIN ANALYZE 会执行查询，实验以只读 SELECT 为对象。执行计划的 Execution Time 与客户端往返耗时分别记录，图表标明所用指标。[PostgreSQL Using EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html)

### 11.3 API 负载

优化配置下对申请列表和统一仪表盘分别测试 1、10、25 并发，每组预热后持续 60 秒，记录 p50、p95、吞吐、成功请求数、HTTP 失败数与客户端超时数。固定连接池、后端 worker 数和容器 CPU、内存限制。吞吐按成功请求数 / 实际测量秒数计算。

以 1 万条申请、10 并发时列表 p95 ≤1 秒、仪表盘 p95 ≤3 秒为设计目标。更大数据量记录实际扩展表现。若结果未达目标，保留原始结果、原因分析和针对性优化后的复测。

### 11.4 结果文件

`evaluation/raw/query_timings.csv` 至少包含 git_sha、dataset_id、scale、cohort_size、query_id、index_mode、run_no、elapsed_ms、rows、result_hash。

`evaluation/raw/api_load.csv` 至少包含 git_sha、dataset_id、endpoint、concurrency、duration_s、requests_ok、requests_failed、throughput_rps、p50_ms、p95_ms。

manifest 记录 OS、CPU、内存、Docker 资源限制、数据库版本与设置、连接池参数、依赖锁哈希、随机种子和数据生成时间。图表展示查询时延与数据规模、基线与优化对照，全部由原始 CSV 生成。

## 12. 运行、配置与日志

### 12.1 Compose 服务

| 服务 | 职责 | 暴露方式 |
|---|---|---|
| db | PostgreSQL 与持久卷 | Compose 内部网络访问 |
| migrate | 执行 alembic upgrade head 后退出 | 一次性初始化任务 |
| seed | 按指定 profile 导入数据 | 通过命令显式运行 |
| api | FastAPI 与 Uvicorn | `127.0.0.1:8000` |
| web | Next.js 前端与 API 转发 | `127.0.0.1:3000` |
| api-benchmark | 使用相同后端镜像，连接实验数据库 | evaluation profile，`127.0.0.1:8001` |

db 使用 pg_isready 健康检查，migrate 等待 db healthy，api 等待 migrate completed successfully。ready 检查同时确认数据库连接与迁移 head。Compose 通过 healthcheck 与依赖条件控制准备顺序。[Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)

### 12.2 环境变量

| 变量 | 含义 |
|---|---|
| POSTGRES_USER / POSTGRES_PASSWORD | 本地数据库凭据 |
| POSTGRES_DB | 默认运行数据库 jatas |
| DATABASE_URL | SQLAlchemy 格式的 PostgreSQL 连接串 |
| TEST_DATABASE_URL | 独立测试数据库连接串 |
| BENCHMARK_DATABASE_URL | 独立实验数据库连接串 |
| BENCHMARK_API_URL | 默认 http://api-benchmark:8000，负载脚本的内部目标 |
| API_INTERNAL_URL | 前端容器转发目标，默认 http://api:8000 |
| DISPLAY_TIMEZONE | 固定 Asia/Hong_Kong |
| LOG_LEVEL | 默认 INFO |

默认运行、测试、实验数据库分别命名为 jatas、jatas_test、jatas_benchmark。`scripts.manage_database` 通过当前本地开发数据库用户创建指定测试或实验数据库，并对目标执行 Alembic 迁移。Compose 的本地数据库用户需要创建这些数据库的权限。

`seed --profile benchmark`、索引切换和 benchmark 命令要求显式选定实验连接。重建脚本验证目标名为 jatas_benchmark，再要求命令携带 `--confirm-database jatas_benchmark`，避免误清演示数据。schema 迁移与日常启动均保持已有业务数据。

### 12.3 实现后应提供的标准命令

以下命令是代码需实现的运行协议。

```bash
cp .env.example .env
docker compose build
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm seed --profile demo --seed 42
docker compose up -d api web
```

测试与实验通过以下入口初始化目标数据库。端到端测试使用运行中的 web 与 api。

```bash
docker compose run --rm api python -m scripts.manage_database --database test --create --migrate
docker compose run --rm api pytest
docker compose run --rm web npm run typecheck
docker compose run --rm web npm run build
docker compose run --rm web npm run test:e2e
docker compose run --rm api python -m scripts.validate_data --database runtime
docker compose run --rm api python -m scripts.manage_database --database benchmark --create --migrate
docker compose run --rm api python -m scripts.seed --database benchmark --profile benchmark --applications 100000 --seed 42
docker compose run --rm api python -m scripts.benchmark --database benchmark --query all --compare-indexes
docker compose run --rm api python -m scripts.indexes --database benchmark --mode optimized
docker compose --profile evaluation up -d api-benchmark
docker compose run --rm api python -m scripts.load_test --database benchmark --concurrency 10 --duration 60
docker compose run --rm api python -m scripts.plot_results
```

Playwright 测试镜像安装 Chromium 和系统依赖，baseURL 固定为 `http://web:3000`。API 负载测试使用 api-benchmark，开始前比对其 ready 响应中的 database、schema_revision、dataset_id 与实验数据库元数据，确保命中指定数据集。索引对照脚本退出时恢复启动前的优化索引配置，负载测试前显式切换到 optimized。

### 12.4 日志与错误诊断

每个请求生成 request_id，响应头和错误体携带该值。日志记录 method、path、HTTP 状态码和 elapsed_ms，数据库异常记录服务端堆栈。配置日志脱敏连接串，业务日志使用资源 ID 定位数据。

数据库连接池参数固定并记录，首版每进程 pool_size=5、max_overflow=5、pool_timeout=10 秒，worker=1，实验时保持相同配置。运行 API 的 statement_timeout 默认 10 秒，超时返回 503 和 QUERY_TIMEOUT。数据库基准连接的超时独立设置并记录为实验参数。

## 13. 实现与验收顺序

M1 先实现工程、迁移、实体和黄金样例。M2 完成 CRUD 与状态服务，并通过事务及并发验证。M3 连接页面和真实接口。M4 完成分析与仪表盘。M5 运行数据规模和索引实验。M6 完成全新克隆复现与交付材料。

每次合并前核对受影响的 API 类型、迁移、数据生成和测试。最终代码版本应完成 FR-01 至 FR-20、核心用例及三档实验，README 保留可以直接复制执行的真实命令。报告图表必须对应已保存的原始结果与提交版本。

应用、迁移、数据生成、自动测试与三档性能结果已提供，具体验收命令及结果见验收记录。
