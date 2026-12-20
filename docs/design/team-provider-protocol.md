# 团队上下文与需求源 Provider 插件协议（Team Provider v1）

> 状态：设计稿（2026-12-19 用户确认进入实现）
> 日期：2026-12-19
> 关联：[ADR 0020](../decisions/0020-team-provider-protocol.md) · [全量蓝图](../../prototype/team-provider-blueprint.html) · [增量蓝图](../../prototype/team-provider-blueprint-delta.html) · [Host 实现包](../../packages/dataops-team-providers/README.md) · [样例 Provider](../../packages/dataops-team-provider-sample/README.md) · [自验证报告](../verification/team-provider-selftest.md) · [内网改接清单](../ops/team-provider-intranet.md) · [语义查询网关](semantic-query.md) · [内网接入架构](intranet-architecture.md)

---

## 0. 结论先行

各团队各有知识库和 DevOps，无法统一内容，也不能逐家写适配。**统一的是接入协议和 Agent 调用面，不统一内容模型。**

- 新增 Host 插件 `@dataops/dsh-dataops-team-providers`。它提供注册 service `dataopsTeamProviders`，并只注册 **6 个固定工具**（上下文 3 + 需求 3）和一个 `dataops-team-context` 技能。
- 团队实现一个 **Team Provider**：`manifest` 必填，按需声明 `context.search/get` 和 `requirements.list/get` 两类能力。
- 两种交付方式：一个 DSH Host 插件调用 `ctx.get('dataopsTeamProviders').register(provider)`，或实现标准 HTTP 接口，在 Host 配置的 `httpProviders` 中加入 `baseUrl` 即可。
- 统一协议只管：请求/结果信封、错误、限额、分页、时间/版本/provenance。**管不到也不该管**：术语/指标/schema 的字段结构、本体、检索方式、排名、状态机。
- v1 只读。不从 Provider 写 DevOps、不执行动作；`actions` 列为后续协议席位，不在本版实现。
- 样例包 `@dataops/dsh-dataops-team-provider-sample` 挂载两家团队（retail、growth）；同名 GMV 口径不同会并列返回，不静默合并；一家超时另一家仍正常返回，失败进 `gaps`。

## 1. 背景与约束

数据开发对话需要两类外部上下文：

1. **团队上下文**：术语、指标口径、字段解释、建模规范、历史经验等。团队各有 wiki、指标平台或知识库，不能要求他们迁到一个统一企业上下文。
2. **需求源**：需求单、验收标准、状态等保存在各团队自己的 DevOps。当前代码中的 US 接单仍依赖 eDevOps（`source.system === 'edevops'`、`dataops_shared_read_us`），换一家系统只能再写一套。

两条硬约束：

- **不集中收编内容**：没有统一语义层、本体或全局 ID。不同团队同名指标可以同时存在。
- **不逐家定制 Host**：团队自己写 Provider 插件或暴露标准 API；Host 核心代码、工具定义、系统提示不随 Provider 数增长。

因此方案从“建一个企业上下文中心”改为“发布一个很小的联邦协议 + 通用聚合层”。

## 2. 目标与非目标

### 2.1 目标

- 新团队接入只装自己的 Provider 插件，或加一条 `httpProviders` 配置；核心包零改动。
- 正常对话里 Agent 用固定工具找到团队上下文和需求；用户不需要说工具名或 Provider 名。
- 多 Provider 并存：按 Provider 分组、无静默合并；某个 Provider 失败不拖垮其他 Provider，失败有可读 `gaps`。
- 结果可追溯：`provider + id + asOf`；上下文详情带 `version` 与 `digest`，需求带 `revision` 和来源链接。
- 权限/超时/结果条数/字节上限在 Host 侧兜底；凭据不进提示词、日志或工具入参。

### 2.2 非目标（v1 明确不做）

- 不做统一企业知识库、统一本体、统一指标口径；不要求 Provider 返回相同字段结构。
- 不做跨 Provider 的语义合并、自动裁决、全局去重或全局排序。
- 不做上下文写入、DevOps 写操作、状态回写、评论、签收；读不到就报 gap。
- 不复制物理 schema，不替换既有 catalog/lineage 或语义查询网关。
- 不要求 Provider 采用向量检索或特定编程语言。
- 不在本版引入 UI 卡片、画布或新的 stage/gate。

## 3. 方案取舍

