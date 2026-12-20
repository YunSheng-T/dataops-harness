import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyHost, name as hostName, inject as hostInject, TEAM_PROVIDER_TOOL_NAMES } from '../src/index.js'
import { apply as applySample, name as sampleName, inject as sampleInject } from '../../dataops-team-provider-sample/src/index.js'

function makeContext() {
  const tools = []
  const provided = new Map()
  const effects = []
  const ctx = {
    tools: { register(tool) { tools.push(tool) } },
    provide(name, service) { provided.set(name, service) },
    get(name) { return name === 'credentials' ? undefined : provided.get(name) },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') effects.push(disposer)
      return disposer
    },
  }
  return { ctx, tools, provided, effects }
}

function wire() {
  const fixture = makeContext()
  applyHost(fixture.ctx, {})
  const registry = fixture.ctx.get('dataopsTeamProviders')
  const before = fixture.effects.length
  applySample(fixture.ctx)
  const sampleEffectCount = fixture.effects.length - before
  return { ...fixture, registry, sampleEffectCount }
}

test('host plugin registers exactly six fixed tools and provides the registry service', () => {
  const { ctx, tools, provided, effects } = makeContext()
  assert.equal(hostName, 'dataops-team-providers')
  assert.deepEqual(hostInject, ['tools'])
  applyHost(ctx, {})
  assert.deepEqual(tools.map(tool => tool.name), [...TEAM_PROVIDER_TOOL_NAMES])
  assert.equal(tools.length, 6)
  assert.ok(provided.has('dataopsTeamProviders'))
  assert.ok(effects.length >= 1)
})

test('sample provider plugin registers both teams through the shared service', async () => {
  const { tools, registry } = wire()
  assert.equal(sampleName, 'dataops-team-provider-sample')
  assert.deepEqual(sampleInject, ['dataopsTeamProviders'])
  assert.equal(tools.length, 6)
  const sources = await registry.listSources('context')
  assert.deepEqual(sources.providers.map(item => item.provider), ['retail', 'growth'])
})

test('tool execute + render produce two text blocks and parseable JSON envelope', async () => {
  const { tools } = wire()
  const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]))
  const value = await byName.dataops_team_context_search.execute({ query: 'GMV' }, { signal: new AbortController().signal })
  assert.equal(value.kind, 'team_context_search')
  const metricItems = value.items.filter(item => item.kind === 'metric')
  assert.equal(metricItems.length, 2)
  const blocks = byName.dataops_team_context_search.output.render({ query: 'GMV' }, value)
  assert.equal(blocks.length, 2)
  assert.equal(JSON.parse(blocks[1].text).kind, 'team_context_search')
  assert.match(blocks[0].text, /3 条/)

  const detail = await byName.dataops_team_context_get.execute({ provider: 'retail', id: 'metric:gmv' }, { signal: new AbortController().signal })
  assert.equal(detail.kind, 'team_context_get')
  assert.match(detail.contextRef.digest, /^sha256:/)
  const requirement = await byName.dataops_requirement_get.execute({ provider: 'retail', id: 'RETAIL-1042' }, { signal: new AbortController().signal })
  assert.equal(requirement.kind, 'requirement_get')
  assert.equal(requirement.sourceRef.revision, 'rev-7')
})

test('sources and requirement list tools work through the same six-tool surface', async () => {
  const { tools } = wire()
  const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]))
  const sources = await byName.dataops_team_context_sources.execute({}, { signal: new AbortController().signal })
  assert.deepEqual(sources.providers.map(item => item.provider), ['retail', 'growth'])
  const alternatives = await byName.dataops_requirement_sources.execute({}, { signal: new AbortController().signal })
  assert.equal(alternatives.providers.length, 2)
  const list = await byName.dataops_requirement_list.execute({}, { signal: new AbortController().signal })
  assert.equal(list.items.length, 3)
})

test('disposing the sample plugin effect removes its providers from the registry', async () => {
  const { registry, effects, sampleEffectCount } = wire()
  assert.equal(sampleEffectCount, 1)
  const sampleDisposer = effects[effects.length - 1]
  sampleDisposer()
  const sources = await registry.listSources('context')
  assert.deepEqual(sources.providers, [])
  assert.equal(sources.gaps[0].code, 'NO_PROVIDER')
})

test('without provider rows, tool still returns a JSON envelope with NO_PROVIDER gap', async () => {
  const { ctx, tools } = makeContext()
  applyHost(ctx, {})
  const search = tools.find(tool => tool.name === 'dataops_team_context_search')
  const value = await search.execute({ query: 'anything' }, { signal: new AbortController().signal })
  assert.equal(value.kind, 'team_context_search')
  assert.deepEqual(value.items, [])
  assert.equal(value.gaps[0].code, 'NO_PROVIDER')
})
