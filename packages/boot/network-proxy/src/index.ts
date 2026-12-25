/**
 * Process-wide outbound routing for every DSH profile: resolve the policy from
 * the selected source, follow the operating system's proxy settings and TUN
 * routing while the user keeps Automatic selected, and apply each change to
 * undici's global dispatcher and the environment children inherit.
 * @module @deepseek-ai/dsh-network-proxy
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import {
  installProxyPolicy,
  mergeNoProxy,
  redactProxyUrl,
  resolveProxyPolicy,
  type ProxyPolicy,
} from '@deepseek-ai/dsh-http-proxy'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { resolveNetworkPolicy } from './policy.ts'
import {
  detectTunRoute, readSystemProxy, systemProxySupported, tunDetectionSupported, type TunStatus,
} from './system-proxy.ts'
import type { SystemProxyReading } from './system-proxy-parse.ts'
import type {
  NetworkEnvironmentView, NetworkIssue, NetworkMode, NetworkStatus, NetworkSystemProxyView,
} from './types.ts'

export type * from './types.ts'

/** The routing preference values accepted by the configuration. */
const NETWORK_MODES: readonly NetworkMode[] = ['auto', 'system', 'environment', 'manual', 'direct']

/** Configuration of {@link NetworkProxy}; every field applies without a restart. */
export interface Config {
  /** Which source selects the outbound proxy. */
  mode: Volatile<NetworkMode>
  /** Proxy URL used by `manual` mode. */
  proxyUrl: Volatile<string>
  /** Additional bypass entries merged into every resolved policy. */
  noProxy: Volatile<string>
  /** How often Automatic or System mode re-reads the operating system, in milliseconds; zero disables polling. */
  detectIntervalMs: Volatile<number>
}

/** Schema resolved by the Loader for {@link NetworkProxy}. */
const ConfigSchema = z.object({
  mode: z.union(NETWORK_MODES).default('auto').volatile(),
  proxyUrl: z.string()
    .pattern(/^(?:https?:\/\/\S+)?$/)
    .default('')
    .volatile(),
  noProxy: z.string().default('').volatile(),
  detectIntervalMs: z.number().step(1).min(0).max(MAX_TIMER_DELAY_MS).default(30_000).volatile(),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Current outbound routing policy and its detected surroundings. */
    networkProxy: NetworkProxy
  }
}

/** The last detection and policy installed from it. */
interface Applied {
  /** Policy currently installed, redacted only in the published status. */
  readonly policy: ProxyPolicy
  /** Operating-system reading used for this answer. */
  readonly system: SystemProxyReading
  /** Default-route state at detection time. */
  readonly tun: TunStatus
  /** Conditions the page explains. */
  readonly issues: readonly NetworkIssue[]
}

/** Redact both proxy URLs of a policy for publication. */
function redactPolicy(policy: ProxyPolicy): {
  readonly httpProxy?: string
  readonly httpsProxy?: string
  readonly noProxy: string
} {
  return {
    ...policy.httpProxy === undefined ? {} : { httpProxy: redactProxyUrl(policy.httpProxy) },
    ...policy.httpsProxy === undefined ? {} : { httpsProxy: redactProxyUrl(policy.httpsProxy) },
    noProxy: policy.noProxy,
  }
}

/** A policy's routing identity: two equal identities need no new install. */
function policyFingerprint(policy: ProxyPolicy): string {
  return JSON.stringify([policy.source, policy.httpProxy, policy.httpsProxy, policy.noProxy])
}

/** Outbound routing service and Remote namespace for the Network settings page. */
export default class NetworkProxy extends TypertRemoteService {
  static Config = ConfigSchema

  private readonly environmentPolicy
  private readonly owner: Context
  private applied: Applied | undefined
  private installed: (() => Promise<void>) | undefined
  private fingerprint: string | undefined
  private checking = false
  private disposed = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private queue: Promise<void> = Promise.resolve()

  /**
   * @param ctx - owning Host context.
   * @param config - validated live configuration.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'networkProxy')
    this.owner = ctx
    this.environmentPolicy = resolveProxyPolicy(launchEnvironmentOf(ctx))
    ctx.inject(['settings'], (child) => {
      child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
    })
    ctx.on('loader/volatile-update', () => {
      this.schedule()
      void this.recheck().catch((error: unknown) => {
        ctx.logger.warn(`network-proxy: re-check after configuration change failed: ${String(error)}`)
      })
    })
    ctx.effect(() => async () => {
      this.disposed = true
      if (this.timer !== undefined) clearTimeout(this.timer)
      this.timer = undefined
      await this.queue.catch(() => undefined)
      const dispose = this.installed
      this.installed = undefined
      if (dispose !== undefined) await dispose()
    })
    this.schedule()
    void this.recheck().catch((error: unknown) => {
      ctx.logger.warn(`network-proxy: initial check failed: ${String(error)}`)
    })
  }

  /**
   * Current routing state for the Network page, without running a detection.
   * @returns the effective policy, detected surroundings, and issues.
   */
  @Remote
  status(): NetworkStatus {
    const mode = this.config.mode.get()
    const effectivePolicy = this.applied?.policy ?? this.environmentPolicy.policy
    const system = this.applied?.system
    const tun = this.applied?.tun
    return {
      mode,
      checking: this.checking,
      effective: { ...redactPolicy(effectivePolicy), source: effectivePolicy.source },
      system: this.systemView(system),
      environment: this.environmentView(),
      tun: {
        supported: tunDetectionSupported(),
        detected: tun?.detected ?? false,
        ...tun?.interface === undefined ? {} : { interface: tun.interface },
      },
      issues: this.applied?.issues ?? [],
    }
  }

