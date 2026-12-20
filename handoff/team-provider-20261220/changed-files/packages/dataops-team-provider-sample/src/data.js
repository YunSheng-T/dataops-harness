/**
 * Sample data for two independent teams. This is fixture data, not production
 * knowledge. The two teams intentionally use different GMV definitions to
 * demonstrate that the host reports both instead of merging them.
 */
const lines = (...parts) => parts.join('\n')

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function cardOf(item) {
  const { content, ...card } = item
  return card
}

function sampleSearch(items, input) {
  const text = String(input && input.query || '').trim().toLowerCase()
  const tokens = text.split(/\s+/u).filter(Boolean)
  const kind = input && input.kind
  const subjects = input && Array.isArray(input.subjects) ? input.subjects : []
  const limit = Number.isInteger(input && input.limit) ? Math.max(1, input.limit) : 5
  const matches = items.filter(item => {
    if (kind && item.kind !== kind) return false
    if (subjects.length && !subjects.some(subject => (item.subjects || []).includes(subject))) return false
    if (!tokens.length) return true
    const haystack = [item.id, item.kind, item.title, item.summary, ...(item.aliases || []), ...(item.subjects || []), typeof item.content === 'string' ? item.content : JSON.stringify(item.content)].join(' ').toLowerCase()
    return tokens.every(token => haystack.includes(token))
  })
  return { items: matches.slice(0, limit).map(cardOf), truncated: matches.length > limit }
}

function sampleGet(items, input) {
  const item = items.find(entry => entry.id === input.id)
  if (!item) {
    const error = new Error('context item not found: ' + input.id)
    error.code = 'NOT_FOUND'
    throw error
  }
  if (input.version && item.version !== input.version) {
    const error = new Error('context version not found: ' + input.version)
    error.code = 'VERSION_MISMATCH'
    throw error
  }
  return clone(item)
}

function summaryOf(requirement) {
  const summary = {}
  for (const field of ['id', 'title', 'status', 'owner', 'requester', 'priority', 'dueAt', 'updatedAt', 'url', 'revision']) {
    if (requirement[field] !== undefined) summary[field] = clone(requirement[field])
  }
  return summary
}

function sampleRequirementList(items, input) {
  const text = String(input && input.query || '').trim().toLowerCase()
  const tokens = text.split(/\s+/u).filter(Boolean)
  const assignee = input && input.assignee
  const limit = Number.isInteger(input && input.limit) ? Math.max(1, input.limit) : 10
  const matches = items.filter(item => {
    if (assignee && assignee !== 'me' && item.owner !== assignee && item.requester !== assignee) return false
    if (!tokens.length) return true
    const haystack = [item.id, item.title, item.goal || '', ...(item.acceptanceCriteria || [])].join(' ').toLowerCase()
    return tokens.every(token => haystack.includes(token))
  })
  return { items: matches.slice(0, limit).map(summaryOf), truncated: matches.length > limit }
}

function sampleRequirementGet(items, input) {
  const item = items.find(entry => entry.id === input.id)
  if (!item) {
    const error = new Error('requirement not found: ' + input.id)
    error.code = 'NOT_FOUND'
    throw error
  }
  return clone(item)
}

