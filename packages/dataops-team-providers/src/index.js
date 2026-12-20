/**
 * DSH Host plugin for Team Provider v1.
 *
 * Provides the shared dataopsTeamProviders registry/service and registers the
 * six generic tools. Team Provider plugins call register() on the service;
 * HTTP providers are configured through httpProviders. No provider-specific
 * branches live here.
 */
import { createTeamProviderService, normalizeTeamProviderConfig } from './service.js'
import { createTeamProviderTools, TEAM_PROVIDER_TOOL_NAMES } from './tools.js'

export { createTeamProviderService, normalizeTeamProviderConfig, TeamProviderService, errorToGap } from './service.js'
export { createTeamProviderTools, TEAM_PROVIDER_TOOL_NAMES } from './tools.js'
export { HttpTeamProvider, createHttpTeamProvider } from './http.js'
export * from './protocol.js'

export const name = 'dataops-team-providers'
export const inject = ['tools']
export const SERVICE_NAME = 'dataopsTeamProviders'

function resolveSecretFactory(ctx) {
  return async ref => {
    const credentials = ctx && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
    if (credentials && typeof credentials.resolve === 'function') {
      try {
        const resolved = await credentials.resolve(ref)
        if (typeof resolved === 'string') return resolved
        if (resolved && typeof resolved === 'object' && 'value' in resolved) return resolved.value
        if (resolved !== undefined) return resolved
      } catch { /* fall through to environment, matching dataops-tools */ }
    }
    return process.env[ref]
  }
}

export function apply(ctx, config = {}) {
  const normalized = normalizeTeamProviderConfig(config)
  const service = createTeamProviderService(normalized, { resolveToken: resolveSecretFactory(ctx) })
  if (typeof ctx.provide === 'function') ctx.provide(SERVICE_NAME, service)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => service.dispose(), 'dataops team providers')
  }
  const tools = createTeamProviderTools(service)
  for (const tool of tools) ctx.tools.register(tool)
}