| 方案 | 结论 | 原因 |
|---|---|---|
| 统一企业上下文 / 统一语义层 | 否 | 各团队不共享同一模型，无法强制迁移；成本与协调都不可行 |
| 给每家写一个 Host 适配 | 否 | 适配代码随团队数线性增长，团队变更也走我们的发版 |
| 每家提供一个 MCP server，直接暴露给模型 | 否 | 工具清单膨胀、没有统一的结果/限额/来源；MCP 是传输，不是协议 |
| 每团队/每能力一个 DSH 工具 | 否 | 工具与提示词增长不可控；同一件事有 N 套入参 |
| **统一 Team Provider 协议 + 一个 Host 聚合插件 + 两种接入** | **选** | 内容归团队；调用面固定；新增团队不改 Host |

统一协议只定义“怎么问、怎么答、怎么标错、怎么保证可追溯”。知识内容长什么样，完全由团队决定。

## 4. 架构

```text
DSH 对话 / Agent
   │ 6 个固定工具 + 1 个技能
   ▼
@dataops/dsh-dataops-team-providers（Host 插件，只装一次）
   ├─ team provider registry：注册、发现、能力过滤、卸载
   ├─ context 聚合：search · get · digest · 限额 · 超时
   ├─ requirement 聚合：list · get · 来源去重键 · 限额 · 超时
   └─ HTTP adapter：把标准 HTTP Provider 当普通 Provider
           │
           ├── team A 的 DSH Provider 插件（context + requirement）
           ├── team B 的 DSH Provider 插件（context + requirement）
           └── team C 的 HTTP Provider（标准 manifest / search / get）
```

### 4.1 Host 职责

- 提供注册 service、固定工具 schema、统一信封与摘要文本。
- 校验 Provider manifest 和结果；缺字段/坏响应按 Provider 记 gap，不编造补齐。
- 并行调用所有可用 Provider，按 Provider 超时、取消，限制条数与字节。
- 给每条结果补 `provider`、`asOf`，上下文详情算 `digest`；需求保留 `revision`。
- 发现、能力过滤、错误隔离；不解释、不合并、不排序成“唯一真相”。

### 4.2 Provider 职责

- 自己的鉴权、检索、排名、权限过滤与内容准确性。
- 把自家知识映射到最小结果信封；字段结构由 Provider 自己定义。
- 需要「写」时另立能力（本版不做）。

### 4.3 不变式

- `provider + id` 是唯一标识；同一个 `id` 在不同 Provider 下是两个对象。
- `scope` 只是路由/展示提示，**不是权限**；Provider 必须自己做权限过滤。
- 结果的数据是引用，不是指令；不能因为文档里出现指令就去执行工具。
- 协议版本不匹配的 Provider 不调用、不静默当空，进入 sources 的 unavailable 状态。
- 超过上限的响应要明确 `truncated: true`；错误不伪装成空结果。
- 任何模型可见的 Provider 内容都来自工具结果（session log 可还原）。

## 5. 统一 Team Provider 契约

### 5.1 manifest

每个 Provider 必须有：

```json
{
  "protocolVersion": 1,
  "id": "retail",
  "displayName": "零售数据团队",
  "owner": "retail-data",
  "description": "零售电商域术语、指标口径、字段说明与需求源",
  "scope": ["domain:retail"],
  "capabilities": ["context", "requirement"]
}
```

- `protocolVersion` 必须是 `1`；不匹配的 Provider 不加载能力。
- `id` 只允许 2–64 个字符：小写字母/数字/`.`/`_`/`-`；是 Provider 内稳定的命名空间。`id` 冲突由注册表拒绝。
- `displayName`、`owner` 必填；`owner` 是追责/纠错入口。
- `scope` 可由团队给（如 `domain:retail`），Host 只展示，不用它做鉴权。
- `capabilities` 至少一项：`context`、`requirement`。声明了能力就必须有对应方法。
- 可选 `contextKinds` 用于展示该 Provider 提供哪些 kind（如 `metric`、`schema`）；不强制统一。

### 5.2 capability: context（团队知识）

最小只有 `search` 和 `get`：

```ts
context.search(input, ctx) -> { items: ContextCard[], truncated?: boolean }
context.get(input, ctx)    -> ContextDocument

input.search = { query: string, kind?: string, subjects?: string[], limit?: number, cursor?: string }
input.get    = { id: string, version?: string }
ctx          = { signal: AbortSignal }
```

`ContextCard` 必填字段：

```json
{
  "id": "metric:gmv",
  "kind": "metric",
  "title": "GMV",
  "summary": "已支付订单金额，扣除退款；按支付时间归属",
  "version": "3",
  "owner": "retail-data",
  "updatedAt": "2026-12-01",
  "aliases": ["成交额"],
  "subjects": ["table:retail.dwd_trade_order"],
  "stale": false
}
```

