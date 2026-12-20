import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PROTOCOL_VERSION,
  TeamProviderError,
  normalizeContextDocument,
  normalizeContextSearchResult,
  normalizeManifest,
  normalizeProvider,
  normalizeRequirementDetail,
  stableStringify,
  digestValue,
} from '../src/protocol.js'
import { createSampleProviders } from '../../dataops-team-provider-sample/src/data.js'

test('manifest: accepts a valid v1 manifest and normalizes optional fields', () => {
  const provider = createSampleProviders()[0]
  const manifest = normalizeManifest(provider.manifest)
  assert.equal(manifest.protocolVersion, PROTOCOL_VERSION)
  assert.equal(manifest.id, 'retail')
  assert.deepEqual(manifest.capabilities, ['context', 'requirement'])
  assert.equal(manifest.scope[0], 'domain:retail')
})

test('manifest: rejects unsupported protocol, invalid id and empty capabilities', () => {
  const base = { protocolVersion: 1, id: 'team', displayName: 'Team', owner: 'owner', capabilities: ['context'] }
  assert.throws(() => normalizeManifest({ ...base, protocolVersion: 2 }), err => err.code === 'UNSUPPORTED_PROTOCOL')
  assert.throws(() => normalizeManifest({ ...base, id: 'Bad ID' }), err => err.code === 'BAD_MANIFEST')
  assert.throws(() => normalizeManifest({ ...base, capabilities: [] }), err => err.code === 'BAD_MANIFEST')
  assert.throws(() => normalizeManifest({ ...base, capabilities: ['foo'] }), err => err.code === 'BAD_MANIFEST')
})

test('provider: declares capability but omits a required method -> rejected', () => {
  const provider = createSampleProviders()[0]
  delete provider.context.get
  assert.throws(() => normalizeProvider(provider), err => err instanceof TeamProviderError && err.code === 'BAD_PROVIDER')
})

test('context search result: missing required card field is a bad provider response', () => {
  assert.throws(() => normalizeContextSearchResult({ items: [{ id: 'x', kind: 'metric', title: 'X' }] }),
    err => err.code === 'BAD_PROVIDER_RESPONSE')
  const result = normalizeContextSearchResult({ items: [{ id: 'x', kind: 'metric', title: 'X', summary: 's', aliases: ['X'] }], truncated: true })
  assert.equal(result.truncated, true)
  assert.deepEqual(result.items[0].aliases, ['X'])
})

test('context document: content required; object content gets JSON content type; summary optional', () => {
  const doc = normalizeContextDocument({ id: 'schema:1', kind: 'schema', title: 'Schema', content: { columns: ['a'] } })
  assert.equal(doc.contentType, 'application/json')
  assert.equal(doc.summary, '')
  assert.throws(() => normalizeContextDocument({ id: 'x', kind: 'doc', title: 'X' }), err => err.code === 'BAD_PROVIDER_RESPONSE')
})

test('requirement detail: keeps custom fields and validates phase', () => {
  const detail = normalizeRequirementDetail({
    id: 'R-1', title: '需求', goal: 'goal', acceptanceCriteria: ['a'], status: { raw: '处理中', phase: 'in_progress' },
    fields: { 自定义: true }, revision: 'rev-1',
  })
  assert.equal(detail.status.phase, 'in_progress')
  assert.equal(detail.fields.自定义, true)
  assert.equal(detail.acceptanceCriteria[0], 'a')
  assert.throws(() => normalizeRequirementDetail({ id: 'R', title: 'T', status: { raw: 'x', phase: 'bad' } }),
    err => err.code === 'BAD_PROVIDER_RESPONSE')
})

test('digest is stable under object key order and changes with content', () => {
  const a = { b: 1, a: { z: true, y: [1, 2] } }
  const b = { a: { y: [1, 2], z: true }, b: 1 }
  assert.equal(stableStringify(a), stableStringify(b))
  assert.equal(digestValue(a), digestValue(b))
  assert.notEqual(digestValue(a), digestValue({ ...a, b: 2 }))
  assert.match(digestValue(a), /^sha256:[0-9a-f]{64}$/)
})
