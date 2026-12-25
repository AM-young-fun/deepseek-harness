/**
 * Client-safe status vocabulary of the Network settings page and its Host
 * Remote. Every proxy URL here is already redacted.
 * @module @deepseek-ai/dsh-network-proxy/types
 */

/** Routing preference the user selected. */
export type NetworkMode = 'auto' | 'system' | 'environment' | 'manual' | 'direct'

/** Which layer supplied the effective proxy. */
export type NetworkProxySource = 'env' | 'system' | 'manual' | 'direct' | 'none'

/** A condition the Network page should explain to the user. */
export type NetworkIssue =
  | 'system-pac-unsupported'
  | 'system-socks-unsupported'
  | 'manual-proxy-invalid'
  | 'environment-proxy-rejected'
  | 'system-proxy-rejected'

/** One effective routing answer, with credentials removed from both URLs. */
export interface NetworkProxyView {
  /** Proxy for HTTP destinations. */
  readonly httpProxy?: string
  /** Proxy for HTTPS destinations. */
  readonly httpsProxy?: string
  /** Bypass entries, including the loopback entries this package always adds. */
  readonly noProxy: string
}

/** What the operating system currently advertises, plus its unsupported mechanisms. */
export interface NetworkSystemProxyView extends NetworkProxyView {
  /** Whether this platform has a system proxy reader. */
  readonly supported: boolean
  /** Whether the system supplied at least one usable HTTP or HTTPS proxy. */
  readonly detected: boolean
  /** Mechanisms the operating system enables that this package cannot route. */
  readonly unsupported: readonly ('pac' | 'socks')[]
}

/** What the launch environment supplied. */
export interface NetworkEnvironmentView {
  /** Whether an HTTP or HTTPS proxy came from the launch environment. */
  readonly detected: boolean
  /** Environment HTTP proxy, redacted. */
  readonly httpProxy?: string
  /** Environment HTTPS proxy, redacted. */
  readonly httpsProxy?: string
}

/** The default route's interface. */
export interface NetworkTunView {
  /** Whether this platform exposes a default-route check. */
  readonly supported: boolean
  /** Whether the default route leaves through a TUN-like interface. */
  readonly detected: boolean
  /** Default-route interface name, when the platform exposes it. */
  readonly interface?: string
}

/** Current routing state shown by the Network settings page. */
export interface NetworkStatus {
  /** Selected mode. */
  readonly mode: NetworkMode
  /** Whether a detection currently runs. */
  readonly checking: boolean
  /** The policy the process routes by. */
  readonly effective: NetworkProxyView & {
    /** Layer that supplied the effective policy. */
    readonly source: NetworkProxySource
  }
  /** Operating-system proxy settings. */
  readonly system: NetworkSystemProxyView
  /** Launch-environment proxy settings. */
  readonly environment: NetworkEnvironmentView
  /** TUN routing state. */
  readonly tun: NetworkTunView
  /** Conditions the page explains. */
  readonly issues: readonly NetworkIssue[]
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * The effective outbound routing policy or the detected surroundings changed.
     * Clients re-read the Network status; the payload is absent.
     * @mode emit
     */
    'network-proxy/changed'(): void
  }
}
