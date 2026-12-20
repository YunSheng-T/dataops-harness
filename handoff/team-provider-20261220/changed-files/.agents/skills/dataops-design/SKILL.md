---
name: dataops-design
description: Stage 2 设计阶段使用；把需求落成 target/grain/PK/source/metrics/impact，并展示 DataMap 寻源和设计证据链。
---

> 涉及团队术语、指标口径或 schema 注释时，先用 `dataops_team_context_search/get`（已挂载 Team Provider 时）；多个口径并列给用户确认。见 `dataops-team-context`。

# Design owner（BA）

## 输入

- requirement 已 approved；
- `dataops_shared_read_datamap`：场景→主题→业务对象→逻辑实体→物理资产；
- `dataops_shared_read_lineage`（独立血缘）；
- `dataops_shared_read_profile` / `read_evidence`（独立质量）。

## 产出

`deliverables/design/design.yaml`，至少包含：

- target.table/grain/primaryKey/partition/lifecycle
- sources/fields/join/filter
- steps/metrics/schedule
- dataMap path/assets（assetType、owner、rowCount、fields）
- designEvidence（设计所需核验，不做完整数据挖掘）
- quality/impact/gaps/review

DataMap、血缘、质量必须分开标注；不要把血缘塞进 DataMap，也不要用 DataMap 冒充质量。

生成 design payload 后**必须调用一次** `dataops_shared_stage`：

```text
action: prepare
kind: design
stage: design
deliverable: deliverables/design/design.yaml
payload: <design payload>
```

由它写交付物、生成 ArtifactRevision、绑定 `currentIteration`、清空旧 gate，并返回阶段卡。

禁止只调用 `dataops_shared_present_deliverable` 或只在对话里展示设计卡；那只是预览，不会进入 Workitem Artifact Ledger。

## 门禁

- BA 硬签收；
- SE 可行性：`approved` 或 `deferred` 可推进，`rejected` 不可；
- dataMap 路径/独立证据；执行/数据缺口标 `execution-blocking`，不阻塞设计签收，但必须进 handoff。
- 签收只认 `【签收】gate=design ...`。

## mock 补证

设计阶段的来源缺口可先记 `execution-blocking`；卡片显示“补充 mock 证据”时，收到明确用户消息后读取 `read_evidence({ resolution:'closed' })`，重出设计卡。blocking 不能静默消失。

## 失败

需求范围变化 → 回 requirement；来源/字段缺失 → gap，不硬做 3a/3c。
