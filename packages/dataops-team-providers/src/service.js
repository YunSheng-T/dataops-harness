/**
 * TeamProviderService: one registry and aggregation path for all mounted
 * context/requirement providers. Provider content is never merged; failures
 * are isolated into gaps and the host enforces time, item and byte limits.
 */
import {
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_REQUIREMENT_LIMIT,
  TeamProviderError,
  digestValue,
  normalizeContextDocument,
  normalizeContextSearchResult,
  normalizeProvider,
  normalizeRequirementDetail,
  normalizeRequirementListResult,
  nowIso,
} from './protocol.js'
import { HttpTeamProvider } from './http.js'

export const TEAM_PROVIDER_CONFIG_DEFAULTS = Object.freeze({
  providerTimeoutMs: 4000,
  maxResultsPerProvider: 5,
  maxResultsTotal: 30,
  maxResponseBytes: 256 * 1024,
  httpProviders: [],
})

function positiveInt(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

export function normalizeTeamProviderConfig(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TeamProviderError('BAD_CONFIG', 'dataops-team-providers config must be an object')
  }
  const httpInput = input.httpProviders === undefined ? [] : input.httpProviders
  if (!Array.isArray(httpInput)) throw new TeamProviderError('BAD_CONFIG', 'httpProviders must be an array')
  const httpProviders = httpInput.map((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.baseUrl !== 'string' || !item.baseUrl.trim()) {
      throw new TeamProviderError('BAD_CONFIG', 'httpProviders[' + index + '] requires baseUrl')
    }
    let url
    try { url = new URL(item.baseUrl) } catch { throw new TeamProviderError('BAD_CONFIG', 'httpProviders[' + index + '].baseUrl is not a valid URL') }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new TeamProviderError('BAD_CONFIG', 'httpProviders[' + index + '].baseUrl must be http or https')
    }
    return {
      baseUrl: item.baseUrl.replace(/\/+$/, ''),
      tokenRef: typeof item.tokenRef === 'string' && item.tokenRef.trim() ? item.tokenRef.trim() : undefined,
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : undefined,
    }
  })
  return {
    providerTimeoutMs: positiveInt(input.providerTimeoutMs, TEAM_PROVIDER_CONFIG_DEFAULTS.providerTimeoutMs, 50, 120000),
    maxResultsPerProvider: positiveInt(input.maxResultsPerProvider, TEAM_PROVIDER_CONFIG_DEFAULTS.maxResultsPerProvider, 1, 50),
    maxResultsTotal: positiveInt(input.maxResultsTotal, TEAM_PROVIDER_CONFIG_DEFAULTS.maxResultsTotal, 1, 200),
    maxResponseBytes: positiveInt(input.maxResponseBytes, TEAM_PROVIDER_CONFIG_DEFAULTS.maxResponseBytes, 256, 4 * 1024 * 1024),
    httpProviders,
  }
}

function jsonByteLength(value) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8')
}

function isRetryable(code) {
  return code === 'TIMEOUT' || code === 'RATE_LIMITED' || code === 'UNAVAILABLE' || code === 'UPSTREAM'
}

export function errorToGap(provider, error) {
  const code = typeof error?.code === 'string' && error.code ? error.code : 'PROVIDER_ERROR'
  const message = String(error?.message || error || 'unknown provider error').replace(/\s+/g, ' ').slice(0, 500)
  const gap = { provider: provider || null, code, message, retryable: error?.retryable === true || isRetryable(code) }
  if (typeof error?.hint === 'string' && error.hint) gap.hint = error.hint.slice(0, 500)
  return gap
}

function gap(provider, code, message, extra = {}) {
  return { provider: provider || null, code, message, ...extra }
}

function unknownProviderError(provider, entries, gaps) {
  const failed = gaps.find(item => item.provider === provider)
  if (failed) return new TeamProviderError(failed.code, failed.message, { provider, retryable: failed.retryable })
  const available = entries.map(item => item.entry.manifest.id).join(', ')
  return new TeamProviderError('UNKNOWN_PROVIDER', 'unknown provider: ' + provider + (available ? '; available: ' + available : ''))
}