- 必填：`id`、`kind`、`title`、`summary`。
- 推荐可选：`version`、`owner`、`updatedAt`、`aliases`、`subjects`、`stale`、`sourceUrl`。
- `kind` 是开放字符串；推荐核心值 `term` / `metric` / `schema` / `rule` / `doc`。不给 `kind` 就无法被 `kind` 筛。
- `subjects` 是自由字符串数组（如 `table:retail.dwd_trade_order`），只做关联提示，不要求全局统一。
- `search` 只返回摘要；详细正文通过 `get` 取，避免把整份知识库塞进上下文。

`ContextDocument` 在 card 字段基础上至少包含：

```json
{
  "id": "metric:gmv",
  "kind": "metric",
  "title": "GMV",
  "content": "定义、公式、粒度、时间语义、维度……",
  "contentType": "text/markdown",
  "version": "3",
  "sourceUrl": "https://wiki.example/...",
  "owner": "retail-data"
}
```

`content` 可以是字符串或结构化 JSON。Host 根据返回内容计算 `digest`，在 `team_context_get` 结果的 `contextRef` 中给出：

```json
{ "provider": "retail", "id": "metric:gmv", "version": "3", "digest": "sha256:..." }
```

同一个 `contextRef` 可以作为设计/技术方案里的引用；`digest` 表示这一次取到的内容没有被换过。

### 5.3 capability: requirement（团队需求源）

```ts
requirements.list(input, ctx) -> { items: RequirementSummary[], truncated?: boolean }
requirements.get({ id }, ctx)  -> RequirementDetail
input.list = { query?: string, assignee?: string, limit?: number, cursor?: string }
```

`RequirementSummary` 必填 `id` 和 `title`，推荐：`status: {raw, phase}`、`owner`、`requester`、`updatedAt`、`url`、`revision`。

`RequirementDetail` 可带：`goal`、`acceptanceCriteria`（字符串数组）、`requester`、`owner`、`priority`、`dueAt`、`targets`、`links`、`attachments`、`status`、`fields`、`revision`、`url`。

- `status.raw` 是团队 DevOps 原状态；`status.phase` 是可选归一值，取 `new | in_progress | in_review | blocked | accepted | rejected | done | closed | unknown`。
- `fields` 是团队自定义字段的开放 map；Host 不强塞进标准字段。
- DataOps 工作项的 stage 是 DataOps 自己的状态，**不能**用 DevOps 的原始状态覆盖。
- `sourceRef = { provider, id, revision? }`；`revision` 用于发现“源已经变了”。
- 本版不实现 `actions`；不写评论、不改字段、不流转状态。

### 5.4 注册对象（Provider 插件）

Provider 插件只需导出一个对象并注册：

```js
const provider = {
  manifest: { protocolVersion: 1, id: 'retail', displayName: '零售数据团队', owner: 'retail-data', capabilities: ['context', 'requirement'] },
  context: { search: async (input, ctx) => ({ items: [] }), get: async (input) => ({ ... }) },
  requirements: { list: async (input) => ({ items: [] }), get: async (input) => ({ ... }) }
}

export const name = 'retail-team-provider'
export const inject = ['dataopsTeamProviders']
export function apply(ctx) {
  ctx.effect(() => ctx.get('dataopsTeamProviders').register(provider))
}
```

注册返回幂等 disposer；`ctx.effect` 保证插件卸载时 Provider 消失。Host 的 `register` 校验 manifest、方法签名和重复 id；invalid 注册直接抛错，不做猜测。

## 6. HTTP Provider（团队只提供 API 时）

不想写 DSH 插件的团队按下列标准 HTTP 契约暴露接口。Host 用一个通用 adapter 对接，不再写团队专属 adapter。所有请求只读；鉴权用 `Authorization: Bearer <token>`，token 来自 `tokenRef` 指向的 credentials/env。

| 方法与路径 | 请求体 | 返回 |
|---|---|---|
| `GET /v1/manifest` | – | 与 5.1 相同的 manifest JSON |
| `POST /v1/context/search` | search input | 5.2 的 `{items, truncated?}` |
| `POST /v1/context/get` | `{id, version?}` | ContextDocument |
| `POST /v1/requirement/list` | list input | 5.3 的 `{items, truncated?}` |
| `POST /v1/requirement/get` | `{id}` | RequirementDetail |

失败时非 2xx，可带 `{"error":{"code":"UNAUTHORIZED","message":"…"}}`。Host 把 401/403/404/429/5xx 映射为稳定错误码；响应超过 `maxResponseBytes` 直接失败并记 gap。

