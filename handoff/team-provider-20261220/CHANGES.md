# Team Provider 变更摘要

> 源 commit：`8e8312c`；parent/base：`fa50d12`；分支：`work/experimental-2026-11-01` · 生成：2026-12-20
> 这份摘要是给没有 `.git` 的内网压缩包用的：以 `file-index.csv` + `changed-files/` 为准，不依赖 commit 判断改了什么。

## 一句话

把「统一团队知识库 / 逐家接 DevOps」改成 **Team Provider v1 联邦协议**：团队自己提供 Provider 插件或标准 HTTP API，DataOps Host 只给 6 个固定工具。新增 Host 包、两家样例、设计/验收和可复跑自验证；**不改**现有 dataops-tools / 默认 profile / eDevOps。

## 文件统计

- **47 个文件**：40 个新增（A），7 个修改（M）；约 +3981 / -1 行（不含二进制截图）。
- 按角色：design 3 · host 10 · host-test 5 · sample 8 · skill 5 · index 2 · verification 2 · blueprint 12。
- 逐文件作用、字节数、增删行、sha256：`file-index.csv`。
- 修改前的 7 个文件 sha256：`BASE-FILES.sha256`。

## 新增了什么

### 1. Host 插件 `@dataops/dsh-dataops-team-providers`

- `src/protocol.js`：Team Provider v1 的 manifest / context card / context document / requirement 校验、稳定 digest。
- `src/service.js`：`dataopsTeamProviders` 注册表、并行聚合、provider 独立超时、总量/字节/条数限额、失败进 gaps、不合并同名口径。
- `src/http.js`：标准 HTTP Provider adapter：`/v1/manifest`、context search/get、requirement list/get；Bearer token 只从 tokenRef 解析。
- `src/tools.js`：6 个固定工具；`src/index.js`：Cordis Host 插件入口，`ctx.provide('dataopsTeamProviders', service)`。
- `scripts/verify.mjs`：11 项端到端自验证；`scripts/smoke-apply.mjs`：Cordis-shape wiring smoke；`scripts/cordis-composition-smoke.mjs`：真实 Cordis Context 组合 smoke。
- `tests/*.test.mjs`：30 项自动测试（协议校验、聚合、HTTP、token、限额、超时隔离、卸载等）。

### 2. 样例 `@dataops/dsh-dataops-team-provider-sample`

- 两家团队（retail / growth）的 manifest、术语/指标/schema 上下文与需求单样例。
- 故意让两家都提供 `GMV` 但口径不同：搜索结果并列返回，不静默合并。
- 可运行 HTTP Provider server（`src/http-server.js`）与 CLI（`examples/serve-http-provider.mjs`）。
- `examples/cordis.patch.sample.yml` 是显式 opt-in 挂载样例，不改默认 dataops profile。

### 3. 设计与交付文档

- `docs/design/team-provider-protocol.md`：协议主设计、工具面、错误/限额、内网迁移/验收。
- `docs/decisions/0020-team-provider-protocol.md`：ADR 0020。
- `docs/ops/team-provider-intranet.md`：内网改接清单（含 eDevOps 作为第一个 Requirement Provider 的迁移）。
- `prototype/team-provider-blueprint.html` / `...-delta.html`：全量/增量蓝图；`prototype/shots/team-provider-*` 为 4 宽度检查截图与 report。
- `docs/verification/team-provider-selftest.md|json`：自验证记录。

### 4. 技能与索引接线

- 新增 `.agents/skills/dataops-team-context/SKILL.md`：何时查上下文/需求源、如何引用 contextRef/sourceRef、冲突不合并。
- `dataops-workflow`、`dataops-us-intake`、`dataops-requirement`、`dataops-design` 各加 1–4 行指向 Team Provider 工具。
- `README.md` 加 2 行包目录表 + Team Provider 链接段；`docs/design/README.md` 加链接组。
- `scripts/verify-local.mjs` 增加 `team provider verify`、`team provider smoke` 两条门禁。

## 7 个修改文件（相对于 base）

| 文件 | 改动 |
|---|---|
| `.agents/skills/dataops-design/SKILL.md` | 设计阶段加一句“先查团队上下文，多口径并列确认” |
| `.agents/skills/dataops-requirement/SKILL.md` | 输入列表支持 `dataops_requirement_get` |
| `.agents/skills/dataops-us-intake/SKILL.md` | 已挂载 Provider 时先看 `dataops_requirement_sources`，用 provider+id 作为 source |
| `.agents/skills/dataops-workflow/SKILL.md` | 新增“团队 Provider”入口段 |
| `README.md` | 新增两个包目录表行及 Team Provider 链接段（**只含本次 hunk**） |
| `docs/design/README.md` | 新增 Team Provider 链接组（**只含本次组**） |
| `scripts/verify-local.mjs` | 插入 team provider verify/smoke 两个门禁条目 |

注意：源工作区还有其他早先未提交的改动（例：README 的 semantic-query 段、docs/design/README 的 P5/semantic-query 段）。它们**不在**本 commit/本 handoff 中；`changed-files/` 里是 commit 8e8312c 的版本，不是工作区版本。

## 明确没有改变

- 没改 `packages/dataops-tools/src` 的既有 US / stage / 工具实现；新功能是独立 Host 包。
- 没改 `profiles/dataops/cordis.patch.yml`、默认 preset 或默认 profile；样例是 opt-in。
- 没动 `dataops-dev` 等其它未提交工作区文件。
- v1 只读：无 actions / 无写 DevOps / 无状态回写 / 无 UI 卡片。
- 不建统一知识库/统一语义层；不复制 catalog schema。

## 如何验证（解压后）

```sh
# 1. 包完整性
cd team-provider-20261220
 shasum -a 256 -c CHECKSUMS.sha256

# 2. 把 changed-files 覆盖到基线仓库后（或在已有 commit 的仓库）
cd packages/dataops-team-providers
npm test
npm run check
node scripts/verify.mjs
node scripts/verify-local.mjs          # 在仓库根目录
 node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint.html --slug team-provider-blueprint
 node scripts/check-blueprint.mjs --file prototype/team-provider-blueprint-delta.html --slug team-provider-blueprint-delta
```

已验证结果：`30/30` tests、`11/11` verify checks、`18/18` verify-local gates、真实 Cordis 组合 smoke PASS、DSH dump-config 临时 profile 能读到插件行、两份蓝图 4 宽度无溢出 + 0 console error。

## 内网看哪里

1. `changed-files/docs/design/team-provider-protocol.md` — 协议与设计边界；
2. `changed-files/docs/ops/team-provider-intranet.md` — 改接步骤、eDevOps 迁移、配置/凭据/验收；
3. `changed-files/packages/dataops-team-providers/README.md` 与 `...sample/README.md` — 运行样例；
4. `verification/team-provider-selftest.md` — 证据与限制。