function callWithTimeout(fn, timeoutMs, outerSignal) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    let settled = false
    let timer
    const cleanup = () => {
      clearTimeout(timer)
      outerSignal?.removeEventListener('abort', onAbort)
    }
    const settle = (kind, value) => {
      if (settled) return
      settled = true
      cleanup()
      if (kind === 'resolve') resolve(value)
      else reject(value)
    }
    const onAbort = () => {
      const error = new TeamProviderError('CANCELLED', 'provider call was cancelled')
      controller.abort(error)
      settle('reject', error)
    }
    if (outerSignal?.aborted) { onAbort(); return }
    outerSignal?.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      const error = new TeamProviderError('TIMEOUT', 'provider timed out after ' + timeoutMs + 'ms', { retryable: true })
      controller.abort(error)
      settle('reject', error)
    }, timeoutMs)
    Promise.resolve().then(() => fn(controller.signal)).then(
      value => settle('resolve', value),
      error => settle('reject', error),
    )
  })
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function capArg(input, name, max = 1000) {
  if (input === undefined || input === null) return undefined
  if (typeof input !== 'string') throw new TeamProviderError('BAD_INPUT', name + ' must be a string')
  const value = input.trim()
  if (value.length > max) throw new TeamProviderError('BAD_INPUT', name + ' is too long')
  return value
}

function capabilityOf(entry) {
  return {
    context: Boolean(entry.context && typeof entry.context.search === 'function' && typeof entry.context.get === 'function'),
    requirement: Boolean(entry.requirements && typeof entry.requirements.list === 'function' && typeof entry.requirements.get === 'function'),
  }
}

function describeEntry(entry, source) {
  return {
    provider: entry.manifest.id,
    displayName: entry.manifest.displayName,
    owner: entry.manifest.owner,
    description: entry.manifest.description,
    scope: entry.manifest.scope,
    capabilities: entry.manifest.capabilities,
    contextKinds: entry.manifest.contextKinds,
    source,
    state: 'ready',
  }
}

export class TeamProviderService {
  constructor(config = {}, options = {}) {
    this.config = normalizeTeamProviderConfig(config)
    this.now = options.now || nowIso
    this.plugins = []
    this.httpProviders = this.config.httpProviders.map(item => new HttpTeamProvider(item, {
      fetchImpl: options.fetchImpl,
      resolveToken: options.resolveToken,
      maxResponseBytes: this.config.maxResponseBytes,
    }))
    this._disposed = false
  }

  /** Register a Team Provider. Returns an idempotent disposer. */
  register(provider) {
    if (this._disposed) throw new TeamProviderError('DISPOSED', 'team provider service is disposed')
    const normalized = normalizeProvider(provider)
    if (this.plugins.some(item => item.manifest.id === normalized.manifest.id)) {
      throw new TeamProviderError('DUPLICATE_PROVIDER', 'provider id already registered: ' + normalized.manifest.id)
    }
    this.plugins.push(normalized)
    let active = true
    return () => {
      if (!active) return
      active = false
      const index = this.plugins.indexOf(normalized)
      if (index >= 0) this.plugins.splice(index, 1)
    }
  }

  dispose() {
    this._disposed = true
    this.plugins.length = 0
  }

  async _collectEntries(signal) {
    const entries = []
    const gaps = []
    const seen = new Set()
    for (const entry of this.plugins) {
      if (seen.has(entry.manifest.id)) continue
      seen.add(entry.manifest.id)
      entries.push({ entry, source: 'plugin' })
    }
    for (let index = 0; index < this.httpProviders.length; index++) {
      const http = this.httpProviders[index]
      const label = http.config.id || ('http[' + index + ']')
      try {
        const manifest = await callWithTimeout(sig => http.manifest(sig), this.config.providerTimeoutMs, signal)
        if (seen.has(manifest.id)) {
          gaps.push(gap(manifest.id, 'DUPLICATE_PROVIDER', 'provider id already present; http provider skipped'))
          continue
        }
        seen.add(manifest.id)
        const entry = this._entryFromHttp(http, manifest)
        entries.push({ entry, source: 'http' })
      } catch (error) {
        gaps.push(errorToGap(label, error))
      }
    }
    return { entries, gaps }
  }

  _entryFromHttp(http, manifest) {
    return {
      manifest,
      context: manifest.capabilities.includes('context') ? {
        search: (input, ctx) => http.contextSearch(input, ctx),
        get: (input, ctx) => http.contextGet(input, ctx),
      } : undefined,
      requirements: manifest.capabilities.includes('requirement') ? {
        list: (input, ctx) => http.requirementList(input, ctx),
        get: (input, ctx) => http.requirementGet(input, ctx),
      } : undefined,
    }
  }

  /** List providers with the requested capability. HTTP manifest failures become gaps. */
  async listSources(capability, options = {}) {
    if (capability !== 'context' && capability !== 'requirement') {
      throw new TeamProviderError('BAD_INPUT', 'capability must be context or requirement')
    }
    const { entries, gaps } = await this._collectEntries(options.signal)
    const providers = []
    for (const { entry, source } of entries) {
      if (!entry.manifest.capabilities.includes(capability)) continue
      providers.push(describeEntry(entry, source))
    }
    if (!providers.length && !gaps.length) {
      gaps.push(gap(null, 'NO_PROVIDER', '没有已挂载的' + (capability === 'context' ? '团队上下文' : '需求源') + ' Provider',
        { hint: '安装团队 Provider 插件，或在 dataops-team-providers 的 httpProviders 配置里加入标准 HTTP Provider。' }))
    }
    return { providers, gaps, asOf: this.now() }
  }

