#!/usr/bin/env node
/**
 * Wiring smoke for the Team Provider host plugin: fake Cordis context records
 * the six registered tools and the service-provided registry. It then mounts
 * the sample provider plugin and exercises the shared surface.
 */
import assert from 'node:assert/strict'
import { apply as applyHost, TEAM_PROVIDER_TOOL_NAMES } from '../src/index.js'
import { apply as applySample } from '../../dataops-team-provider-sample/src/index.js'

const tools = []
const provided = new Map()
const effects = []
const ctx = {
  tools: { register: tool => tools.push(tool) },
  provide: (name, service) => provided.set(name, service),
  get: name => name === 'credentials' ? undefined : provided.get(name),
  effect: fn => { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return dispose },
}

applyHost(ctx, {})
assert.equal(tools.length, 6)
assert.deepEqual(tools.map(tool => tool.name), [...TEAM_PROVIDER_TOOL_NAMES])
assert.ok(provided.has('dataopsTeamProviders'))
applySample(ctx)

const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]))
const signal = new AbortController().signal
const sources = await byName.dataops_team_context_sources.execute({}, { signal })
assert.deepEqual(sources.providers.map(item => item.provider), ['retail', 'growth'])
const search = await byName.dataops_team_context_search.execute({ query: 'GMV' }, { signal })
assert.equal(search.items.filter(item => item.kind === 'metric').length, 2)
assert.equal(new Set(search.items.filter(item => item.kind === 'metric').map(item => item.provider)).size, 2)

const detail = await byName.dataops_team_context_get.execute({ provider: 'retail', id: 'metric:gmv' }, { signal })
assert.match(detail.contextRef.digest, /^sha256:/)
assert.equal(detail.item.title, 'GMV（零售口径）')

const requirement = await byName.dataops_requirement_get.execute({ provider: 'retail', id: 'RETAIL-1042' }, { signal })
assert.equal(requirement.sourceRef.revision, 'rev-7')
assert.ok(Array.isArray(requirement.requirement.acceptanceCriteria))

const rendered = byName.dataops_team_context_search.output.render({ query: 'GMV' }, search)
assert.equal(rendered.length, 2)
assert.equal(JSON.parse(rendered[1].text).kind, 'team_context_search')

for (const dispose of effects.reverse()) dispose()
console.log('smoke-apply ok: 6 tools · 2 providers · GMV ambiguity preserved · contextRef/sourceRef present')
