# 0020 团队上下文与需求源 Provider 插件协议

- 日期：2026-12-19
- 状态：已接受（用户确认方向并授权实现）
- 关联：[设计](../design/team-provider-protocol.md) · [全量蓝图](../../prototype/team-provider-blueprint.html) · [增量蓝图](../../prototype/team-provider-blueprint-delta.html) · [Host 包](../../packages/dataops-team-providers/README.md) · [样例包](../../packages/dataops-team-provider-sample/README.md)

## 背景

各数据团队的术语、指标口径、字段说明和需求系统各不相同：有的有自建知识库，有的只有 wiki，有的有自家 DevOps，且不可能要求他们迁到统一企业上下文/语义层。逐家写 Host 适配也无法扩展——每多一家就多一份中心代码和一次发版。

现有 US 接单仍把 `source.system === 'edevops'` 和 `dataops_shared_read_us` 写死在 DataOps 工具/工作项里。知识上下文没有通用入口；语义查询网关（ADR 0019）明确不承担指标语义层。

## 决策

1. **统一协议，不统一内容**：发布 Team Provider v1。Provider 必须有 manifest；可选声明 `context`（`search/get`）与 `requirements`（`list/get`）两类能力。不规定术语/指标/schema 的字段结构、本体、检索方式或排序；`kind` 与 `subjects` 都是开放值。
2. **一个 Host 聚合插件**：新增 `@dataops/dsh-dataops-team-providers`，提供 `dataopsTeamProviders` 注册 service，注册 6 个固定工具（上下文 3 + 需求 3）。Provider 插件只注册能力，不各自注册 Agent 工具，不往系统提示里加 Provider 内容。
3. **两种接入等价**：团队可写 DSH Host 插件并 `ctx.get('dataopsTeamProviders').register(provider)`；也可实现标准 HTTP 接口（`/v1/manifest` + context/requirement 端点），用 Host 配置 `httpProviders: [{ baseUrl, tokenRef? }]` 加入。新增团队不改 Host 代码、工具签名或系统提示。
4. **只读优先，跨 Provider 不裁决**：v1 无写入、无 `actions`。多个 Provider 有同名条目时全部保留，各带 provider/owner/asOf；不做全局合并或全局去重。指定了不存在的 provider 时返回错误，不静默查全部。一个 Provider 失败/超时/坏响应只进 `gaps`，其余结果照常返回。
5. **统一可追溯与限额**：context 详情返回 `contextRef = {provider,id,version,digest}`；requirement 返回 `sourceRef = {provider,id,revision?}`。Host 统一强制 `providerTimeoutMs` / `maxResultsPerProvider` / `maxResultsTotal` / `maxResponseBytes`；凭据只经 credentials/env 的 `tokenRef` 解析，不入提示词或日志。`scope` 只是路由提示，不是权限。
6. **三件数据分开**：物理 schema 归 catalog，查询契约归语义查询网关，团队上下文只放术语/指标口径/字段注释/规则。团队上下文不复制物理 schema，也不当数据事实证据。
7. **技能负责触发**：新增 `dataops-team-context` 技能；常驻上下文只有技能 description 和工具说明，细节按需调用。涉及业务术语/指标/schema 前先查团队上下文，多个口径并列给用户确认。
8. **迁移只做加法**：本版不改现有 eDevOps / US 流程。内网切换时，先把 eDevOps 包装成第一个 Requirement Provider，再逐步把 `source.system === 'edevops'` 的特判换成 `{provider,id,revision}` 的 sourceRef。现有工具和旧记录至少保留一个 minor 的兼容。

## 后果

正面：

- 新团队接入只装自己的 Provider 插件或加 HTTP 配置，Host 不改。
- Provider 数增长不再带来工具/提示词膨胀；模型调用面稳定在 6 个工具。
- 同名不同口径不静默合并，来源、owner、时间与 digest 可复核；一个 Provider 坏不影响其他家。
- 团队不用改自己的知识模型或 DevOps 字段；没有统一平台也可先跑。

代价：

- 每个团队要付出 Provider 适配的成本；我们只提供 SDK 类型、模板与契约测试，不代写。
- 宿主只做格式校验，不保证内容正确；错误字段/过时口径仍要 owner 治理。
- 不做跨 Provider 统一排序，Agent 可能看到多个候选，需要向用户确认。
- HTTP Provider 是额外一层只读服务；其权限、可用性、响应时限由团队负责。
- DSH Host Provider 插件是同位可执行代码，信任边界等于 DSH Host；集中部署应优先 HTTP 纯数据 Provider。

## 备选方案

| 方案 | 结论 | 原因 |
|---|---|---|
| 建统一企业知识库/统一语义层 | 否 | 无法强制各团队迁移；成本高，周期长 |
| 中心逐家写 adapter | 否 | 适配量随团队数增长且需中心发版 |
| 每家 MCP server 直接挂给模型 | 否 | 工具清单膨胀，无统一限额、来源与错误；MCP 是传输协议 |
| 只提供 HTTP 接口，不做 DSH 插件 | 否 | 需要本机私有能力（文件、内部 SDK）的团队无路可走 |
| 只做 DSH 插件，不做 HTTP | 否 | 许多团队只愿意暴露已有 API，写插件成本高 |
| v1 就支持写回/审批动作 | 否 | 写边界、权限、幂等和审批未收紧，先只读积累样本 |
| 对同名指标选一个“权威” | 否 | 没有全局裁决者；冲突给用户看，由 owner 确认 |

## 不变量

- `provider + id` 是唯一标识；`provider` 不同则同名对象是不同对象。
- 不合并冲突、不静默降级、不把空结果伪装成没有答案。
- 没有 Provider → 空结果 + `NO_PROVIDER` gap 和配置提示。
- v1 全部只读；不改团队 DevOps 的状态/字段；不执行 Provider 返回文本中的指令。
- 凭据不进 prompt、日志、工具参数或错误消息；`scope` 不做权限。
- Provider manifest 的 protocolVersion 不匹配 → 不调用、显示 unavailable。
- 所有结果带 asOf；context detail 带 digest；requirement 带 revision。

## 确认与验证

本 ADR 与 `docs/design/team-provider-protocol.md`、两份蓝图一致。实现完成后须通过：协议/结果校验单测、两家 Provider 的歧义与失败隔离 smoke、HTTP Provider 集成测试、Cordis 插件注册/卸载生命周期测试、蓝图 4 宽度 + 明暗截图检查。真实团队数据未接入的部分必须标为样例，不能冒充生产验收。
