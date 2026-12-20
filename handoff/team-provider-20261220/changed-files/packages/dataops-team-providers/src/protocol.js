/**
 * Team Provider v1 wire contract: manifest, context items, requirement records.
 *
 * The protocol standardizes the request/result envelope, not team knowledge
 * schemas. Validators reject malformed provider output with a stable code; the
 * service turns that code into a per-provider gap without fabricating fields.
 */
import { createHash } from 'node:crypto'

export const PROTOCOL_VERSION = 1
export const CAPABILITY_NAMES = Object.freeze(['context', 'requirement'])
export const CONTEXT_KIND_SUGGESTIONS = Object.freeze(['term', 'metric', 'schema', 'rule', 'doc'])
export const REQUIREMENT_PHASES = Object.freeze([
  'new', 'in_progress', 'in_review', 'blocked', 'accepted', 'rejected', 'done', 'closed', 'unknown'
])
export const DEFAULT_CONTEXT_LIMIT = 5
export const DEFAULT_REQUIREMENT_LIMIT = 10

export class TeamProviderError extends Error {
  /** @param {string} code @param {string} message @param {{provider?: string|null, hint?: string, retryable?: boolean}} [meta] */
  constructor(code, message, meta = {}) {
    super(message)
    this.name = 'TeamProviderError'
    this.code = code
    if (meta.provider !== undefined) this.provider = meta.provider
    if (meta.hint !== undefined) this.hint = meta.hint
    if (meta.retryable !== undefined) this.retryable = meta.retryable
  }
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function invalid(message, code = 'BAD_PROVIDER_RESPONSE') {
  return new TeamProviderError(code, message)
}

function stringField(value, field, { required = false, max = 4000 } = {}) {
  if (value === undefined || value === null) {
    if (required) throw invalid(field + ' is required')
    return undefined
  }
  if (typeof value !== 'string') throw invalid(field + ' must be a string')
  const trimmed = value.trim()
  if (required && trimmed.length === 0) throw invalid(field + ' must not be empty')
  if (trimmed.length > max) throw invalid(field + ' must be at most ' + max + ' characters')
  return trimmed
}

function stringList(value, field, { maxItems = 50, max = 256 } = {}) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) throw invalid(field + ' must be a string array')
  if (value.length > maxItems) throw invalid(field + ' must have at most ' + maxItems + ' items')
  return value.map(item => item.slice(0, max))
}

function versionField(value) {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 128)
  throw invalid('version must be a non-empty string or finite number')
}

function boolField(value, field) {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') throw invalid(field + ' must be boolean')
  return value
}

export function normalizeManifest(manifest) {
  if (!isPlainObject(manifest)) throw new TeamProviderError('BAD_MANIFEST', 'manifest must be an object')
  if (manifest.protocolVersion !== PROTOCOL_VERSION) {
    throw new TeamProviderError('UNSUPPORTED_PROTOCOL', 'unsupported protocolVersion: ' + String(manifest.protocolVersion) + ' (expected ' + PROTOCOL_VERSION + ')')
  }
  const id = stringField(manifest.id, 'manifest.id', { required: true, max: 64 })
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) {
    throw new TeamProviderError('BAD_MANIFEST', 'manifest.id must match [a-z0-9][a-z0-9._-]{0,63}')
  }
  const displayName = stringField(manifest.displayName, 'manifest.displayName', { required: true, max: 200 })
  const owner = stringField(manifest.owner, 'manifest.owner', { required: true, max: 200 })
  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) {
    throw new TeamProviderError('BAD_MANIFEST', 'manifest.capabilities must be a non-empty array')
  }
  if (manifest.capabilities.some(name => !CAPABILITY_NAMES.includes(name))) {
    throw new TeamProviderError('BAD_MANIFEST', 'manifest.capabilities only supports context and requirement')
  }
  const capabilities = [...new Set(manifest.capabilities)]
  const scope = stringList(manifest.scope, 'manifest.scope', { maxItems: 30, max: 200 }) || []
  const contextKinds = stringList(manifest.contextKinds, 'manifest.contextKinds', { maxItems: 30, max: 64 }) || []
  return {
    protocolVersion: PROTOCOL_VERSION,
    id,
    displayName,
    owner,
    description: stringField(manifest.description, 'manifest.description', { max: 1000 }) || '',
    scope,
    capabilities,
    contextKinds,
  }
}

export function normalizeProvider(provider) {
  if (!isPlainObject(provider)) throw new TeamProviderError('BAD_PROVIDER', 'provider must be an object')
  const manifest = normalizeManifest(provider.manifest)
  for (const capability of manifest.capabilities) {
    const capabilityObject = capability === 'context' ? provider.context : provider.requirements
    if (!isPlainObject(capabilityObject)) throw new TeamProviderError('BAD_PROVIDER', 'manifest declares ' + capability + ' but provider.' + capability + ' is missing')
    const required = capability === 'context' ? ['search', 'get'] : ['list', 'get']
    for (const method of required) {
      if (typeof capabilityObject[method] !== 'function') throw new TeamProviderError('BAD_PROVIDER', 'provider.' + capability + '.' + method + ' must be a function')
    }
  }
  return {
    manifest,
    context: provider.context,
    requirements: provider.requirements,
  }
}

