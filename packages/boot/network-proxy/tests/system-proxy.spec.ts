/** Platform dispatch and best-effort behavior of the operating-system readers. */

import { describe, expect, it } from 'vitest'
import { detectTunRoute, readSystemProxy, systemProxySupported, tunDetectionSupported } from '../src/system-proxy.ts'

const scutil = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : 127.0.0.1
}`

describe('readSystemProxy', () => {
  it('uses scutil on macOS', async () => {
    const calls: string[] = []
    const reading = await readSystemProxy({
      platform: 'darwin',
      run: async (file, args) => {
        calls.push(`${file} ${args.join(' ')}`)
        return scutil
      },
    })
    expect(reading.httpProxy).toBe('http://127.0.0.1:7890')
    expect(calls).toEqual(['scutil --proxy'])
  })

  it('uses the Internet Settings registry key on Windows', async () => {
    const reading = await readSystemProxy({
      platform: 'win32',
      run: async () => '    ProxyEnable    REG_DWORD    0x1\n    ProxyServer    REG_SZ    127.0.0.1:7890\n',
    })
    expect(reading.httpProxy).toBe('http://127.0.0.1:7890')
  })

  it('reads the GNOME schema on Linux', async () => {
    const values = new Map([
      ['org.gnome.system.proxy mode', "'manual'"],
      ['org.gnome.system.proxy.http host', "'127.0.0.1'"],
      ['org.gnome.system.proxy.http port', '7890'],
      ['org.gnome.system.proxy.https host', "''"],
      ['org.gnome.system.proxy.https port', '0'],
      ['org.gnome.system.proxy ignore-hosts', "['localhost']"],
    ])
    const reading = await readSystemProxy({
      platform: 'linux',
      run: async (file, args) => {
        expect(file).toBe('gsettings')
        expect(args[0]).toBe('get')
        return values.get(args.slice(1, 3).join(' '))
      },
    })
    expect(reading).toEqual({
      httpProxy: 'http://127.0.0.1:7890',
      noProxy: 'localhost',
      unsupported: [],
    })
  })

  it('returns an empty reading when the platform command cannot run', async () => {
    const reading = await readSystemProxy({ platform: 'darwin', run: async () => undefined })
    expect(reading).toEqual({ unsupported: [] })
  })

  it('reports no reading on an unsupported platform', async () => {
    const reading = await readSystemProxy({ platform: 'freebsd', run: async () => scutil })
    expect(reading).toEqual({ unsupported: [] })
    expect(systemProxySupported('freebsd')).toBe(false)
    expect(systemProxySupported('darwin')).toBe(true)
  })
})

describe('detectTunRoute', () => {
  it('detects a macOS default route through utun', async () => {
    const tun = await detectTunRoute({
      platform: 'darwin',
      run: async () => '   route to: default\n  interface: utun4\n',
    })
    expect(tun).toEqual({ detected: true, interface: 'utun4' })
  })

  it('reports a non-TUN macOS default route', async () => {
    const tun = await detectTunRoute({
      platform: 'darwin',
      run: async () => '   route to: default\n  interface: en0\n',
    })
    expect(tun).toEqual({ detected: false, interface: 'en0' })
  })

  it('reads the Linux default route file', async () => {
    const tun = await detectTunRoute({
      platform: 'linux',
      readFile: async (path) => {
        expect(path).toBe('/proc/net/route')
        return 'Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\ntun0\t00000000\t00000000\t0003\t0\t0\t0\t00000000\t0\t0\t0\n'
      },
    })
    expect(tun).toEqual({ detected: true, interface: 'tun0' })
  })

  it('reports no TUN route on an unsupported platform', async () => {
    expect(await detectTunRoute({ platform: 'win32' })).toEqual({ detected: false })
    expect(tunDetectionSupported('win32')).toBe(false)
    expect(tunDetectionSupported('linux')).toBe(true)
  })
})
