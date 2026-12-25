/**
 * The Network settings page, browser half: the routing mode, the manual proxy
 * URL, the bypass list, and the detection interval over the `network-proxy`
 * namespace, plus the current detected route. The page registers a top-level
 * Settings section while the Host serves that namespace.
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the ctx.slots Context merge.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the ctx.configForms Context merge. Cross-plugin collaboration
// goes through the service, never a value import (client bundle purity gate).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the ctx.remote Context merge, the forwarded-event key face, and
// the wire result vocabulary.
import type { NetworkStatus, RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { NetworkSection } from './NetworkSection.tsx'
import { NETWORK_NS, NetworkSectionController } from './section-controller.ts'
import { en, ja, es, fr, de, ru, pt, zh, type NetworkSettingsLocaleKey } from './locales.ts'

export type { NetworkSectionProps } from './NetworkSection.tsx'
export type {
  NetworkSectionFace, NetworkSectionState, NetworkSettings, NetworkStatusState,
} from './section-controller.ts'
export type { NetworkSettingsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Network settings page copy. */
    'settings.network': NetworkSettingsLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.network'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'remote', 'remote:networkProxy', 'configForms']

/**
 * Mount the Network settings section while the Host serves the network-proxy namespace.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-settings-network: dictionaries')
  const readStatus = async (call: () => Promise<RemoteResult<NetworkStatus>>): Promise<NetworkStatus> => {
    const answer = await call()
    if (!answer.ok) throw /* plain-error: the page shows one generic route error. */ new Error(answer.error.message)
    return answer.value
  }
  const controller = new NetworkSectionController(ctx.configForms.get(NETWORK_NS), {
    status: () => readStatus(() => ctx.remote.networkProxy.status()),
    refresh: () => readStatus(() => ctx.remote.networkProxy.refresh()),
  })
  ctx.effect(() => () => { controller.dispose() }, 'ui-settings-network: form subscription')
  ctx.effect(() => {
    const disposers = [
      ctx.remote.$on('network-proxy/changed', () => { controller.refreshIfLoaded() }),
      ctx.on('connection/reset', () => { controller.refreshIfLoaded() }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'ui-settings-network: route invalidations')
  ctx.effect(() => ctx.configForms.whileServed([NETWORK_NS], () => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'network',
    order: 15,
    label: () => t('title'),
    locale: NS,
    inject: () => controller.inject(),
  }, NetworkSection))), 'ui-settings-network: page')
}
