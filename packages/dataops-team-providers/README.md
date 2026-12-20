# @dataops/dsh-dataops-team-providers

> Team Provider v1 的 Host 插件：一个注册表 + 6 个固定工具，让各团队自己的上下文和 DevOps 通过 Provider 接进来。
> 状态：设计 + 实现样例（2026-12-19）。协议见 [设计](../../docs/design/team-provider-protocol.md) · [ADR 0020](../../docs/decisions/0020-team-provider-protocol.md) · [全量蓝图](../../prototype/team-provider-blueprint.html)。

## 它做什么

- 提供 Cordis service `dataopsTeamProviders`：`register(provider)` 返回幂等 disposer。
- 提供 6 个固定工具：`dataops_team_context_sources/search/get`、`dataops_requirement_sources/list/get`。
- 聚合多个 Provider：并行调用、各自超时、按 Provider 出结果；一家失败只进 `gaps`；同名条目并列返回，不合并。
- 支持标准 HTTP Provider：在 config 的 `httpProviders` 中加 `baseUrl`/`tokenRef`，不用写 DSH 插件。
- 所有结果带 `provider` 与 `asOf`；上下文详情带 `contextRef = {provider,id,version,digest}`，需求详情带 `sourceRef = {provider,id,revision?}`。

不统一团队知识模型：术语/指标/schema 的字段结构由团队自己定；`kind` 与 `subjects` 是开放的。

## 快速接线（DSH host 插件）

在 profile patch 中加：

```yaml
- insert:
    - id: dataops-team-providers
      name: '@dataops/dsh-dataops-team-providers'
      config:
        providerTimeoutMs: 4000
        maxResultsPerProvider: 5
        maxResultsTotal: 30
        maxResponseBytes: 262144
        httpProviders: []          # 可选：标准 HTTP Provider
```

### 方式 A：团队写 DSH Provider 插件

团队在自己的 Host 插件里注册一个对象（不要自己注册 Agent 工具）：

```js
const provider = {
  manifest: { protocolVersion: 1, id: 'retail', displayName: '零售数据团队', owner: 'retail-data', capabilities: ['context', 'requirement'] },
  context: { search: searchContext, get: getContext },
  requirements: { list: listRequirements, get: getRequirement },
}

export const name = 'retail-team-provider'
export const inject = ['dataopsTeamProviders']
export function apply(ctx) {
  ctx.effect(() => ctx.get('dataopsTeamProviders').register(provider))
}
```

完整可运行模板见 [@dataops/dsh-dataops-team-provider-sample](../dataops-team-provider-sample/README.md)。

### 方式 B：团队提供标准 HTTP API

实现 5 个只读端点，然后加 config：

```yaml
httpProviders:
  - baseUrl: http://127.0.0.1:4310     # 可带路径前缀
    tokenRef: RETAIL_CONTEXT_TOKEN      # 可选；从 credentials/env 解析，只放 Authorization 头
    id: retail-http                     # 仅作失败时的显示标签；真实 id 来自 manifest
```

| 端点 | 方法 | 请求体 | 返回 |
|---|---|---|---|
| `/v1/manifest` | GET | – | manifest |
| `/v1/context/search` | POST | `{query,kind?,subjects?,limit?}` | `{items, truncated?}` |
| `/v1/context/get` | POST | `{id,version?}` | ContextDocument |
| `/v1/requirement/list` | POST | `{query?,assignee?,limit?}` | `{items, truncated?}` |
| `/v1/requirement/get` | POST | `{id}` | RequirementDetail |

错误可以返回非 2xx + `{"error":{"code":"UNAUTHORIZED","message":"…"}}`。Host 映射 401/403/404/429/5xx 为稳定 code；超过 `maxResponseBytes` 拒绝。

## 契约摘要

`manifest`：`protocolVersion: 1`、`id`（小写字母数字 `.`/`_`/`-`，≤64）、`displayName`、`owner`、`capabilities`（`context`/`requirement`，至少一项），可选 `description`、`scope`、`contextKinds`。

`ContextCard`（search 返回）：必填 `id`、`kind`、`title`、`summary`；推荐 `aliases`、`version`、`owner`、`updatedAt`、`subjects`、`stale`、`sourceUrl`。search 不返回正文。

`ContextDocument`（get 返回）：card 字段 + `content`（string 或 JSON）。Host 补 `provider`、`asOf`，并计算 `contextRef.digest = sha256(normalized document)`。

`RequirementSummary`：至少 `id`、`title`；推荐 `status:{raw,phase}`、`owner`、`requester`、`revision`、`url`。`phase` 只能是 `new | in_progress | in_review | blocked | accepted | rejected | done | closed | unknown`。

`RequirementDetail`：再加 `goal`、`acceptanceCriteria[]`、`targets[]`、`links[]`、`attachments[]`、`fields{}`、`priority`、`dueAt` 等。`fields` 是团队自定义字段的开放 map。

## 工具路由语义

- 不传 `provider`：调用所有已声明该能力的 Provider；传了 `provider` 则只查它。
- 不存在的 `provider` → `UNKNOWN_PROVIDER`，不会静默查全部。没有 Provider → 空结果 + `NO_PROVIDER` gap。
- 同名条目→ 都保留，各自带 `provider`/`owner`；**不跨 Provider 合并、去重、自动裁决**。
- 一个 Provider 超时 → `gap {provider, code: TIMEOUT, message, retryable:true}`；其他 Provider 结果仍返回。
- 响应超 `maxResponseBytes`、缺必填字段 → 该 Provider 记 gap，不编造。
- `scope` 只做展示/路由提示，不是权限。权限必须在 Provider 内用调用者身份过滤。

## 配置项（`dataops-team-providers` 的 config）

| 键 | 默认 | 含义 |
|---|---|---|
| `providerTimeoutMs` | 4000 | 每个 Provider / HTTP manifest 的超时（50–120000） |
| `maxResultsPerProvider` | 5 | 每个 Provider 单次最多条数（1–50） |
| `maxResultsTotal` | 30 | 聚合结果总量上限，超出标 `truncated` |
| `maxResponseBytes` | 262144 | 单次 Provider 响应字节上限（最小 256） |
| `httpProviders` | `[]` | 标准 HTTP Provider 列表：`baseUrl` 必填，`tokenRef`/`id` 可选 |

## 运行自验证

```sh
cd packages/dataops-team-providers
npm test                                         # node:test 单测/契约/HTTP/生命周期
node scripts/smoke-apply.mjs                     # fake Cordis wiring smoke
node scripts/verify.mjs                          # 11 项端到端自验证（JSON 输出）
```

另在仓库根执行蓝图检查（需要本机 Chrome）：

```sh
node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint.html --slug team-provider-blueprint
node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint-delta.html --slug team-provider-blueprint-delta
```

## 边界 / 不做什么

- v1 只读：没有写 DevOps、回写状态、评论、actions；不修改现有 eDevOps 代码。
- 不建统一知识库/统一语义层/本体；不要求 Provider 返回同一套字段结构。
- 不复制 catalog 的物理 schema / lineage；团队上下文只放语义注释、口径与说明。
- Host Provider 插件是同位可执行代码：只安装可信包；集中部署优先 HTTP 纯数据 Provider。
- 上下文定义不是数据证据；数值结论仍需查询证据。
- 这是协议与样例实现，未做真实团队接入验收。内网切换顺序见设计文档 §10。
