/** Mode precedence and issues of the pure network policy resolution. */

import { describe, expect, it } from 'vitest'
import { resolveProxyPolicy } from '@deepseek-ai/dsh-http-proxy'
import { resolveNetworkPolicy } from '../src/policy.ts'
import type { SystemProxyReading } from '../src/system-proxy-parse.ts'

const ENV_PROXY = 'http://127.0.0.1:7890'
const SYSTEM_PROXY = 'http://127.0.0.1:7891'
const ENV_BOTH = { HTTP_PROXY: ENV_PROXY, HTTPS_PROXY: ENV_PROXY }

/** An environment carrying one named variable. */
function env(values: Record<string, string>): { get(name: string): { value: string } | undefined } {
  return { get: (name) => {
    const value = values[name]
    return value === undefined ? undefined : { value }
  } }
}

/** Resolve one case with a launch environment and optional system reading. */
function resolve(
  mode: 'auto' | 'system' | 'environment' | 'manual' | 'direct',
  values: Record<string, string>,
  system: SystemProxyReading = { unsupported: [] },
  proxyUrl = '',
  extraNoProxy = '',
) {
  const environment = resolveProxyPolicy(env(values))
  return {
    environment,
    result: resolveNetworkPolicy({
      mode,
      proxyUrl,
      extraNoProxy,
      environmentPolicy: environment.policy,
      environmentRejected: environment.diagnostics.length > 0,
      system,
    }),
  }
}

describe('resolveNetworkPolicy', () => {
  it('prefers the launch environment in Automatic mode', () => {
    const { result } = resolve('auto', ENV_BOTH, { httpProxy: SYSTEM_PROXY, unsupported: [] })
    expect(result.policy).toEqual({
      httpProxy: ENV_PROXY,
      httpsProxy: ENV_PROXY,
      noProxy: 'localhost,127.0.0.1,::1,[::1]',
      source: 'env',
    })
    expect(result.issues).toEqual([])
  })

  it('uses the system proxy in Automatic mode when the environment supplies none', () => {
    const { result } = resolve('auto', {}, { httpProxy: SYSTEM_PROXY, unsupported: ['socks'] })
    expect(result.policy).toEqual({
      httpProxy: SYSTEM_PROXY,
      httpsProxy: SYSTEM_PROXY,
      noProxy: 'localhost,127.0.0.1,::1,[::1]',
      source: 'system',
    })
    expect(result.issues).toEqual([])
  })

  it('stays an unmanaged direct policy when neither source supplies a proxy', () => {
    const { result } = resolve('auto', {})
    expect(result.policy).toEqual({ noProxy: 'localhost,127.0.0.1,::1,[::1]', source: 'none' })
  })

  it('ignores the launch environment in System mode', () => {
    const { result } = resolve('system', ENV_BOTH, { httpProxy: SYSTEM_PROXY, unsupported: [] })
    expect(result.policy.source).toBe('system')
    expect(result.policy.httpProxy).toBe(SYSTEM_PROXY)
  })

  it('ignores the system proxy in Environment mode', () => {
    const { result } = resolve('environment', ENV_BOTH, { httpProxy: SYSTEM_PROXY, unsupported: [] })
    expect(result.policy.source).toBe('env')
    expect(result.policy.httpProxy).toBe(ENV_PROXY)
  })

  it('uses the manual URL for both schemes and merges the bypass lists', () => {
    const { result } = resolve('manual', ENV_BOTH, { unsupported: [] }, 'http://127.0.0.1:8080', 'intranet.example')
    expect(result.policy).toEqual({
      httpProxy: 'http://127.0.0.1:8080',
      httpsProxy: 'http://127.0.0.1:8080',
      noProxy: 'intranet.example,localhost,127.0.0.1,::1,[::1]',
      source: 'manual',
    })
    expect(result.issues).toEqual([])
  })

  it('reports an unusable manual URL and leaves both schemes direct', () => {
    const { result } = resolve('manual', {}, { unsupported: [] }, 'socks5://127.0.0.1:1080')
    expect(result.policy).toEqual({ noProxy: 'localhost,127.0.0.1,::1,[::1]', source: 'manual' })
    expect(result.issues).toEqual(['manual-proxy-invalid'])
  })

  it('clears every proxy in Direct mode', () => {
    const { result } = resolve('direct', ENV_BOTH, { httpProxy: SYSTEM_PROXY, unsupported: [] })
    expect(result.policy).toEqual({ noProxy: 'localhost,127.0.0.1,::1,[::1]', source: 'direct' })
  })

  it('reports an unsupported system mechanism only when it leaves no usable endpoint', () => {
    expect(resolve('system', {}, { unsupported: ['pac'] }).result.issues).toEqual(['system-pac-unsupported'])
    expect(resolve('system', {}, { unsupported: ['socks'] }).result.issues).toEqual(['system-socks-unsupported'])
    expect(resolve('system', {}, { httpProxy: SYSTEM_PROXY, unsupported: ['pac', 'socks'] }).result.issues).toEqual([])
  })

  it('reports a rejected environment proxy in Automatic and Environment modes', () => {
    const rejected = { HTTPS_PROXY: 'socks5://127.0.0.1:1080' }
    expect(resolve('environment', rejected).result.issues).toEqual(['environment-proxy-rejected'])
    expect(resolve('auto', rejected).result.issues).toEqual(['environment-proxy-rejected'])
    expect(resolve('direct', rejected).result.issues).toEqual([])
  })
})
