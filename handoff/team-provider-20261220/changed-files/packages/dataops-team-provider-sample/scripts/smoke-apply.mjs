#!/usr/bin/env node
/** Standalone wiring smoke for the sample provider plugin against a memory registry. */
import assert from 'node:assert/strict'
import { createTeamProviderService } from '../../dataops-team-providers/src/service.js'
import { apply, inject } from '../src/index.js'

const service = createTeamProviderService({})
const effects = []
const ctx = {
  get: name => name === 'dataopsTeamProviders' ? service : undefined,
  effect: fn => { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return dispose },
}
assert.deepEqual(inject, ['dataopsTeamProviders'])
apply(ctx)
const sources = await service.listSources('context')
assert.deepEqual(sources.providers.map(item => item.provider), ['retail', 'growth'])
const both = await service.searchContext({ query: 'GMV' })
assert.equal(both.items.filter(item => item.kind === 'metric').length, 2)
effects.forEach(dispose => dispose())
assert.deepEqual((await service.listSources('context')).providers, [])
console.log('sample provider smoke ok: retail + growth mounted and disposed')