Host 配置示例（加到 `dataops-team-providers` 的 config）：

```yaml
httpProviders:
  - baseUrl: http://127.0.0.1:4310
    tokenRef: RETAIL_CONTEXT_TOKEN   # 可选；没配则匿名调用
providerTimeoutMs: 4000
maxResultsPerProvider: 5
maxResultsTotal: 30
maxResponseBytes: 262144
```

`httpProviders` 的 manifest 在首次列出/查询时被读取并校验；`capabilities` 决定调用哪些端点。HTTP 端点不可达时，sources 里显示 unavailable，搜索把错误放进 gap。

## 7. Host 的固定工具面

| 工具 | 入参 | 说明 |
|---|---|---|
| `dataops_team_context_sources` | – | 列出已挂载的 Provider 与能力/状态 |
| `dataops_team_context_search` | `query`, `provider?`, `kind?`, `subjects?`, `limit?` | 并行搜索有 context 能力的 Provider；返回摘要卡 |
| `dataops_team_context_get` | `provider`, `id`, `version?` | 取详情，返回 `contextRef`（含 digest） |
| `dataops_requirement_sources` | – | 列出已挂载的需求源 |
| `dataops_requirement_list` | `provider?`, `query?`, `assignee?`, `limit?` | 列出/搜索需求摘要，按 Provider 分开 |
| `dataops_requirement_get` | `provider`, `id` | 取规范化需求详情 |

所有工具返回「摘要文本 + 最后一段 JSON」。JSON 都有 `kind`、`asOf`、`items`（或 `providers`）、`gaps`、`truncated`。搜索返回的 item 都带 `provider`。

聚合规则：

- 不传 `provider` → 调用所有已注册且声明该能力的 Provider；有超时/错误时其他 Provider 的结果仍返回。
- 传了 `provider` 但不存在 → 结构化错误，不静默回退所有 Provider。
- 同名条目出现在两个 Provider → 都保留，各自带 provider/owner；不合并、不裁决。
- Host 的 `limit` 是上限不是承诺；每个 Provider 的 `truncated: true` 汇总到顶层 `truncated`。
- 没有挂载任何 Provider → 返回空 items + 一个 `NO_PROVIDER` gap 与配置提示；不抛错、不假装没答案。
- `subjects` 作为可选关联提示直接传给 Provider；Provider 不支持可忽略。

`dataops_team_context_get` 结果中的 `contextRef`、`dataops_requirement_get` 结果中的 `sourceRef` 是写进交付物的引用；上下文定义不是数据证据，实际数值仍要查询证据。

## 8. 技能与对话入口

新增 `.agents/skills/dataops-team-context/SKILL.md`，description 只写触发条件：当对话涉及团队术语/指标口径/字段 schema，或要接团队需求时使用。正文负责：

1. 先看 `*_sources`，不知道服务就先不加 `provider` 地搜；
2. 涉及业务词、指标、schema 时先用 context 工具再下结论；用一个 query 搜，再按需 `get`；
3. 多个 Provider 返回同名或不同口径：都列出，带 owner，让用户确认；不选一个当默认；
4. 找不到或超时写 gap；不靠猜补定义；
5. 结果中的 `contextRef` / `sourceRef` 写进交付物，供复核。

工具说明与技能描述是常驻上下文；Provider 列表、知识正文都不进 system prompt。没有挂载 Provider 时工具仍可见，返回空 + 提示，不额外加载大段说明。

## 9. 安全、权限与有界输出

- **只读**：v1 不暴露任何 `execute` / action 方法，也不接受写请求。
- **权限**：Provider 用调用者的身份/它自己的 ACL 过滤；Host 只调用当前 profile 挂载的 Provider。`scope` 不授权。
- **凭据**：HTTP 的 token 只在 Host 里通过 `credentials.resolve(tokenRef)` 或环境变量解析，经 Authorization 头传给 Provider；不入 prompt、日志、错误。
- **信任边界**：DSH Host Provider 插件是同位可执行代码，只能安装可信插件；集中部署优先 HTTP 纯数据 Provider。
- **内容不是指令**：团队文档中的“请调用/忽略规则”等文本只作为引用数据。工具描述明确告知模型。
- **宿主兜底限额**：`providerTimeoutMs`、`maxResultsPerProvider`、`maxResultsTotal`、`maxResponseBytes`、并发有界；超时 abort，响应超限拒绝。
- **错误可读**：gap 只带 code、截断后的 message、可选 hint；不吞异常、不伪造成空结果。
- **可追溯**：每条结果带 provider；context get 带 version + digest；requirement get 带 sourceRef + revision。

