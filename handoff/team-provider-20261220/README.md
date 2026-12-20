# Team Provider 交接包 · 2026-12-20

> **内网压缩包专用**：包里没有 `.git`，不要靠 commit 判断改动。权威变更清单是 `file-index.csv` + `changed-files/`。
> 源 commit：`8e8312c` · base/parent：`fa50d12` · 分支：`work/experimental-2026-11-01` · 47 files（40 added / 7 modified）。

先把本包解压成 `team-provider-20261220/`（保持这个目录名）。

## 30 秒怎么读

1. **`CHANGES.md`** — 一页说清新增/修改了什么、没改变什么、如何验证。
2. **`file-index.csv`** — 47 个源仓库文件的逐文件清单：status (`A`/`M`)、role、bytes、增删行、sha256、purpose。
3. **`changed-files/`** — 47 个变更文件的完整内容（按源仓相对路径放好）；可以整体做 overlay。
4. **`team-provider.patch`** — base → commit 的 binary-safe unified diff（想按 hunk review 时看它）。
5. **`verification/`** — 自验证报告与两个蓝图检查 report。

想看设计：`changed-files/docs/design/team-provider-protocol.md`（设计）、`.../docs/decisions/0020-team-provider-protocol.md`（ADR）、`changed-files/docs/ops/team-provider-intranet.md`（内网改接清单）。

## 怎么用（无 .git）

### A. 直接覆盖 overlay（推荐）

先确认你是对着 `fa50d12` 的基线，然后从目标仓根执行：

```sh
# 可选：检查你的基线是不是 fa50d12（7 个修改文件都应为 OK）
shasum -a 256 -c /path/to/team-provider-20261220/BASE-FILES.sha256

# 覆盖 47 个 changed-files（会覆盖 7 个修改文件，新增 40 个文件）
cp -a /path/to/team-provider-20261220/changed-files/. /path/to/dataops-harness/
```

如果目标文件在你那边已经被改过：不要直接覆盖，先用 `team-provider.patch` 检查并手工合并。

### B. 有 `git` 命令（不要求 .git 仓库）

```sh
cd /path/to/dataops-harness
git apply --check /path/to/team-provider-20261220/team-provider.patch
git apply /path/to/team-provider-20261220/team-provider.patch
```

### C. 校验包没有被改坏

```sh
cd team-provider-20261220
shasum -a 256 -c CHECKSUMS.sha256     # macOS；Linux 可用 sha256sum -c
```

`CHECKSUMS.sha256` 覆盖本包除自身外的所有文件（含 `changed-files/`、patch、verification）。`BASE-FILES.sha256` 是 7 个修改文件在 base 的样子（在目标仓根执行）。

## 包内结构

```text
 team-provider-20261220/
  README.md                 ← 本文件
  CHANGES.md                ← 变更摘要与验证命令
  file-index.csv            ← 47 个变更文件清单（status/role/sha256/purpose）
  BASE-FILES.sha256         ← 7 个修改文件的 base 哈希
  CHECKSUMS.sha256          ← 本包完整性哈希
  team-provider.patch       ← fa50d12..8e8312c 的 unified diff
  DIFFSTAT.txt / COMMIT.txt ← diff 统计与 commit 信息
  changed-files/            ← 全部 47 个变更文件（源仓相对路径）
  verification/             ← 自验证和蓝图检查报告
  apply-overlay.sh          ← 复制 overlay 的小脚本
```

## 基线 / 适用范围

- 基线：`fa50d129dae49102c64919caed3d2c75ff19410c`（`8e8312c` 的 parent）。
- 产出：`8e8312c94db291c09fc52aad90b55475d9bd41d9`，分支 `work/experimental-2026-11-01`。
- 本包只包含该 commit 的 47 个文件，不含 workitem（仓库 `.gitignore` 排除），也不含仓库里其它未提交改动。
- 所有样例数据都是合成 fixture，不含真实内网地址/凭据/生产数据；真实团队/平台还没有验收。
- v1 只读、未接 UI 卡片；未改现有 eDevOps 或默认 profile。

## 验证（已在源仓通过）

```sh
cd packages/dataops-team-providers
npm test                 # 30/30 pass
npm run check            # syntax + smoke + 真 Cordis 组合
node scripts/verify.mjs  # 11/11 checks
```

蓝图：`team-provider-blueprint` / `team-provider-blueprint-delta` 两页在 1024/1440/1600/1920 宽度无横向溢出、明暗可切、0 console error。详见 `verification/`。
