/**
 * Generic HTTP Team Provider adapter (protocol v1).
 *
 * No team-specific code: one manifest endpoint plus context/requirement
 * endpoints. Tokens are resolved at call time and sent only in the
 * Authorization header; error messages never include response headers.
 */
import { TeamProviderError, normalizeManifest } from './protocol.js'

function providerError(code, message, extra = {}) {
  return new TeamProviderError(code, message, extra)
}

async function readBoundedText(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          try { await reader.cancel() } catch { /* stream already failed */ }
          throw providerError('RESPONSE_TOO_LARGE', 'provider response exceeded ' + maxBytes + ' bytes')
        }
        chunks.push(Buffer.from(value))
      }
    } finally {
      try { reader.releaseLock() } catch { /* already released */ }
    }
    return Buffer.concat(chunks).toString('utf8')
  }
  if (typeof response.arrayBuffer === 'function') {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.byteLength > maxBytes) throw providerError('RESPONSE_TOO_LARGE', 'provider response exceeded ' + maxBytes + ' bytes')
    return buffer.toString('utf8')
  }
  if (typeof response.text === 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw providerError('RESPONSE_TOO_LARGE', 'provider response exceeded ' + maxBytes + ' bytes')
    return text
  }
  throw providerError('BAD_RESPONSE', 'HTTP provider returned an unreadable response')
}

function statusError(statusCode, body) {
  let message = ''
  let code = ''
  if (body && typeof body === 'object' && body.error && typeof body.error === 'object') {
    if (typeof body.error.message === 'string') message = body.error.message
    if (typeof body.error.code === 'string') code = body.error.code
  }
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) code = ''
  if (!code) code = statusCode === 401 ? 'UNAUTHORIZED' : statusCode === 403 ? 'FORBIDDEN' : statusCode === 404 ? 'NOT_FOUND' : statusCode === 429 ? 'RATE_LIMITED' : statusCode >= 500 ? 'UPSTREAM' : 'HTTP_ERROR'
  if (!message) message = 'provider HTTP ' + statusCode
  return providerError(code, message.slice(0, 500), { retryable: code === 'RATE_LIMITED' || code === 'UPSTREAM' || statusCode >= 500 })
}

export class HttpTeamProvider {
  constructor(config, options = {}) {
    this.config = config
    this.fetchImpl = options.fetchImpl || globalThis.fetch
    if (typeof this.fetchImpl !== 'function') throw new Error('HttpTeamProvider: fetch is not available')
    this.resolveToken = options.resolveToken || (async ref => process.env[ref])
    this.maxResponseBytes = options.maxResponseBytes || 256 * 1024
    this._manifest = null
  }

  async _token() {
    if (!this.config.tokenRef) return undefined
    let value
    try { value = await this.resolveToken(this.config.tokenRef) } catch (error) {
      throw providerError('CONFIG', 'could not resolve tokenRef ' + this.config.tokenRef + ': ' + (error?.message || String(error)))
    }
    if (!value) throw providerError('CONFIG', 'tokenRef ' + this.config.tokenRef + ' is not set', { hint: 'Set the credential or environment variable named ' + this.config.tokenRef + '.' })
    return String(value)
  }

  async _request(path, { method = 'POST', body, signal } = {}) {
    const token = await this._token()
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (token) headers.authorization = 'Bearer ' + token
    let response
    try {
      response = await this.fetchImpl(this.config.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      })
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) {
        throw providerError('TIMEOUT', 'provider HTTP request aborted', { retryable: true })
      }
      throw providerError('UNAVAILABLE', 'provider HTTP request failed: ' + (error?.message || String(error)).slice(0, 300), { retryable: true })
    }
    let text
    try { text = await readBoundedText(response, this.maxResponseBytes) } catch (error) {
      if (error instanceof TeamProviderError) throw error
      throw providerError('BAD_RESPONSE', 'could not read provider response: ' + (error?.message || String(error)).slice(0, 200))
    }
    let parsed
    try { parsed = text.trim() ? JSON.parse(text) : null } catch {
      throw providerError('BAD_RESPONSE', 'provider returned invalid JSON')
    }
    if (!response.ok) throw statusError(response.status, parsed)
    if (parsed === null) throw providerError('BAD_RESPONSE', 'provider returned an empty response')
    return parsed
  }

  async manifest(signal) {
    if (this._manifest) return this._manifest
    const raw = await this._request('/v1/manifest', { method: 'GET', signal })
    this._manifest = normalizeManifest(raw)
    return this._manifest
  }

  async _requireCapability(capability, signal) {
    const manifest = await this.manifest(signal)
    if (!manifest.capabilities.includes(capability)) {
      throw providerError('UNSUPPORTED_CAPABILITY', 'provider ' + manifest.id + ' does not declare ' + capability)
    }
    return manifest
  }

  async contextSearch(input, ctx = {}) {
    await this._requireCapability('context', ctx.signal)
    return this._request('/v1/context/search', { body: input, signal: ctx.signal })
  }

  async contextGet(input, ctx = {}) {
    await this._requireCapability('context', ctx.signal)
    return this._request('/v1/context/get', { body: input, signal: ctx.signal })
  }

  async requirementList(input, ctx = {}) {
    await this._requireCapability('requirement', ctx.signal)
    return this._request('/v1/requirement/list', { body: input, signal: ctx.signal })
  }

  async requirementGet(input, ctx = {}) {
    await this._requireCapability('requirement', ctx.signal)
    return this._request('/v1/requirement/get', { body: input, signal: ctx.signal })
  }
}

export function createHttpTeamProvider(config, options = {}) {
  return new HttpTeamProvider(config, options)
}
