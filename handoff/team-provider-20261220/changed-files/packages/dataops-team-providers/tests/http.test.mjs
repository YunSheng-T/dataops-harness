import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTeamProviderService } from '../src/service.js'
import { startSampleHttpServer } from '../../dataops-team-provider-sample/src/http-server.js'

test('HTTP provider: manifest, context, requirement all work; token is never echoed', async () => {
  const token = 'sample-token-should-not-leak'
  const server = await startSampleHttpServer({ source: 'retail', id: 'retail-http', token })
  try {
    const service = createTeamProviderService({
      httpProviders: [{ baseUrl: server.url, tokenRef: 'SAMPLE_TEAM_TOKEN', id: 'retail-http' }],
    }, { resolveToken: async ref => ref === 'SAMPLE_TEAM_TOKEN' ? token : undefined })
    const sources = await service.listSources('context')
    assert.deepEqual(sources.providers.map(item => item.provider), ['retail-http'])
    assert.equal(sources.providers[0].source, 'http')

    const search = await service.searchContext({ query: 'GMV', kind: 'metric' })
    assert.equal(search.items.length, 1)
    assert.equal(search.items[0].provider, 'retail-http')
    assert.equal(search.items[0].id, 'metric:gmv')

    const detail = await service.getContext({ provider: 'retail-http', id: 'metric:gmv' })
    assert.equal(detail.contextRef.provider, 'retail-http')
    assert.equal(detail.contextRef.version, '3')
    assert.match(detail.item.content, /已支付订单金额/)

    const requirements = await service.listRequirements({ provider: 'retail-http' })
    assert.equal(requirements.items.length, 2)
    const requirement = await service.getRequirement({ provider: 'retail-http', id: 'RETAIL-1042' })
    assert.equal(requirement.requirement.status.phase, 'in_review')
    assert.equal(requirement.sourceRef.revision, 'rev-7')

    assert.equal(JSON.stringify([sources, search, detail, requirements, requirement]).includes(token), false)
  } finally {
    await server.close()
  }
})

test('HTTP provider: wrong token becomes UNAUTHORIZED gap, not an exception', async () => {
  const server = await startSampleHttpServer({ source: 'growth', id: 'growth-http', token: 'expected-token' })
  try {
    const service = createTeamProviderService({
      httpProviders: [{ baseUrl: server.url, tokenRef: 'GROWTH_TOKEN', id: 'growth-http' }],
      providerTimeoutMs: 1000,
    }, { resolveToken: async () => 'wrong-token' })
    const sources = await service.listSources('context')
    assert.deepEqual(sources.providers, [])
    assert.equal(sources.gaps[0].provider, 'growth-http')
    assert.equal(sources.gaps[0].code, 'UNAUTHORIZED')
    assert.equal(JSON.stringify(sources).includes('wrong-token'), false)
  } finally {
    await server.close()
  }
})

test('HTTP provider: missing tokenRef credential becomes CONFIG gap', async () => {
  const server = await startSampleHttpServer({ source: 'growth', id: 'growth-http' })
  try {
    const service = createTeamProviderService({
      httpProviders: [{ baseUrl: server.url, tokenRef: 'MISSING_TEAM_TOKEN', id: 'growth-http' }],
    }, { resolveToken: async () => undefined })
    const sources = await service.listSources('context')
    assert.equal(sources.gaps[0].code, 'CONFIG')
    assert.match(sources.gaps[0].message, /MISSING_TEAM_TOKEN/)
  } finally {
    await server.close()
  }
})

test('HTTP provider: HTTP 404 maps to NOT_FOUND', async () => {
  const server = await startSampleHttpServer({ source: 'retail', id: 'retail-http' })
  try {
    const service = createTeamProviderService({ httpProviders: [{ baseUrl: server.url }] })
    await assert.rejects(service.getContext({ provider: 'retail-http', id: 'missing' }), err => err.code === 'NOT_FOUND')
  } finally {
    await server.close()
  }
})

test('HTTP provider: response byte cap rejects an oversized context search result', async () => {
  const server = await startSampleHttpServer({ source: 'retail', id: 'retail-http' })
  try {
    const service = createTeamProviderService({
      httpProviders: [{ baseUrl: server.url }],
      maxResponseBytes: 512,
    })
    const result = await service.searchContext({ query: '表' })
    assert.deepEqual(result.items, [])
    assert.equal(result.gaps[0].code, 'RESPONSE_TOO_LARGE')
  } finally {
    await server.close()
  }
})
