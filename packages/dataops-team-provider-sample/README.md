# @dataops/dsh-dataops-team-provider-sample

> 两家样例团队的 Team Provider 插件 + 标准 HTTP server。全部是测试夹具，不是生产数据。

## 里面有什么

- `src/data.js`：retail（零售）与 growth（增长）两家的 manifest、context 条目、requirement 记录。
- `src/index.js`：DSH Host 插件样例；`inject: ['dataopsTeamProviders']`，注册两家 Provider。
- `src/http-server.js`：标准 HTTP Provider 样例（manifest + context/requirement 端点，支持 Bearer token）。
- `examples/serve-http-provider.mjs`：本地启动 HTTP Provider 的 CLI。
- `examples/cordis.patch.sample.yml`：opt-in 挂载样例，不改默认 dataops profile。

## 样例里有什么

- **同名、不同口径的 GMV**：retail `metric:gmv` 是「已支付订单金额，扣除退款，按支付时间」；growth `metric:gmv` 是「注册后首单成交金额（含运费），按下单时间」。搜 GMV 同时返回两个，不合并。
- retail 的 schema 注释、金额单位规范、直播场次术语；growth 的活跃会员、会员 GMV 日表。
- 需求：`RETAIL-1042` 直播活动营收日报（`in_review`，rev-7，三个验收条件、自定义字段）、`RETAIL-1043`、`GROWTH-207`。
- 每条需求有 `targets`，可用来反查团队上下文（例如 `subjects: ['table:retail.dwd_trade_order']`）。

## 怎么挂

### 直接插件（在已有 dataops profile 或临时 profile 上）

1. 把 `@dataops/dsh-dataops-team-providers` 与 `@dataops/dsh-dataops-team-provider-sample` 装到同一 profile 的可解析依赖中；
2. 把 `examples/cordis.patch.sample.yml` 的 insert 行加到 profile patch；
3. 重载后对话里会出现 6 个通用工具；问「GMV 怎么算」会得到两家口径。

### 只走 HTTP

```sh
node examples/serve-http-provider.mjs --source retail --port 4310 --token demo-token
```

然后在 `dataops-team-providers` config 中加：

```yaml
httpProviders:
  - baseUrl: http://127.0.0.1:4310
    tokenRef: RETAIL_CONTEXT_TOKEN
```

`RETAIL_CONTEXT_TOKEN=demo-token` 通过 credentials/env 解析；不要写进 config/日志。

## 自验证

```sh
cd packages/dataops-team-provider-sample
node scripts/smoke-apply.mjs
```

或从 host 包运行 `node scripts/verify.mjs`，其中包含 HTTP Provider + token 的端到端检查。

## 换成自己的实现

- 复制 `src/index.js` 的 plugin 外形与 `src/data.js` 的数据结构约定；把 `sampleSearch` / `sampleGet` 换成你们自己的知识库和 DevOps API 调用。
- 保留 `protocolVersion: 1`、manifest 必填字段、`capabilities` 声明；不要改 Host。
- 若用 HTTP：保留 5 个端点的 JSON 形状；在 manifest 中声明 capabilities。
- 不要提交真实 token / 内网 URL / 真实个人信息；样例数据只放 fixture。