  async _entryFor(providerId, capability, signal) {
    if (!providerId) throw new TeamProviderError('BAD_INPUT', 'provider is required')
    const { entries } = await this._collectEntries(signal)
    const found = entries.find(item => item.entry.manifest.id === providerId)
    if (!found) throw new TeamProviderError('UNKNOWN_PROVIDER', 'unknown provider: ' + providerId)
    if (!found.entry.manifest.capabilities.includes(capability)) {
      throw new TeamProviderError('UNSUPPORTED_CAPABILITY', 'provider ' + providerId + ' does not declare ' + capability)
    }
    return found
  }

  async searchContext(input = {}, options = {}) {
    const query = capArg(input.query, 'query', 2000)
    if (!query) throw new TeamProviderError('BAD_INPUT', 'query is required')
    const kind = capArg(input.kind, 'kind', 64)
    const provider = capArg(input.provider, 'provider', 64)
    let subjects
    if (input.subjects !== undefined) {
      if (!Array.isArray(input.subjects) || input.subjects.length > 20) throw new TeamProviderError('BAD_INPUT', 'subjects must be an array of at most 20 strings')
      subjects = input.subjects.map(item => capArg(item, 'subjects[]', 256))
    }
    const limit = positiveInt(input.limit, Math.min(this.config.maxResultsPerProvider, DEFAULT_CONTEXT_LIMIT), 1, this.config.maxResultsPerProvider)
    const { entries, gaps: entryGaps } = await this._collectEntries(options.signal)
    const allGaps = [...entryGaps]
    const candidates = entries.filter(item => item.entry.manifest.capabilities.includes('context'))
      .filter(item => provider ? item.entry.manifest.id === provider : true)
    if (provider && !entries.some(item => item.entry.manifest.id === provider)) {
      throw unknownProviderError(provider, entries, allGaps)
    }
    if (provider && !candidates.length) {
      throw new TeamProviderError('UNSUPPORTED_CAPABILITY', 'provider ' + provider + ' does not declare context')
    }
    if (!candidates.length) {
      if (!allGaps.some(item => item.code === 'NO_PROVIDER')) {
        allGaps.push(gap(null, 'NO_PROVIDER', '没有已挂载的团队上下文 Provider', { hint: '安装团队 Provider 插件，或在 httpProviders 中配置标准 HTTP Provider。' }))
      }
      return { query, items: [], searched: [], gaps: allGaps, truncated: false, asOf: this.now() }
    }
    const searched = candidates.map(item => item.entry.manifest.id)
    const results = await Promise.all(candidates.map(async ({ entry }) => {
      const callInput = { query, limit }
      if (kind) callInput.kind = kind
      if (subjects !== undefined) callInput.subjects = subjects
      try {
        const raw = await callWithTimeout(sig => entry.context.search(callInput, { signal: sig }), this.config.providerTimeoutMs, options.signal)
        if (jsonByteLength(raw) > this.config.maxResponseBytes) {
          throw new TeamProviderError('RESPONSE_TOO_LARGE', 'provider response exceeded maxResponseBytes')
        }
        const normalized = normalizeContextSearchResult(raw)
        return { entry, normalized }
      } catch (error) {
        return { entry, error }
      }
    }))
    const items = []
    let truncated = false
    for (const result of results) {
      if (result.error) {
        allGaps.push(errorToGap(result.entry.manifest.id, result.error))
        continue
      }
      if (result.normalized.truncated) truncated = true
      for (const item of result.normalized.items) items.push({ ...item, provider: result.entry.manifest.id })
    }
    if (items.length > this.config.maxResultsTotal) {
      items.length = this.config.maxResultsTotal
      truncated = true
    }
    return { query, items, searched, gaps: allGaps, truncated, asOf: this.now() }
  }

