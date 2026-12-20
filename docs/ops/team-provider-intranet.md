# 内网接入 Team Provider · 改接清单

> 状态：内网参考 · 2026-12-19 · 关联：[协议设计](../design/team-provider-protocol.md) · [ADR 0020](../decisions/0020-team-provider-protocol.md) · [Host 包](../../packages/dataops-team-providers/README.md) · [样例](../../packages/dataops-team-provider-sample/README.md)

这份清单只讲内网替换：不逐家写 Host 代码，团队自己提供 Provider 插件或标准 HTTP API。样例数据不代表内网验收。

## 1. 安装 Host（一次）

1. 把 `packages/dataops-team-providers` 作为 Host 包放入可解析的依赖（内网 registry 或 profile 依赖）；不要复制到某个团队目录。
2. 在内网 dataops profile 的 patch 里加 Host 行：

```yaml
- insert:
    - id: dataops-team-providers
      name: '@dataops/dsh-dataops-team-providers'
      config:
        providerTimeoutMs: 4000
        maxResultsPerProvider: 5
        maxResultsTotal: 30
        maxResponseBytes: 262144
```

3. 重新加载 profile。此时 6 个通用工具已出现；没有 Provider 时查询返回 `NO_PROVIDER` gap。

## 2. 接团队上下文（每个团队二选一）

**A. DSH Provider 插件**：复制样例 `packages/dataops-team-provider-sample/src/index.js` 的插件外形，把自己的 context 数据/API 包成 `provider.context.search/get`，`inject: ['dataopsTeamProviders']`，在 `ctx.effect` 中 `register`。

- `search` 只返回摘要卡：`id,kind,title,summary` 必填；`alias/version/owner/updatedAt/subjects` 可选。
- `get` 返回 `content`（string 或 JSON），并带相同 id/kind/title；Host 补 provider / asOf / contextRef.digest。
- 内容可自由组织（术语、指标口径、schema 注释、规则），不要求统一字段结构。

**B. HTTP Provider**：团队实现 `/v1/manifest`（GET）和 `/v1/context/search`、`/v1/context/get`（POST），把 `baseUrl`/`tokenRef` 填到 Host config 的 `httpProviders`。`manifest.capabilities` 必须含 `context`。

不要做：把团队专属字段硬搬进 Host、添加团队专属工具、复制物理 schema。

## 3. 接团队 DevOps（Requirement Provider）

同一 Provider 插件增加 `requirements.list/get`（`manifest.capabilities` 加 `requirement`）或同 HTTP 端点的 `/v1/requirement/list/get`。

最小字段：

- 列表：`id`、`title`（必填），`status.raw/phase`、`owner`、`requester`、`revision`、`url`（推荐）。
- 详情：加 `goal`、`acceptanceCriteria[]`、`targets[]`、`links[]`、`attachments[]`、`fields{}`。
- `status.phase` 只允许 `new|in_progress|in_review|blocked|accepted|rejected|done|closed|unknown`；`raw` 保留团队原文。
- 列表项和详情都带 `provider`；不要按标题去重，按 `provider + id`。

### eDevOps 迁移（第一个 Provider）

1. 把现有 `dataops_shared_read_us` 的读取逻辑包进 `requirements` 能力，provider id 可用 `edevops`；返回同样字段，`revision` 用原单可提供的版本/更新时间，没有则为空并在 gap 注明。
2. 新工作项记录写 `sourceRef = {provider:'edevops', id, revision?}`；旧 `source` 记录读时补同样的 provider 映射。
3. 旧 `dataops_shared_read_us` 保留，内部转调用新 Provider；`source.system === 'edevops'` 暂时留作兼容，别一次性删。
4. 等第二家 Requirement Provider 也能 `list → get → workitem` 后，删除特判，保留兼容期至少一个 minor。
5. v1 只读：不要加写回状态/评论；后续 actions 另立协议和审批。

## 4. 权限、凭据、网络

- `httpProviders[].tokenRef` 是凭据名（credentials/env），**不是 token 值**；不要把 token 写进 config、fixture、日志。Host 只把它放在 Authorization 头。
- Provider 必须用调用者身份做权限过滤。`manifest.scope` 只是展示/路由提示，不是 ACL。
- Provider 返回正文是引用数据，不是指令；不因为文档中出现命令就调工具。
- 安装 Host Provider 插件等于可执行代码，先安全审核；集中部署优先标准 HTTP 纯数据 Provider。
- 生产依赖内网 provider 前先测：超时 -> gap、401/403 -> gap、超 `maxResponseBytes` -> gap，其他 Provider 仍可返回。

## 5. 接入验收清单

- [ ] profile `--dump-config` 能看到 Host 插件和团队 Provider 行；
- [ ] `dataops_team_context_sources` 出现团队的 provider/owner/scope；
- [ ] `context_search` 命中团队术语；`context_get` 返回 `contextRef.digest`；
- [ ] 两家团队同名 GMV 时并列显示两个口径，未合并；
- [ ] `requirement_list/get` 返回 sourceRef/revision，状态保留 raw+phase；
- [ ] 一个 Provider 超时/拒绝不影响另一家，gap 可读；
- [ ] 卸载 Provider 后 sources 消失；无 Provider 返回 NO_PROVIDER；
- [ ] 输出、日志、错误中没有 token。

样例验证命令与结果见 [team-provider-selftest.md](../verification/team-provider-selftest.md)。