function commonCardFields(item, { summaryRequired = true } = {}) {
  const card = {
    id: stringField(item.id, 'item.id', { required: true, max: 512 }),
    kind: stringField(item.kind, 'item.kind', { required: true, max: 64 }),
    title: stringField(item.title, 'item.title', { required: true, max: 512 }),
    summary: stringField(item.summary, 'item.summary', { required: summaryRequired, max: 4000 }),
  }
  const aliases = stringList(item.aliases, 'item.aliases')
  if (aliases) card.aliases = aliases
  const subjects = stringList(item.subjects, 'item.subjects')
  if (subjects) card.subjects = subjects
  const version = versionField(item.version)
  if (version !== undefined) card.version = version
  for (const field of ['owner', 'updatedAt', 'sourceUrl']) {
    const value = stringField(item[field], 'item.' + field, { max: 1000 })
    if (value !== undefined) card[field] = value
  }
  if (item.stale !== undefined) card.stale = boolField(item.stale, 'item.stale')
  if (item.score !== undefined) {
    if (typeof item.score !== 'number' || !Number.isFinite(item.score)) throw invalid('item.score must be a finite number')
    card.score = item.score
  }
  return card
}

export function normalizeContextCard(item) {
  if (!isPlainObject(item)) throw invalid('context item must be an object')
  return commonCardFields(item)
}

export function normalizeContextSearchResult(result) {
  if (!isPlainObject(result) || !Array.isArray(result.items)) throw invalid('context search result must have items[]')
  const items = result.items.map(normalizeContextCard)
  return { items, truncated: result.truncated === true }
}

export function normalizeContextDocument(document) {
  if (!isPlainObject(document)) throw invalid('context document must be an object')
  const card = commonCardFields(document, { summaryRequired: false })
  if (document.content === undefined) throw invalid('context document requires content')
  if (typeof document.content !== 'string' && !isPlainObject(document.content) && !Array.isArray(document.content)) {
    throw invalid('context document content must be a string or JSON value')
  }
  const contentBytes = typeof document.content === 'string' ? document.content : stableStringify(document.content)
  if (contentBytes.length > 1024 * 1024) throw invalid('context document content is too large')
  const documentCard = { ...card }
  documentCard.content = document.content
  const contentType = typeof document.content === 'string' ? 'text/markdown' : 'application/json'
  if (document.contentType !== undefined) {
    if (typeof document.contentType !== 'string') throw invalid('context document contentType must be a string')
    documentCard.contentType = document.contentType
  } else {
    documentCard.contentType = contentType
  }
  if (documentCard.summary === undefined) documentCard.summary = ''
  return documentCard
}

function normalizeStatus(status) {
  if (status === undefined || status === null) return undefined
  if (typeof status === 'string') return { raw: status.slice(0, 200), phase: 'unknown' }
  if (!isPlainObject(status)) throw invalid('status must be an object or string')
  const raw = stringField(status.raw, 'status.raw', { max: 200 }) || ''
  const phase = stringField(status.phase, 'status.phase', { max: 32 }) || 'unknown'
  if (!REQUIREMENT_PHASES.includes(phase)) throw invalid('status.phase is not recognized: ' + phase)
  return { raw, phase }
}

function requestScalarFields(item) {
  const result = {}
  for (const field of ['id', 'title']) {
    result[field] = stringField(item[field], field, { required: true, max: 512 })
  }
  const status = normalizeStatus(item.status)
  if (status) result.status = status
  for (const field of ['owner', 'requester', 'priority', 'dueAt', 'updatedAt', 'url', 'revision']) {
    const value = stringField(item[field], field, { max: 1000 })
    if (value !== undefined) result[field] = value
  }
  if (item.fields !== undefined) {
    if (!isPlainObject(item.fields)) throw invalid('fields must be an object')
    result.fields = item.fields
  }
  return result
}

export function normalizeRequirementSummary(item) {
  if (!isPlainObject(item)) throw invalid('requirement item must be an object')
  return requestScalarFields(item)
}

export function normalizeRequirementListResult(result) {
  if (!isPlainObject(result) || !Array.isArray(result.items)) throw invalid('requirement list result must have items[]')
  return { items: result.items.map(normalizeRequirementSummary), truncated: result.truncated === true }
}

export function normalizeRequirementDetail(detail) {
  if (!isPlainObject(detail)) throw invalid('requirement detail must be an object')
  const result = requestScalarFields(detail)
  if (detail.goal !== undefined) result.goal = stringField(detail.goal, 'goal', { max: 20000 }) || ''
  if (detail.acceptanceCriteria !== undefined) {
    const criteria = stringList(detail.acceptanceCriteria, 'acceptanceCriteria', { maxItems: 200, max: 2000 })
    result.acceptanceCriteria = criteria || []
  }
  for (const field of ['targets', 'links', 'attachments']) {
    if (detail[field] !== undefined) {
      if (!Array.isArray(detail[field])) throw invalid(field + ' must be an array')
      result[field] = detail[field]
    }
  }
  return result
}

/** Deterministic JSON stringification for digests. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

export function digestValue(value) {
  return 'sha256:' + createHash('sha256').update(stableStringify(value)).digest('hex')
}

export function nowIso() {
  return new Date().toISOString()
}
