#!/usr/bin/env node
/**
 * End-to-end self verification for the Team Provider protocol + sample plugin.
 * Runs without DSH runtime: the same tools and registry are called through a
 * minimal Cordis-shaped context, plus a real local HTTP provider server.
 */
import assert from 'node:assert/strict'
import { apply as applyHost, TEAM_PROVIDER_TOOL_NAMES } from '../src/index.js'
import { apply as applySample } from '../../dataops-team-provider-sample/src/index.js'
import { createSampleProviders } from '../../dataops-team-provider-sample/src/data.js'
import { startSampleHttpServer } from '../../dataops-team-provider-sample/src/http-server.js'
import { createTeamProviderService } from '../src/service.js'

const checks = []
function passed(name, detail) { checks.push({ name, detail }) }

function makeCtx() {
  const tools = []
  const provided = new Map()
  const effects = []
  const ctx = {
    tools: { register: tool => tools.push(tool) },
    provide: (name, service) => provided.set(name, service),
    get: name => name === 'credentials' ? undefined : provided.get(name),
    effect: fn => { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return dispose },
  }
  return { ctx, tools, provided, effects }
}

const fixture = makeCtx()
applyHost(fixture.ctx, {})
applySample(fixture.ctx)
const service = fixture.ctx.get('dataopsTeamProviders')
const byName = Object.fromEntries(fixture.tools.map(tool => [tool.name, tool]))
const signal = new AbortController().signal

assert.deepEqual(fixture.tools.map(tool => tool.name), [...TEAM_PROVIDER_TOOL_NAMES])
passed('fixed tool surface', fixture.tools.length + ' tools; ' + fixture.tools.map(tool => tool.name).join(', '))

const sources = await byName.dataops_team_context_sources.execute({}, { signal })
assert.deepEqual(sources.providers.map(item => item.provider), ['retail', 'growth'])
passed('two providers mounted', sources.providers.map(item => item.provider).join(' + '))

const requirementSearch = await byName.dataops_requirement_list.execute({ query: '直播活动营收' }, { signal })
assert.ok(requirementSearch.items.some(item => item.id === 'RETAIL-1042' && item.provider === 'retail'))
const requirement = await byName.dataops_requirement_get.execute({ provider: 'retail', id: 'RETAIL-1042' }, { signal })
assert.equal(requirement.sourceRef.revision, 'rev-7')
assert.equal(requirement.requirement.status.phase, 'in_review')
assert.ok(requirement.requirement.acceptanceCriteria.length === 3)
passed('requirement source → list → get', 'RETAIL-1042 rev-7, phase in_review')

const ambiguity = await byName.dataops_team_context_search.execute({ query: 'GMV' }, { signal })
const metricItems = ambiguity.items.filter(item => item.kind === 'metric')
assert.equal(metricItems.length, 2)
assert.deepEqual(new Set(metricItems.map(item => item.provider)), new Set(['retail', 'growth']))
assert.notEqual(metricItems[0].summary, metricItems[1].summary)
passed('same-name GMV ambiguity preserved', metricItems.map(item => item.provider + ': ' + item.title).join(' | '))

const bySubject = await byName.dataops_team_context_search.execute({ query: 'GMV', subjects: ['table:retail.dwd_trade_order'] }, { signal })
assert.ok(bySubject.items.every(item => item.provider === 'retail'))
assert.ok(bySubject.items.some(item => item.id === 'metric:gmv'))
passed('requirement target drives context lookup', bySubject.items.map(item => item.id).join(', '))

const detail = await byName.dataops_team_context_get.execute({ provider: 'retail', id: 'metric:gmv' }, { signal })
assert.match(detail.contextRef.digest, /^sha256:[0-9a-f]{64}$/)
assert.equal(detail.contextRef.version, '3')
assert.match(detail.item.content, /已支付订单金额/)
assert.equal(JSON.stringify(detail).includes('sample-token-should-not-leak'), false)
passed('context detail + contextRef digest', detail.contextRef.digest.slice(0, 22) + '…')

const expected = await byName.dataops_team_context_get.execute({ provider: 'retail', id: 'metric:gmv' }, { signal })
assert.equal(detail.contextRef.digest, expected.contextRef.digest)
passed('digest stable across two calls')

const noProviders = makeCtx()
applyHost(noProviders.ctx, {})
const empty = await noProviders.tools.find(tool => tool.name === 'dataops_team_context_search').execute({ query: 'GMV' }, { signal })
assert.deepEqual(empty.items, [])
assert.equal(empty.gaps[0].code, 'NO_PROVIDER')
passed('no provider → NO_PROVIDER gap')

const timeoutService = createTeamProviderService({ providerTimeoutMs: 50 })
const [slowRetail, fastGrowth] = createSampleProviders()
slowRetail.context.search = () => new Promise(() => {})
timeoutService.register(slowRetail)
timeoutService.register(fastGrowth)
const timeoutResult = await timeoutService.searchContext({ query: 'GMV' })
assert.ok(timeoutResult.items.every(item => item.provider === 'growth'))
assert.equal(timeoutResult.gaps.find(item => item.provider === 'retail')?.code, 'TIMEOUT')
passed('timeout isolation', 'growth results kept; retail gap TIMEOUT')

const token = 'sample-token-should-not-leak'
const server = await startSampleHttpServer({ source: 'retail', id: 'retail-http', token })
try {
  const httpService = createTeamProviderService({
    httpProviders: [{ baseUrl: server.url, tokenRef: 'SAMPLE_TEAM_TOKEN', id: 'retail-http' }],
  }, { resolveToken: async ref => ref === 'SAMPLE_TEAM_TOKEN' ? token : undefined })
  const httpSources = await httpService.listSources('context')
  assert.deepEqual(httpSources.providers.map(item => item.provider), ['retail-http'])
  const httpSearch = await httpService.searchContext({ query: 'GMV', kind: 'metric' })
  assert.equal(httpSearch.items.length, 1)
  const httpDetail = await httpService.getContext({ provider: 'retail-http', id: 'metric:gmv' })
  assert.match(httpDetail.contextRef.digest, /^sha256:/)
  assert.equal(JSON.stringify([httpSources, httpSearch, httpDetail]).includes(token), false)
  passed('HTTP provider + bearer token', 'manifest / context search / get; token not echoed')
} finally {
  await server.close()
}

for (const dispose of fixture.effects.reverse()) dispose()
assert.deepEqual((await service.listSources('context')).providers, [])
passed('plugin disposal', 'providers removed with context effect')

const summary = {
  passed: true,
  checks: checks.length,
  names: checks.map(item => item.name),
  details: checks,
  generatedAt: new Date().toISOString(),
}
process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
