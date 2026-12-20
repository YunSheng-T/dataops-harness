import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTeamProviderService } from '../src/service.js'
import { createSampleProviders } from '../../dataops-team-provider-sample/src/data.js'

function setup(config = {}) {
  const service = createTeamProviderService(config)
  const providers = createSampleProviders()
  const disposers = providers.map(provider => service.register(provider))
  return { service, providers, disposers }
}

test('sources: both mounted providers are listed with capabilities', async () => {
  const { service } = setup()
  const result = await service.listSources('context')
  assert.deepEqual(result.providers.map(item => item.provider), ['retail', 'growth'])
  assert.equal(result.gaps.length, 0)
  assert.ok(result.providers.every(item => item.state === 'ready'))
  assert.ok(result.providers.every(item => item.capabilities.includes('context')))
})

test('search: same term GMV returns both definitions and never merges them', async () => {
  const { service } = setup()
  const result = await service.searchContext({ query: 'GMV' })
  const metrics = result.items.filter(item => item.kind === 'metric')
  assert.equal(metrics.length, 2)
  assert.deepEqual(new Set(metrics.map(item => item.provider)), new Set(['retail', 'growth']))
  assert.deepEqual(metrics.map(item => item.title).sort(), ['GMV（增长口径）', 'GMV（零售口径）'])
  assert.notEqual(metrics[0].summary, metrics[1].summary)
  assert.deepEqual(result.searched, ['retail', 'growth'])
  assert.equal(result.gaps.length, 0)
})

test('search: provider filter narrows to one source and unknown provider errors', async () => {
  const { service } = setup()
  const onlyRetail = await service.searchContext({ query: 'GMV', provider: 'retail' })
  assert.ok(onlyRetail.items.length > 0)
  assert.ok(onlyRetail.items.every(item => item.provider === 'retail'))
  await assert.rejects(service.searchContext({ query: 'GMV', provider: 'missing' }), err => err.code === 'UNKNOWN_PROVIDER')
})

test('context get returns contextRef with digest; digest changes only when content changes', async () => {
  const { service, providers } = setup()
  const first = await service.getContext({ provider: 'retail', id: 'metric:gmv' })
  const second = await service.getContext({ provider: 'retail', id: 'metric:gmv' })
  assert.equal(first.contextRef.digest, second.contextRef.digest)
  assert.equal(first.contextRef.provider, 'retail')
  assert.equal(first.contextRef.id, 'metric:gmv')
  assert.equal(first.contextRef.version, '3')
  assert.match(first.contextRef.digest, /^sha256:[0-9a-f]{64}$/)
  assert.match(first.item.content, /已支付订单金额/)

  const originalGet = providers[0].context.get
  providers[0].context.get = async input => {
    const doc = await originalGet(input)
    return { ...doc, content: doc.content + '\n新增备注' }
  }
  const changed = await service.getContext({ provider: 'retail', id: 'metric:gmv' })
  assert.notEqual(changed.contextRef.digest, first.contextRef.digest)
})

test('context get preserves provider NOT_FOUND code', async () => {
  const { service } = setup()
  await assert.rejects(service.getContext({ provider: 'retail', id: 'missing' }), err => err.code === 'NOT_FOUND')
})

test('requirements: list keeps both sources; get returns sourceRef and custom fields', async () => {
  const { service } = setup()
  const list = await service.listRequirements({})
  assert.equal(list.items.length, 3)
  assert.deepEqual(list.items.map(item => item.provider).sort(), ['growth', 'retail', 'retail'])
  const detail = await service.getRequirement({ provider: 'retail', id: 'RETAIL-1042' })
  assert.equal(detail.requirement.title, '直播活动营收日报')
  assert.deepEqual(detail.sourceRef, { provider: 'retail', id: 'RETAIL-1042', revision: 'rev-7' })
  assert.equal(detail.requirement.status.phase, 'in_review')
  assert.equal(detail.requirement.fields.活动, '双十二直播')
  assert.equal(detail.requirement.acceptanceCriteria.length, 3)
})

test('register disposer removes only its provider', async () => {
  const { service, disposers } = setup()
  disposers[0]()
  disposers[0]()
  const sources = await service.listSources('context')
  assert.deepEqual(sources.providers.map(item => item.provider), ['growth'])
  const search = await service.searchContext({ query: 'GMV' })
  assert.ok(search.items.every(item => item.provider === 'growth'))
})

test('timeout isolation: one provider times out, the other still returns results', async () => {
  const { service, providers } = setup({ providerTimeoutMs: 50 })
  providers[0].context.search = () => new Promise(() => {})
  const result = await service.searchContext({ query: 'GMV' })
  assert.ok(result.items.length > 0)
  assert.ok(result.items.every(item => item.provider === 'growth'))
  assert.ok(result.gaps.some(item => item.provider === 'retail' && item.code === 'TIMEOUT' && item.retryable === true))
  assert.deepEqual(result.searched, ['retail', 'growth'])
})

test('provider exception and malformed response become gaps without leaking other results', async () => {
  const { service, providers } = setup()
  providers[1].context.search = async () => { const error = new Error('upstream says no'); error.code = 'RATE_LIMITED'; throw error }
  const limited = await service.searchContext({ query: 'GMV' })
  assert.ok(limited.items.every(item => item.provider === 'retail'))
  assert.equal(limited.gaps.find(item => item.provider === 'growth').code, 'RATE_LIMITED')
  assert.equal(limited.gaps.find(item => item.provider === 'growth').retryable, true)

  providers[1].context.search = async () => ({ items: [{ id: 'x', kind: 'metric', title: 'no summary' }] })
  const malformed = await service.searchContext({ query: 'GMV' })
  assert.ok(malformed.items.every(item => item.provider === 'retail'))
  assert.equal(malformed.gaps.find(item => item.provider === 'growth').code, 'BAD_PROVIDER_RESPONSE')
})

test('no mounted provider: empty items + NO_PROVIDER gap, not an exception', async () => {
  const service = createTeamProviderService({})
  const sources = await service.listSources('context')
  assert.deepEqual(sources.providers, [])
  assert.equal(sources.gaps[0].code, 'NO_PROVIDER')
  const search = await service.searchContext({ query: 'GMV' })
  assert.deepEqual(search.items, [])
  assert.equal(search.gaps[0].code, 'NO_PROVIDER')
})

test('host limits: per-provider limit and total cap mark truncated', async () => {
  const { service } = setup({ maxResultsPerProvider: 1, maxResultsTotal: 1 })
  const result = await service.searchContext({ query: 'GMV' })
  assert.equal(result.items.length, 1)
  assert.equal(result.truncated, true)
  assert.equal(result.searched.length, 2)
})

test('invalid provider registration fails loud with structured errors', () => {
  const service = createTeamProviderService({})
  const [provider] = createSampleProviders()
  service.register(provider)
  assert.throws(() => service.register(provider), err => err.code === 'DUPLICATE_PROVIDER')
  assert.throws(() => service.register({ manifest: { ...provider.manifest, protocolVersion: 2 } }), err => err.code === 'UNSUPPORTED_PROTOCOL')
  assert.throws(() => service.register({ manifest: provider.manifest, context: {}, requirements: provider.requirements }), err => err.code === 'BAD_PROVIDER')
})
