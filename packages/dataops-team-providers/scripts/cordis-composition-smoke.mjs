#!/usr/bin/env node
/**
 * Optional composition smoke against the real installed Cordis runtime.
 * It resolves @deepseek-ai/cordis from CORDIS_MODULE or the local DSH profile;
 * skips cleanly when no runtime is installed.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const candidates = []
if (process.env.CORDIS_MODULE) candidates.push(process.env.CORDIS_MODULE)
const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
candidates.push(
  join(dshHome, 'profiles', 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js'),
  join(dshHome, 'profiles', 'dataops', 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js'),
)
const cordisPath = candidates.find(path => existsSync(path))
if (!cordisPath) {
  console.log('cordis composition smoke: SKIP (no installed Cordis module found; set CORDIS_MODULE to enable)')
  process.exit(0)
}

const { Context } = await import(pathToFileURL(cordisPath).href)
const host = await import('../src/index.js')
const sample = await import('../../dataops-team-provider-sample/src/index.js')
const ctx = new Context()
const tools = []
ctx.provide('tools', { register(tool) { tools.push(tool); return () => {} } })

const hostFiber = ctx.plugin(host, {})
await hostFiber
const sampleFiber = ctx.plugin(sample)
await sampleFiber
assert.equal(tools.length, 6)
const service = ctx.get('dataopsTeamProviders')
assert.ok(service)
const sources = await service.listSources('context')
assert.deepEqual(sources.providers.map(provider => provider.provider), ['retail', 'growth'])
const search = await service.searchContext({ query: 'GMV' })
assert.equal(search.items.filter(item => item.kind === 'metric').length, 2)

await sampleFiber.dispose()
assert.deepEqual((await service.listSources('context')).providers, [])
await hostFiber.dispose()
assert.equal(ctx.get('dataopsTeamProviders'), undefined)
console.log('cordis composition smoke ok: real Context · 6 tools · 2 providers · sample dispose removes providers')
