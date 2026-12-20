/**
 * Sample Team Provider plugin. It registers two independent teams (retail,
 * growth) on the shared dataopsTeamProviders service. Copy this plugin shape
 * for a real team: replace the data functions with your own knowledge API /
 * DevOps client.
 */
import { createSampleProviders } from './data.js'

export { createSampleProviders } from './data.js'

export const name = 'dataops-team-provider-sample'
export const inject = ['dataopsTeamProviders']

export function apply(ctx) {
  const registry = ctx.get('dataopsTeamProviders')
  if (!registry || typeof registry.register !== 'function') {
    throw new Error('dataops-team-provider-sample requires the dataopsTeamProviders service')
  }
  ctx.effect(() => {
    const disposers = createSampleProviders().map(provider => registry.register(provider))
    return () => { for (const dispose of disposers) dispose() }
  }, 'sample team providers')
}