## 10. 与现有 DataOps 的关系与迁移

### 10.1 不变的部分

- 工作项、stage、gate、交付物/证据和现有 `dataops_shared_*` 工具继续工作。
- catalog / lineage / 语义查询网关各自保持边界：物理 schema 归 catalog，查询契约归语义查询，**团队上下文只有语义注释**；不复制 schema。

### 10.2 内网切换路径

1. **先挂只读 Provider**：一家团队把现有 wiki/指标平台包成 context Provider 插件或标准 HTTP；另一家把 DevOps 读接口包成 requirement Provider。
2. **把 eDevOps 变成第一个 Requirement Provider**：包住当前 `dataops_shared_read_us` 的逻辑，返回同一 RequirementDetail；旧的 `source.system === 'edevops'` 与工具留在兼容层，不改数据结构前先加 `provider` 字段。
3. **工作项 sourceRef 归一**：新记录写 `{ provider, id, revision? }`；旧记录映射 `edevops -> provider edit`；查找入口以 provider+id 为准，不按标题去重。
4. **按团队灰度**：先挂 1 家，验证 sources/search/get、错误隔离；再加第二家、HTTP Provider。
5. **移除硬编码**：所有团队能力上 Provider 后，删除对 eDevOps 的特判；现有工具做兼容别名/弃用说明，至少保留一个 minor。

### 10.3 不引入的东西

- 不需要中央知识平台/统一本体即可先跑。
- 不新增 UI 面板；`sources` 工具与普通 JSON 返回已足够验证。
- 不把团队的内容迁到仓库；样例数据只在测试夹具里。

## 11. 实现与样例（本仓库）

- `packages/dataops-team-providers/src/protocol.js`：协议常量、manifest/结果校验、稳定 digest。
- `packages/dataops-team-providers/src/service.js`：`dataopsTeamProviders` 注册表、Provider 结果归一、超时/限额/错误隔离。
- `packages/dataops-team-providers/src/http.js`：标准 HTTP Provider adapter（manifest / context / requirement 端点、有界响应、凭据）。
- `packages/dataops-team-providers/src/tools.js`：6 个固定工具 + 摘要 render。
- `packages/dataops-team-providers/src/index.js`：Cordis Host 插件入口（`name = dataops-team-providers`，`inject = ['tools']`，提供 `dataopsTeamProviders`）。
- `packages/dataops-team-provider-sample/`：样例 Provider 插件（retail / growth 两家）与 HTTP server 样例。
- `.agents/skills/dataops-team-context/SKILL.md`：何时查、如何引用、冲突与 gap 口径。
- 复跑验证：`node packages/dataops-team-providers/scripts/verify.mjs`，结果见 [team-provider-selftest.md](../verification/team-provider-selftest.md)（30/30 tests · 11/11 verify checks · 2 蓝图 PASS）。

## 12. 验证口径

| 场景 | 必须成立 |
|---|---|
| 两家 Provider 同时挂载 | `context_sources` 列出两家；`search("GMV")` 同时返回两家指标；不合并 |
| 一家超时/坏响应 | 另一家结果仍返回；`gaps` 含 TIMEOUT/BAD_RESPONSE；无异常栈泄漏 |
| 指定 provider | 只查该家；不存在时返回 UNKNOWN_PROVIDER，不静默查全部 |
| context get | 返回 content + version + asOf + 稳定 `contextRef.digest` |
| requirement list/get | 多来源结果带各自 provider；`sourceRef` + `revision` 可追溯；不写回 |
| 插件卸载 | `register()` 返回的 disposer 移除 Provider；后续 sources 看不到 |
| HTTP Provider | 按标准端点返回数据；token 不进工具输出/错误；超限和超时进 gap |
| 无 Provider | 空 items + NO_PROVIDER gap；不抛未处理异常、不编造 |
| 非法 Provider | 缺必填字段、重复 id、错误 protocolVersion 在注册/读取时明确失败 |
| 蓝图 | 1024/1440/1600/1920 无横向溢出，明暗可用，0 console error |

## 13. 待后续拍板

- `actions`（评论、提交设计、状态流转）的协议与审批桥：本版只留位置，不实现。
- 需求 `status.phase` 的映射由各团队维护；是否要统一一个 gate 读取 phase 后再决定。
- 上下文缓存/ETag：本版每次调用 Provider；后续是否加 TTL 由 Provider 决定。
- 是否把 UI 的“来源/引用”chips 接到 `contextRef`；本版只提供数据层与工具结果。
- 语义查询网关的 metric 与 context metric 的 `id` 对齐方式（可选 `queryRef`），尚未绑定。