  async getContext(input = {}, options = {}) {
    const provider = capArg(input.provider, 'provider', 64)
    const id = capArg(input.id, 'id', 512)
    const version = input.version === undefined || input.version === null ? undefined : String(input.version).slice(0, 128)
    if (!provider || !id) throw new TeamProviderError('BAD_INPUT', 'provider and id are required')
    const { entry } = await this._entryFor(provider, 'context', options.signal)
    try {
      const raw = await callWithTimeout(sig => entry.context.get({ id, ...(version ? { version } : {}) }, { signal: sig }), this.config.providerTimeoutMs, options.signal)
      if (jsonByteLength(raw) > this.config.maxResponseBytes) throw new TeamProviderError('RESPONSE_TOO_LARGE', 'provider response exceeded maxResponseBytes')
      const document = normalizeContextDocument(raw)
      if (document.id !== id) throw new TeamProviderError('BAD_RESPONSE', 'context document id does not match request id')
      if (version && document.version !== undefined && document.version !== version) {
        throw new TeamProviderError('VERSION_MISMATCH', 'provider returned version ' + document.version + ' for requested ' + version)
      }
      const contextRef = { provider, id, version: document.version ?? version ?? null, digest: digestValue(document) }
      return { item: { ...document, provider }, contextRef, asOf: this.now() }
    } catch (error) {
      if (error instanceof TeamProviderError) throw error
      const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code) ? error.code : 'PROVIDER_ERROR'
      throw new TeamProviderError(code, error?.message || String(error), { provider })
    }
  }

  async listRequirements(input = {}, options = {}) {
    const provider = capArg(input.provider, 'provider', 64)
    const query = capArg(input.query, 'query', 2000)
    const assignee = capArg(input.assignee, 'assignee', 256)
    const limit = positiveInt(input.limit, Math.min(this.config.maxResultsPerProvider, DEFAULT_REQUIREMENT_LIMIT), 1, this.config.maxResultsPerProvider)
    const { entries, gaps: entryGaps } = await this._collectEntries(options.signal)
    const allGaps = [...entryGaps]
    const candidates = entries.filter(item => item.entry.manifest.capabilities.includes('requirement'))
      .filter(item => provider ? item.entry.manifest.id === provider : true)
    if (provider && !entries.some(item => item.entry.manifest.id === provider)) throw unknownProviderError(provider, entries, allGaps)
    if (provider && !candidates.length) throw new TeamProviderError('UNSUPPORTED_CAPABILITY', 'provider ' + provider + ' does not declare requirement')
    if (!candidates.length) {
      allGaps.push(gap(null, 'NO_PROVIDER', '没有已挂载的需求源 Provider', { hint: '安装 Requirement Provider 插件，或在 httpProviders 中配置标准 HTTP Provider。' }))
      return { items: [], searched: [], gaps: allGaps, truncated: false, asOf: this.now() }
    }
    const searched = candidates.map(item => item.entry.manifest.id)
    const results = await Promise.all(candidates.map(async ({ entry }) => {
      const callInput = { limit }
      if (query) callInput.query = query
      if (assignee) callInput.assignee = assignee
      try {
        const raw = await callWithTimeout(sig => entry.requirements.list(callInput, { signal: sig }), this.config.providerTimeoutMs, options.signal)
        if (jsonByteLength(raw) > this.config.maxResponseBytes) throw new TeamProviderError('RESPONSE_TOO_LARGE', 'provider response exceeded maxResponseBytes')
        return { entry, normalized: normalizeRequirementListResult(raw) }
      } catch (error) { return { entry, error } }
    }))
    const items = []
    let truncated = false
    for (const result of results) {
      if (result.error) { allGaps.push(errorToGap(result.entry.manifest.id, result.error)); continue }
      if (result.normalized.truncated) truncated = true
      for (const item of result.normalized.items) items.push({ ...item, provider: result.entry.manifest.id })
    }
    if (items.length > this.config.maxResultsTotal) { items.length = this.config.maxResultsTotal; truncated = true }
    return { items, searched, gaps: allGaps, truncated, asOf: this.now() }
  }

  async getRequirement(input = {}, options = {}) {
    const provider = capArg(input.provider, 'provider', 64)
    const id = capArg(input.id, 'id', 512)
    if (!provider || !id) throw new TeamProviderError('BAD_INPUT', 'provider and id are required')
    const { entry } = await this._entryFor(provider, 'requirement', options.signal)
    try {
      const raw = await callWithTimeout(sig => entry.requirements.get({ id }, { signal: sig }), this.config.providerTimeoutMs, options.signal)
      if (jsonByteLength(raw) > this.config.maxResponseBytes) throw new TeamProviderError('RESPONSE_TOO_LARGE', 'provider response exceeded maxResponseBytes')
      const requirement = normalizeRequirementDetail(raw)
      if (requirement.id !== id) throw new TeamProviderError('BAD_RESPONSE', 'requirement id does not match request id')
      const sourceRef = { provider, id, ...(requirement.revision ? { revision: requirement.revision } : {}) }
      return { requirement: { ...requirement, provider }, sourceRef, digest: digestValue(requirement), asOf: this.now() }
    } catch (error) {
      if (error instanceof TeamProviderError) throw error
      const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code) ? error.code : 'PROVIDER_ERROR'
      throw new TeamProviderError(code, error?.message || String(error), { provider })
    }
  }
}

export function createTeamProviderService(config = {}, options = {}) {
  return new TeamProviderService(config, options)
}
