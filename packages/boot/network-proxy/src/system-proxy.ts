/**
 * Operating-system proxy reads and default-route inspection. Every command is
 * best-effort: an unavailable tool or an unreadable file produces an empty
 * reading rather than failing plugin startup.
 * @module @deepseek-ai/dsh-network-proxy/system-proxy
 */

import { execFile } from 'node:child_process'
import { readFile as readFileDefault } from 'node:fs/promises'
import {
  EMPTY_SYSTEM_PROXY,
  gsettingsProxyReading,
  isTunInterface,
  parseDefaultRouteInterface,
  parseGVariantString,
  parseGVariantStringArray,
  parseGVariantUint,
  parseProcNetRoute,
  parseScutilProxy,
  parseWindowsRegQuery,
  type SystemProxyReading,
} from './system-proxy-parse.ts'

/** Host operations the detector uses; tests replace them to simulate a platform. */
export interface SystemProxyDeps {
  /** Platform to read for. Defaults to this process's platform. */
  readonly platform?: NodeJS.Platform
  /** Run one command and return trimmed stdout, or `undefined` on failure. */
  readonly run?: (file: string, args: readonly string[]) => Promise<string | undefined>
  /** Read one UTF-8 file, or `undefined` on failure. */
  readonly readFile?: (path: string) => Promise<string | undefined>
}

/** Default-route interface information. */
export interface TunStatus {
  /** Whether the IPv4 default route leaves through a TUN-like interface. */
  readonly detected: boolean
  /** The default-route interface name when the platform exposes it. */
  readonly interface?: string
}

/** Run one command with a bounded buffer and no shell, returning `undefined` on any failure. */
function runCommand(file: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(file, [...args], {
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout) => {
      resolve(error === null ? stdout.trim() : undefined)
    })
  })
}

/** Read one UTF-8 file, returning `undefined` on any failure. */
async function readFileBestEffort(path: string): Promise<string | undefined> {
  try {
    return await readFileDefault(path, 'utf8')
  } catch {
    return undefined
  }
}

/** Read the GNOME proxy schema through `gsettings`. */
async function readGsettingsProxy(run: NonNullable<SystemProxyDeps['run']>): Promise<SystemProxyReading> {
  const modeRaw = await run('gsettings', ['get', 'org.gnome.system.proxy', 'mode'])
  if (modeRaw === undefined) return EMPTY_SYSTEM_PROXY
  const mode = parseGVariantString(modeRaw)
  const [httpHost, httpPort, httpsHost, httpsPort, ignoreHosts] = await Promise.all([
    run('gsettings', ['get', 'org.gnome.system.proxy.http', 'host']),
    run('gsettings', ['get', 'org.gnome.system.proxy.http', 'port']),
    run('gsettings', ['get', 'org.gnome.system.proxy.https', 'host']),
    run('gsettings', ['get', 'org.gnome.system.proxy.https', 'port']),
    run('gsettings', ['get', 'org.gnome.system.proxy', 'ignore-hosts']),
  ])
  return gsettingsProxyReading({
    ...mode === undefined ? {} : { mode },
    ...httpHost === undefined ? {} : { httpHost: parseGVariantString(httpHost) },
    ...httpPort === undefined ? {} : { httpPort: parseGVariantUint(httpPort) },
    ...httpsHost === undefined ? {} : { httpsHost: parseGVariantString(httpsHost) },
    ...httpsPort === undefined ? {} : { httpsPort: parseGVariantUint(httpsPort) },
    ...ignoreHosts === undefined ? {} : { ignoreHosts: parseGVariantStringArray(ignoreHosts) },
  })
}

/**
 * Read the operating system's current proxy settings.
 *
 * @param deps - optional platform and process operations for tests.
 * @returns the proxy endpoints, bypass list, and unsupported mechanisms found.
 */
export async function readSystemProxy(deps: SystemProxyDeps = {}): Promise<SystemProxyReading> {
  const platform = deps.platform ?? process.platform
  const run = deps.run ?? runCommand
  if (platform === 'darwin') {
    const output = await run('scutil', ['--proxy'])
    return output === undefined ? EMPTY_SYSTEM_PROXY : parseScutilProxy(output)
  }
  if (platform === 'win32') {
    const output = await run('reg', [
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    ])
    return output === undefined ? EMPTY_SYSTEM_PROXY : parseWindowsRegQuery(output)
  }
  if (platform === 'linux') return await readGsettingsProxy(run)
  return EMPTY_SYSTEM_PROXY
}

/**
 * Whether this package knows how to read the platform's system proxy settings.
 *
 * @param platform - platform to test. Defaults to this process's platform.
 * @returns true for macOS, Windows, and the GNOME proxy schema on Linux.
 */
export function systemProxySupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'win32' || platform === 'linux'
}

/**
 * Whether this package knows how to inspect the platform's default route.
 *
 * @param platform - platform to test. Defaults to this process's platform.
 * @returns true for macOS and Linux.
 */
export function tunDetectionSupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'linux'
}

/**
 * Inspect the default route for a TUN-like interface.
 *
 * TUN mode routes traffic below the application, so DSH needs no proxy URL for it.
 * This check only reports what the UI can show; routing never depends on it.
 *
 * @param deps - optional platform and process operations for tests.
 * @returns whether the default route currently uses a TUN interface.
 */
export async function detectTunRoute(deps: SystemProxyDeps = {}): Promise<TunStatus> {
  const platform = deps.platform ?? process.platform
  const run = deps.run ?? runCommand
  const read = deps.readFile ?? readFileBestEffort
  if (platform === 'darwin') {
    const output = await run('route', ['-n', 'get', 'default'])
    const iface = output === undefined ? undefined : parseDefaultRouteInterface(output)
    return {
      detected: iface !== undefined && isTunInterface(iface),
      ...iface === undefined ? {} : { interface: iface },
    }
  }
  if (platform === 'linux') {
    const content = await read('/proc/net/route')
    const iface = content === undefined ? undefined : parseProcNetRoute(content)
    return {
      detected: iface !== undefined && isTunInterface(iface),
      ...iface === undefined ? {} : { interface: iface },
    }
  }
  return { detected: false }
}
