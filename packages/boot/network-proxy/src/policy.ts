/**
 * Turn the selected mode, the launch environment, and one operating-system
 * reading into the policy to install plus the conditions the page explains.
 * Pure so every mode's precedence can be tested without spawning a process.
 * @module @deepseek-ai/dsh-network-proxy/policy
 */

import { mergeNoProxy, resolveProxySetting, type ProxyPolicy } from '@deepseek-ai/dsh-http-proxy'
import type { SystemProxyReading } from './system-proxy-parse.ts'
import type { NetworkIssue, NetworkMode } from './types.ts'

/** Inputs to one policy resolution. */
export interface NetworkPolicyInput {
  /** Selected routing preference. */
  readonly mode: NetworkMode
  /** Manual proxy URL, used only in Manual mode. */
  readonly proxyUrl: string
  /** Bypass entries the user added, merged into every policy. */
  readonly extraNoProxy: string
  /** The policy resolved from the launch environment. */
  readonly environmentPolicy: ProxyPolicy
  /** Whether the launch environment named a proxy this package refused. */
  readonly environmentRejected: boolean
  /** The operating system's current proxy reading. */
  readonly system: SystemProxyReading
}

/** The policy to install and the conditions worth telling the user. */
export interface ResolvedNetworkPolicy {
  /** Effective policy. */
  readonly policy: ProxyPolicy
  /** Conditions the Network page explains. */
  readonly issues: readonly NetworkIssue[]
}

/** Explain a system mechanism only when no usable system proxy overrides it. */
function addUnsupported(
  system: SystemProxyReading,
  policy: ProxyPolicy,
  issues: Set<NetworkIssue>,
): void {
  if (policy.httpProxy !== undefined || policy.httpsProxy !== undefined) return
  if (system.unsupported.includes('pac')) issues.add('system-pac-unsupported')
  if (system.unsupported.includes('socks')) issues.add('system-socks-unsupported')
}

/**
 * Resolve the outbound policy for the selected mode.
 *
 * Automatic uses the launch environment when it supplies a proxy, otherwise the
 * operating system; when neither supplies one, a TUN route can carry traffic
 * without an application-level proxy. Every mode still merges the user's own
 * bypass entries and adds loopback.
 *
 * @param input - mode, environment, system reading, and user additions.
 * @returns the policy to install and the issues to display.
 */
export function resolveNetworkPolicy(input: NetworkPolicyInput): ResolvedNetworkPolicy {
  const { mode, proxyUrl, extraNoProxy, environmentPolicy, environmentRejected, system } = input
  const issues = new Set<NetworkIssue>()
  const withExtra = (policy: ProxyPolicy): ProxyPolicy => ({
    ...policy,
    noProxy: mergeNoProxy(policy.noProxy, extraNoProxy),
  })
  if (mode === 'direct') {
    return { policy: { noProxy: mergeNoProxy(extraNoProxy), source: 'direct' }, issues: [] }
  }
  if (mode === 'manual') {
    const resolved = resolveProxySetting({
      httpProxy: proxyUrl.trim(),
      httpsProxy: proxyUrl.trim(),
      noProxy: extraNoProxy,
      origin: 'proxyUrl',
      source: 'manual',
    })
    if (resolved.diagnostics.length > 0) issues.add('manual-proxy-invalid')
    return { policy: resolved.policy, issues: [...issues] }
  }
  if (mode === 'environment') {
    if (environmentRejected) issues.add('environment-proxy-rejected')
    return { policy: withExtra(environmentPolicy), issues: [...issues] }
  }
  const systemPolicy = resolveProxySetting({
    ...system.httpProxy === undefined ? {} : { httpProxy: system.httpProxy },
    ...system.httpsProxy === undefined ? {} : { httpsProxy: system.httpsProxy },
    noProxy: mergeNoProxy(system.noProxy, extraNoProxy),
    origin: 'system proxy',
    source: 'system',
  })
  if (mode === 'system') {
    if (systemPolicy.diagnostics.length > 0) issues.add('system-proxy-rejected')
    addUnsupported(system, systemPolicy.policy, issues)
    return { policy: systemPolicy.policy, issues: [...issues] }
  }
  if (environmentRejected) issues.add('environment-proxy-rejected')
  if (environmentPolicy.httpProxy !== undefined || environmentPolicy.httpsProxy !== undefined) {
    return { policy: withExtra(environmentPolicy), issues: [...issues] }
  }
  if (systemPolicy.diagnostics.length > 0) issues.add('system-proxy-rejected')
  addUnsupported(system, systemPolicy.policy, issues)
  if (systemPolicy.policy.httpProxy !== undefined || systemPolicy.policy.httpsProxy !== undefined) {
    return { policy: systemPolicy.policy, issues: [...issues] }
  }
  return { policy: { noProxy: mergeNoProxy(extraNoProxy), source: 'none' }, issues: [...issues] }
}
