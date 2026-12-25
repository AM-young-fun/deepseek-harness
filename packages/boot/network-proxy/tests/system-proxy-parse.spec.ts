/** Platform command output parsing for the operating-system proxy readers. */

import { describe, expect, it } from 'vitest'
import {
  gsettingsProxyReading,
  isTunInterface,
  parseDefaultRouteInterface,
  parseGVariantString,
  parseGVariantStringArray,
  parseGVariantUint,
  parseProcNetRoute,
  parseScutilProxy,
  parseWindowsRegQuery,
} from '../src/system-proxy-parse.ts'

describe('parseScutilProxy', () => {
  it('reads HTTP and HTTPS endpoints, exceptions, and unsupported mechanisms', () => {
    const output = `<dictionary> {
  ExceptionsList : <array> {
    0 : 192.168.0.0/16
    1 : *.local
  }
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7890
  HTTPSProxy : 127.0.0.1
  ProxyAutoConfigEnable : 0
  SOCKSEnable : 1
  SOCKSPort : 7890
  SOCKSProxy : 127.0.0.1
}`
    expect(parseScutilProxy(output)).toEqual({
      httpProxy: 'http://127.0.0.1:7890',
      httpsProxy: 'http://127.0.0.1:7890',
      noProxy: '192.168.0.0/16,*.local',
      unsupported: ['socks'],
    })
  })

  it('reports PAC without inventing an endpoint when manual proxies are off', () => {
    const output = `<dictionary> {
  HTTPEnable : 0
  ProxyAutoConfigEnable : 1
  ProxyAutoConfigURLString : http://pac.example/proxy.pac
}`
    expect(parseScutilProxy(output)).toEqual({ unsupported: ['pac'] })
  })

  it('falls back from an absent HTTPS setting instead of fabricating a direct one', () => {
    const output = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 8080
  HTTPProxy : proxy.example
  HTTPSEnable : 0
}`
    expect(parseScutilProxy(output)).toEqual({ httpProxy: 'http://proxy.example:8080', unsupported: [] })
  })

  it('brackets an IPv6 proxy host', () => {
    const output = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : ::1
}`
    expect(parseScutilProxy(output)).toEqual({ httpProxy: 'http://[::1]:7890', unsupported: [] })
  })

  it('ignores an invalid port', () => {
    const output = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 0
  HTTPProxy : 127.0.0.1
}`
    expect(parseScutilProxy(output)).toEqual({ unsupported: [] })
  })
})

describe('parseWindowsRegQuery', () => {
  it('reads an enabled proxy, its bypass list, and drops unsupported local tokens', () => {
    const output = `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyOverride    REG_SZ    <local>;*.internal;192.168.*
    ProxyServer    REG_SZ    127.0.0.1:7890
`
    expect(parseWindowsRegQuery(output)).toEqual({
      httpProxy: 'http://127.0.0.1:7890',
      noProxy: '*.internal,192.168.*',
      unsupported: [],
    })
  })

  it('reads per-scheme endpoints', () => {
    const output = `    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=proxy.example:8080;https=proxy.example:8443
`
    expect(parseWindowsRegQuery(output)).toEqual({
      httpProxy: 'http://proxy.example:8080',
      httpsProxy: 'http://proxy.example:8443',
      unsupported: [],
    })
  })

  it('reports PAC while the proxy is disabled', () => {
    const output = `    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    socks=127.0.0.1:1080
    AutoConfigURL    REG_SZ    http://pac.example/proxy.pac
`
    expect(parseWindowsRegQuery(output)).toEqual({ unsupported: ['pac'] })
  })

  it('reports a SOCKS-only enabled proxy', () => {
    const output = `    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    socks=127.0.0.1:1080
`
    expect(parseWindowsRegQuery(output)).toEqual({ unsupported: ['socks'] })
  })

  it('uses the disabled proxy server only for its unsupported note', () => {
    const output = `    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    127.0.0.1:7890
`
    expect(parseWindowsRegQuery(output)).toEqual({ unsupported: [] })
  })
})

describe('GNOME proxy values', () => {
  it('reads manual HTTP and HTTPS endpoints and the ignore list', () => {
    expect(gsettingsProxyReading({
      mode: 'manual',
      httpHost: '127.0.0.1', httpPort: 7890,
      httpsHost: '127.0.0.1', httpsPort: 7891,
      ignoreHosts: ['localhost', '192.168.0.0/16'],
    })).toEqual({
      httpProxy: 'http://127.0.0.1:7890',
      httpsProxy: 'http://127.0.0.1:7891',
      noProxy: 'localhost,192.168.0.0/16',
      unsupported: [],
    })
  })

  it('reports automatic configuration as PAC', () => {
    expect(gsettingsProxyReading({ mode: 'auto' })).toEqual({ unsupported: ['pac'] })
  })

  it('reads nothing when the mode is none', () => {
    expect(gsettingsProxyReading({ mode: 'none' })).toEqual({ unsupported: [] })
  })

  it('parses GVariant string, integer, and array output', () => {
    expect(parseGVariantString("'manual'")).toBe('manual')
    expect(parseGVariantString('7890')).toBe('7890')
    expect(parseGVariantUint('7890')).toBe(7890)
    expect(parseGVariantUint('not-a-port')).toBeUndefined()
    expect(parseGVariantStringArray("['localhost', 'example.com']")).toEqual(['localhost', 'example.com'])
  })
})

describe('default-route parsers', () => {
  it('reads macOS route output', () => {
    expect(parseDefaultRouteInterface('   route to: default\n  interface: utun4\n')).toBe('utun4')
  })

  it('reads the IPv4 default route from /proc/net/route', () => {
    const content = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
en0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0
utun4\t00000000\t00000000\t0003\t0\t0\t0\t00000000\t0\t0\t0
`
    expect(parseProcNetRoute(content)).toBe('en0')
  })

  it('reads a later default route and recognizes TUN names', () => {
    const content = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
utun4\t00000000\t00000000\t0003\t0\t0\t0\t00000000\t0\t0\t0
`
    expect(parseProcNetRoute(content)).toBe('utun4')
    expect(isTunInterface('utun4')).toBe(true)
    expect(isTunInterface('tun0')).toBe(true)
    expect(isTunInterface('en0')).toBe(false)
  })
})