  /**
   * Re-read the operating system and apply a policy change when the answer differs.
   * @returns the status after detection and any install complete.
   */
  @Remote
  async refresh(): Promise<NetworkStatus> {
    await this.recheck()
    return this.status()
  }

  /** Publish the operating-system reading in its redacted status fields. */
  private systemView(system: SystemProxyReading | undefined): NetworkSystemProxyView {
    return {
      supported: systemProxySupported(),
      detected: system?.httpProxy !== undefined || system?.httpsProxy !== undefined,
      ...system?.httpProxy === undefined ? {} : { httpProxy: redactProxyUrl(system.httpProxy) },
      ...system?.httpsProxy === undefined ? {} : { httpsProxy: redactProxyUrl(system.httpsProxy) },
      noProxy: system?.noProxy === undefined ? '' : mergeNoProxy(system.noProxy),
      unsupported: system?.unsupported ?? [],
    }
  }

  /** Publish the launch environment's resolved proxies. */
  private environmentView(): NetworkEnvironmentView {
    const policy = this.environmentPolicy.policy
    const detected = policy.httpProxy !== undefined || policy.httpsProxy !== undefined
    return {
      detected,
      ...policy.httpProxy === undefined ? {} : { httpProxy: redactProxyUrl(policy.httpProxy) },
      ...policy.httpsProxy === undefined ? {} : { httpsProxy: redactProxyUrl(policy.httpsProxy) },
    }
  }

  /** Re-arm the detection timer for the current mode and interval. */
  private schedule(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    if (this.disposed) return
    const mode = this.config.mode.get()
    const interval = this.config.detectIntervalMs.get()
    if (interval <= 0 || (mode !== 'auto' && mode !== 'system')) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.recheck()
        .catch(() => undefined)
        .finally(() => { this.schedule() })
    }, interval)
    this.timer.unref()
  }

  /** Serialize detection and installation so two answers never race. */
  private recheck(): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.disposed) return
      this.checking = true
      try {
        const settings = this.currentSettings()
        const [system, tun] = await Promise.all([readSystemProxy(), detectTunRoute()])
        if (this.isDisposed()) return
        const current = this.currentSettings()
        if (current.mode !== settings.mode || current.proxyUrl !== settings.proxyUrl
          || current.noProxy !== settings.noProxy || current.detectIntervalMs !== settings.detectIntervalMs) return
        const { policy, issues } = resolveNetworkPolicy({
          mode: settings.mode,
          proxyUrl: settings.proxyUrl,
          extraNoProxy: settings.noProxy,
          environmentPolicy: this.environmentPolicy.policy,
          environmentRejected: this.environmentPolicy.diagnostics.length > 0,
          system,
        })
        const next: Applied = { policy, system, tun, issues }
        await this.install(policy)
        this.applied = next
        this.owner.emit('network-proxy/changed')
      } finally {
        this.checking = false
      }
    }
    const next = this.queue.then(run, run)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /** Replace the installed policy only when its routing identity changed. */
  private async install(policy: ProxyPolicy): Promise<void> {
    const fingerprint = policyFingerprint(policy)
    if (fingerprint === this.fingerprint) return
    const dispose = this.installed
    this.installed = undefined
    this.fingerprint = undefined
    if (dispose !== undefined) await dispose()
    this.installed = await installProxyPolicy(policy)
    this.fingerprint = fingerprint
  }

  /** Whether the owning fiber has disposed; a method keeps an awaited mutation visible. */
  private isDisposed(): boolean {
    return this.disposed
  }

  /** Read the live configuration once, so detection works from one answer. */
  private currentSettings(): {
    readonly mode: NetworkMode
    readonly proxyUrl: string
    readonly noProxy: string
    readonly detectIntervalMs: number
  } {
    return {
      mode: this.config.mode.get(),
      proxyUrl: this.config.proxyUrl.get(),
      noProxy: this.config.noProxy.get(),
      detectIntervalMs: this.config.detectIntervalMs.get(),
    }
  }
}