const retailContext = [
  {
    id: 'metric:gmv',
    kind: 'metric',
    title: 'GMV（零售口径）',
    summary: '已支付订单金额，扣除退款；按支付时间归属',
    aliases: ['GMV', '成交额'],
    version: '3',
    owner: 'retail-data',
    updatedAt: '2026-12-01',
    subjects: ['table:retail.dwd_trade_order'],
    sourceUrl: 'https://wiki.example/retail/metrics/gmv',
    content: lines(
      '# GMV（零售口径）',
      '',
      '定义：已支付订单金额，扣除退款。',
      '公式：sum(pay_amount) - sum(refund_amount)',
      '粒度：支付订单行',
      '时间语义：按支付时间 paid_at 归属',
      '维度：dt、channel、category',
      '来源表：table:retail.dwd_trade_order',
      '注意：礼金券计入 GMV；运费不计入。',
    ),
  },
  {
    id: 'term:live_session',
    kind: 'term',
    title: '直播场次',
    summary: '一场直播从开播到下播的完整时段，对应一个 live_session_id',
    aliases: ['场次'],
    version: '1',
    owner: 'retail-data',
    updatedAt: '2026-11-18',
    subjects: ['table:retail.dim_live_session'],
    content: lines(
      '# 直播场次',
      '定义：一场直播从开播到下播的完整时段。',
      '主键：live_session_id。跨天直播仍算同一场次，按开始时间归属自然日。',
    ),
  },
  {
    id: 'schema:retail.dwd_trade_order',
    kind: 'schema',
    title: '交易订单明细表',
    summary: '一行是一个已支付订单行；主键 order_id + order_line_id',
    version: 'schema-v7',
    owner: 'retail-data',
    updatedAt: '2026-12-10',
    subjects: ['table:retail.dwd_trade_order'],
    content: lines(
      '# table:retail.dwd_trade_order',
      '',
      '一行是一个已支付订单行。主键：order_id + order_line_id。',
      '分区：dt。',
      '',
      '| 字段 | 类型 | 说明 |',
      '| order_id | string | 订单 id |',
      '| order_line_id | int | 订单行号 |',
      '| pay_amount | decimal | 实付金额（元） |',
      '| refund_amount | decimal | 已退款金额（元） |',
      '| paid_at | timestamp | 支付时间 |',
      '| channel | string | 渠道 |',
      '| category | string | 品类 |',
      '| dt | string | 分区日期 |',
      '',
      '注意：pay_amount 含 coupon_amount，不含 freight。',
    ),
  },
  {
    id: 'rule:amount-unit',
    kind: 'rule',
    title: '金额单位规范',
    summary: '金额统一以元为单位，保留两位小数；不得在口径中混用分',
    version: '2',
    owner: 'retail-data',
    updatedAt: '2026-10-09',
    content: lines(
      '# 金额单位规范',
      '金额字段统一使用元，展示保留两位小数。',
      '上游若以分存储，需在 DWD 层除以 100，并在注释中写明。',
    ),
  },
]

const retailRequirements = [
  {
    id: 'RETAIL-1042',
    title: '直播活动营收日报',
    goal: '为双十二直播活动新建营收日报，支持按渠道与品类查看 GMV 与退款。',
    acceptanceCriteria: [
      '按 dt、channel、category 汇总 GMV',
      '退款需从 GMV 中扣除',
      '每日 07:00 前产出，回刷近 30 天',
    ],
    requester: '直播运营-王敏',
    owner: 'retail-data',
    priority: 'P1',
    dueAt: '2026-12-26',
    targets: ['table:retail.dwd_trade_order'],
    links: [{ title: '原始提报', url: 'https://devops.example/retail/RETAIL-1042' }],
    status: { raw: '待设计评审', phase: 'in_review' },
    revision: 'rev-7',
    updatedAt: '2026-12-18',
    url: 'https://devops.example/retail/RETAIL-1042',
    fields: { 数据域: '零售', 活动: '双十二直播', 预算审批单: 'FIN-2026-889' },
  },
  {
    id: 'RETAIL-1043',
    title: '退款原因维度补齐',
    goal: '为退款分析补齐退款原因维度，支持按退款原因看金额与单量。',
    acceptanceCriteria: ['退款原因缺失率低于 1%', '保留近 13 个月数据'],
    requester: '财务分析-陈越',
    owner: 'retail-data',
    priority: 'P2',
    targets: ['table:retail.dwd_trade_order'],
    status: { raw: '处理中', phase: 'in_progress' },
    revision: 'rev-2',
    updatedAt: '2026-12-16',
    url: 'https://devops.example/retail/RETAIL-1043',
    fields: { 数据域: '零售' },
  },
]

