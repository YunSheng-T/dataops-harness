/**
 * A dependency-free HTTP Team Provider sample for one team. It implements the
 * protocol v1 endpoints against the same sample data as the DSH plugin.
 */
import { createServer } from 'node:http'
import { createSampleProviders } from './data.js'

function json(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

async function readBody(req, maxBytes) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      const error = new Error('request body too large')
      error.code = 'BAD_REQUEST'
      throw error
    }
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    const error = new Error('request body must be JSON')
    error.code = 'BAD_REQUEST'
    throw error
  }
}

function errorStatus(code) {
  if (code === 'NOT_FOUND') return 404
  if (code === 'VERSION_MISMATCH') return 409
  if (code === 'BAD_REQUEST') return 400
  return 500
}

export async function startSampleHttpServer(options = {}) {
  const sourceName = options.source || 'retail'
  const provider = createSampleProviders().find(item => item.manifest.id === sourceName)
  if (!provider) throw new Error('unknown sample source: ' + sourceName)
  const manifest = {
    ...provider.manifest,
    id: options.id || (sourceName + '-http'),
    displayName: options.displayName || (provider.manifest.displayName + '（HTTP）'),
  }
  const token = options.token
  const server = createServer(async (req, res) => {
    try {
      if (token && req.headers.authorization !== 'Bearer ' + token) {
        return json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'missing or invalid bearer token' } })
      }
      const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
      if (pathname === '/v1/manifest') {
        if (req.method !== 'GET') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'use GET' } })
        return json(res, 200, manifest)
      }
      const routes = {
        '/v1/context/search': input => provider.context.search(input),
        '/v1/context/get': input => provider.context.get(input),
        '/v1/requirement/list': input => provider.requirements.list(input),
        '/v1/requirement/get': input => provider.requirements.get(input),
      }
      const handler = routes[pathname]
      if (!handler) return json(res, 404, { error: { code: 'NOT_FOUND', message: 'unknown endpoint' } })
      if (req.method !== 'POST') return json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'use POST' } })
      const body = await readBody(req, 128 * 1024)
      const result = await handler(body)
      return json(res, 200, result)
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'INTERNAL'
      return json(res, errorStatus(code), { error: { code, message: String(error?.message || error).slice(0, 500) } })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port || 0, options.host || '127.0.0.1', resolve)
  })
  const address = server.address()
  const url = 'http://' + (options.host || '127.0.0.1') + ':' + address.port
  return {
    url,
    port: address.port,
    providerId: manifest.id,
    server,
    close: () => new Promise(resolve => server.close(() => resolve())),
  }
}
