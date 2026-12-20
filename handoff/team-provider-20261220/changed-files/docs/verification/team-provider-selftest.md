# Team Provider v1 自验证报告

> 日期：2026-12-19 · 工作项：`workitems/2026-12-19-team-provider-protocol/` · 证据：`evidence/ev-20261219-001-selftest.yaml`
> 环境：macOS arm64 · Node v22.22.0 · 本地 dev · 全部样例都是合成 fixture，无真实团队数据、无生产凭据。

## 结论

**PASS（实现样例自验证）**：Team Context + Requirement Provider 两类契约、Host 聚合插件、6 个通用工具、两家样例 Provider 与 HTTP adapter 已实现并通过下列检查。**不是**真实团队接入验收。

| 检查 | 结果 |
|---|---|
| `packages/dataops-team-providers` · `npm test` | 30 / 30 pass（protocol 7、service 12、http 5、tools/lifecycle 6） |
| host `npm run check` | PASS：`node --check` + `smoke-apply` + real Cordis composition smoke |
| sample `npm run check` | PASS：syntax + sample smoke |
| `node scripts/verify.mjs` | 11 / 11 checks pass，JSON 见 [team-provider-selftest.json](team-provider-selftest.json) |
| `node scripts/verify-local.mjs` | 18 / 18 gates PASS（含新增 2 条） |
| 全量蓝图 `team-provider-blueprint.html` | PASS：4 宽度（1024/1440/1600/1920）无溢出、明暗切换 OK、0 console error |
| 增量蓝图 `team-provider-blueprint-delta.html` | PASS：同上 |
| `node scripts/check-dataops-workitem.mjs` | PASS |
| 临时 DSH_HOME 的 `dsh --profile dataops --dump-config` | 能读到 `dataops-team-providers`、`dataops-team-provider-sample` 两行（未在 GUI 会话里启动） |

蓝图检查有一次环境警告：headless Chrome 的 `prefers-color-scheme` 启动时报告 dark（因此初始主题不是 light，但脚本仍能完成 light↔dark 切换并出 4 张有效截图）；不是页面失败。两份 report 的 `pass: true`、`consoleErrors: []`。

## 关键验证场景（verify.mjs）

1. 固定工具面 = 6 个工具；没有 Provider 专有工具或逐家提示词。
2. 两家样例 Provider 并挂：`context_sources` 列出 `retail`、`growth`。
3. `requirement_list(query="直播活动营收")` → `RETAIL-1042` → `requirement_get` 得 `sourceRef.revision=rev-7`、`status.phase=in_review`、3 条验收。
4. `context_search(query="GMV")` 同时返回零售与增长两个口径的 indicator（`GMV（零售口径）` vs `GMV（增长口径）`），**没有合并**。
5. 用需求 `targets` 的 `table:retail.dwd_trade_order` 作 `subjects` 反查，命中零售上下文。
6. `context_get` 得 `contextRef = {provider,id,version,digest}`；同一内容两次 digest 相同。
7. 无 Provider → 空 items + `NO_PROVIDER` gap，不抛异常。
8. 一个 Provider `search` 永不返回 + 50ms 超时 → 另一家结果仍返回，gap 为 `TIMEOUT`。
9. 启动真实 HTTP server：标准端点 + Bearer token；manifest/search/get 正常，输出中无 token canary。
10. 样例插件 effect dispose → providers 立刻移除（再 source 得空）。
11. 真实 Cordis `Context` 组合（可选）通过：`ctx.plugin(host)` → `ctx.plugin(sample)` → 6 tools，dispose sample 移除 providers，dispose host 后 service 消失。

另由 `node:test` 覆盖：unknown provider 报错、provider 坏响应 -> `BAD_PROVIDER_RESPONSE` gap、非法 manifest/protocolVersion 拒绝、重复注册拒绝、每 Provider / 总量 limit 截断、HTTP 401 映射 `UNAUTHORIZED`、缺 tokenRef 得 `CONFIG`、404 -> `NOT_FOUND`、响应字节上限 `RESPONSE_TOO_LARGE`、digest 键序稳定。

## 复跑命令

```sh
cd packages/dataops-team-providers
npm test
npm run check
node scripts/verify.mjs
node scripts/cordis-composition-smoke.mjs   # 有 DSH runtime 则跑，否则 SKIP

cd ../..
node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint.html --slug team-provider-blueprint
node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint-delta.html --slug team-provider-blueprint-delta
node scripts/verify-local.mjs
node scripts/check-dataops-workitem.mjs
```

## 缺口 / 未验收

- 没有真实团队 API / 真实内网 DevOps 接入，也没有在生产环境验证权限过滤；样例证明的是契约、聚合与失败隔离。
- 没有启动 DSH GUI 会话让模型真实用工具；用真实 Cordis 组合验证了插件注册/卸载，用 fake Cordis context 验证了工具执行。
- v1 只读；无 actions、无写回、无审批桥。
- 未接 UI 卡片的 contextRef 展示；当前已能返回供调用方引用。