const growthContext = [
  {
    id: 'metric:gmv',
    kind: 'metric',
    title: 'GMV（增长口径）',
    summary: '注册后首单成交金额（含运费），按下单时间归属',
    aliases: ['GMV', '首单 GMV'],
    version: '1',
    owner: 'growth-data',
    updatedAt: '2026-11-20',
    subjects: ['table:growth.dws_member_gmv_daily'],
    content: lines(
      '# GMV（增长口径）',
      '',
      '定义：新注册用户首单的订单金额，含运费。',
      '公式：sum(first_order_amount_including_freight)',
      '粒度：会员 × 首单',
      '时间语义：按下单时间 created_at 归属',
      '来源表：table:growth.dws_member_gmv_daily',
      '注意：与零售团队的 GMV 不是同一口径，不能混用。',
    ),
  },
  {
    id: 'term:active_member',
    kind: 'term',
    title: '活跃会员',
    summary: '近 30 天有至少一次下单或登录的自然人会员',
    aliases: ['活跃用户'],
    version: '5',
    owner: 'growth-data',
    updatedAt: '2026-12-05',
    content: lines(
      '# 活跃会员',
      '定义：近 30 天有至少一次下单或登录的自然人会员；排除内部测试账号。',
      '计算：统计日往前 30 个自然日，event_type in (order, login)。',
    ),
  },
  {
    id: 'schema:growth.dws_member_gmv_daily',
    kind: 'schema',
    title: '会员 GMV 日表',
    summary: '一行是 会员 × 自然日；含首单金额与运费标记',
    version: 'schema-v4',
    owner: 'growth-data',
    updatedAt: '2026-11-30',
    subjects: ['table:growth.dws_member_gmv_daily'],
    content: lines(
      '# table:growth.dws_member_gmv_daily',
      '一行是 会员 × 自然日。主键：member_id + dt。',
      '字段：member_id、dt、first_order_amount_including_freight、is_first_order。',
    ),
  },
]

const growthRequirements = [
  {
    id: 'GROWTH-207',
    title: '会员复购分层分析',
    goal: '按活跃会员与复购次数分层，输出分层规模与首单 GMV 观察。',
    acceptanceCriteria: ['按会员维度输出复购分层', '明确活跃会员口径', '保留 90 天观察窗口'],
    requester: '增长策略-林然',
    owner: 'growth-data',
    priority: 'P1',
    dueAt: '2027-01-09',
    targets: ['table:growth.dws_member_gmv_daily'],
    status: { raw: '新建', phase: 'new' },
    revision: 'rev-2',
    updatedAt: '2026-12-17',
    url: 'https://devops.example/growth/GROWTH-207',
    fields: { 数据域: '增长', 需求类型: '专题分析' },
  },
]

function createRetailProvider() {
  const contextItems = clone(retailContext)
  const requirements = clone(retailRequirements)
  return {
    manifest: {
      protocolVersion: 1,
      id: 'retail',
      displayName: '零售数据团队',
      owner: 'retail-data',
      description: '零售电商域术语、指标口径、字段说明与需求源（样例）',
      scope: ['domain:retail'],
      capabilities: ['context', 'requirement'],
      contextKinds: ['term', 'metric', 'schema', 'rule', 'doc'],
    },
    context: {
      search: async input => sampleSearch(contextItems, input),
      get: async input => sampleGet(contextItems, input),
    },
    requirements: {
      list: async input => sampleRequirementList(requirements, input),
      get: async input => sampleRequirementGet(requirements, input),
    },
  }
}

function createGrowthProvider() {
  const contextItems = clone(growthContext)
  const requirements = clone(growthRequirements)
  return {
    manifest: {
      protocolVersion: 1,
      id: 'growth',
      displayName: '增长数据团队',
      owner: 'growth-data',
      description: '增长域会员与首单指标、字段说明与需求源（样例）',
      scope: ['domain:growth'],
      capabilities: ['context', 'requirement'],
      contextKinds: ['term', 'metric', 'schema', 'doc'],
    },
    context: {
      search: async input => sampleSearch(contextItems, input),
      get: async input => sampleGet(contextItems, input),
    },
    requirements: {
      list: async input => sampleRequirementList(requirements, input),
      get: async input => sampleRequirementGet(requirements, input),
    },
  }
}

export function createSampleProviders() {
  return [createRetailProvider(), createGrowthProvider()]
}

export { createRetailProvider, createGrowthProvider, retailContext, growthContext, retailRequirements, growthRequirements }
