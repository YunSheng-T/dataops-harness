#!/usr/bin/env node
/**
 * Start one sample HTTP Team Provider on localhost.
 * Usage: node examples/serve-http-provider.mjs [--source retail|growth] [--id retail-http] [--port 4310] [--token ...]
 */
import { startSampleHttpServer } from '../src/http-server.js'

function valueAfter(flag, fallback) {
  const index = process.argv.indexOf(flag)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

const source = valueAfter('--source', 'retail')
const id = valueAfter('--id', source + '-http')
const port = Number(valueAfter('--port', '4310'))
const token = valueAfter('--token', undefined)
const server = await startSampleHttpServer({ source, id, port, token })
console.log(JSON.stringify({ url: server.url, providerId: server.providerId, tokenRequired: Boolean(token) }))
const close = async () => { await server.close(); process.exit(0) }
process.once('SIGINT', close)
process.once('SIGTERM', close)
