/**
 * Pure parsers for the operating system's proxy settings and default-route output.
 * Keeping the command output parsing separate from process spawning makes every
 * platform's accepted spelling testable without that platform.
 * @module @deepseek-ai/dsh-network-proxy/system-proxy-parse
 */

/** One system proxy mechanism this package cannot route. */
export type UnsupportedSystemProxy = 'pac' | 'socks'

/** Proxy settings read from the operating system, before url validation. */
export interface SystemProxyReading {
  /** HTTP proxy as an `http://host:port` URL. */
  readonly httpProxy?: string
  /** HTTPS proxy as an `http://host:port` URL. */
  readonly httpsProxy?: string
  /** Bypass entries the operating system supplied. */
  readonly noProxy?: string
  /** Mechanisms the operating system enables that this package does not support. */
  readonly unsupported: readonly UnsupportedSystemProxy[]
}

/** A reading that found no configured proxy. */
export const EMPTY_SYSTEM_PROXY: SystemProxyReading = { unsupported: [] }

/**
 * Turn a host and port into the HTTP proxy URL the dispatcher accepts. The proxy
 * transport is HTTP even for the HTTPS setting: that setting names the proxy used
 * for HTTPS destinations, not a TLS connection to the proxy itself.
 *
 * @param host - hostname or IP, possibly bracketed or carrying a scheme.
 * @param port - port number as text or a number.
 * @returns the proxy URL, or `undefined` when the pair is unusable.
 */
function proxyUrl(host: string | undefined, port: string | number | undefined): string | undefined {
  const rawHost = (host ?? '').trim().replace(/^https?:\/\//i, '').replace(/^\[|\]$/g, '')
  if (rawHost === '' || rawHost.includes('/')) return undefined
  const number = Number(port)
  if (!Number.isInteger(number) || number < 1 || number > 65535) return undefined
  const authority = rawHost.includes(':') ? `[${rawHost}]` : rawHost
  const candidate = `http://${authority}:${String(number)}`
  const parsed = URL.parse(candidate)
  return parsed === null || parsed.protocol !== 'http:' ? undefined : candidate
}

/** Split `host:port`, accepting a bracketed IPv6 host. */
function splitHostPort(endpoint: string): { host: string; port: string } | undefined {
  const trimmed = endpoint.trim()
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']')
    if (close === -1 || trimmed[close + 1] !== ':') return undefined
    return { host: trimmed.slice(1, close), port: trimmed.slice(close + 2) }
  }
  const colon = trimmed.lastIndexOf(':')
  if (colon <= 0) return undefined
  return { host: trimmed.slice(0, colon), port: trimmed.slice(colon + 1) }
}

/**
 * Read the value lines `scutil --proxy` prints. A key's value is everything
 * after its colon on the same line.
 */
function scutilValue(output: string, key: string): string | undefined {
  return new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'm').exec(output)?.[1]
}

/** Read the proxy exception array `scutil --proxy` prints. */
function scutilExceptions(output: string): string | undefined {
  const block = /ExceptionsList\s*:\s*<array>\s*\{([\s\S]*?)\}/.exec(output)?.[1]
  if (block === undefined) return undefined
  const entries = [...block.matchAll(/\d+\s*:\s*([^\r\n]+)/g)]
    .map(match => match[1])
    .filter((entry): entry is string => entry !== undefined)
    .map(entry => entry.trim())
    .filter(entry => entry !== '')
  return entries.length === 0 ? undefined : entries.join(',')
}

/**
 * Parse the output of `scutil --proxy`.
 *
 * @param output - the command's standard output.
 * @returns the HTTP and HTTPS proxy, the exception list, and unsupported mechanisms.
 */
export function parseScutilProxy(output: string): SystemProxyReading {
  const httpProxy = scutilValue(output, 'HTTPEnable') === '1'
    ? proxyUrl(scutilValue(output, 'HTTPProxy'), scutilValue(output, 'HTTPPort'))
    : undefined
  const httpsProxy = scutilValue(output, 'HTTPSEnable') === '1'
    ? proxyUrl(scutilValue(output, 'HTTPSProxy'), scutilValue(output, 'HTTPSPort'))
    : undefined
  const unsupported: UnsupportedSystemProxy[] = []
  if (scutilValue(output, 'ProxyAutoConfigEnable') === '1'
    || scutilValue(output, 'ProxyAutoDiscoveryEnable') === '1') unsupported.push('pac')
  if (scutilValue(output, 'SOCKSEnable') === '1') unsupported.push('socks')
  const noProxy = scutilExceptions(output)
  return {
    ...httpProxy === undefined ? {} : { httpProxy },
    ...httpsProxy === undefined ? {} : { httpsProxy },
    ...noProxy === undefined ? {} : { noProxy },
    unsupported,
  }
}

/** Values printed by `reg query` for one key. */
function registryValues(output: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\S+)\s+REG_\w+\s+(.*\S)\s*$/.exec(line)
    if (match !== null && match[1] !== undefined && match[2] !== undefined) values.set(match[1], match[2])
  }
  return values
}

/** Interpret one endpoint the Windows proxy server value supplies. */
function windowsEndpoint(
  endpoint: string,
  unsupported: Set<UnsupportedSystemProxy>,
): string | undefined {
  const trimmed = endpoint.trim()
  if (trimmed === '') return undefined
  if (trimmed.includes('://')) {
    const parsed = URL.parse(trimmed)
    if (parsed === null) return undefined
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href
    if (parsed.protocol.startsWith('socks')) unsupported.add('socks')
    return undefined
  }
  const pair = splitHostPort(trimmed)
  return pair === undefined ? undefined : proxyUrl(pair.host, pair.port)
}

/** Read the Windows `ProxyServer` value: one endpoint or `scheme=endpoint;…` pairs. */
function windowsProxyServer(
  value: string,
  unsupported: Set<UnsupportedSystemProxy>,
): { httpProxy?: string; httpsProxy?: string } {
  const parts = value.includes('=') ? value.split(';') : [value]
  let httpProxy: string | undefined
  let httpsProxy: string | undefined
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed === '') continue
    const equals = trimmed.indexOf('=')
    const scheme = equals === -1 ? 'http' : trimmed.slice(0, equals).trim().toLowerCase()
    const endpoint = equals === -1 ? trimmed : trimmed.slice(equals + 1)
    if (scheme.startsWith('socks')) {
      unsupported.add('socks')
      continue
    }
    if (scheme !== 'http' && scheme !== 'https') continue
    const url = windowsEndpoint(endpoint, unsupported)
    if (url === undefined) continue
    if (scheme === 'http') httpProxy = url
    else httpsProxy = url
  }
  return {
    ...httpProxy === undefined ? {} : { httpProxy },
    ...httpsProxy === undefined ? {} : { httpsProxy },
  }
}

/**
 * Parse the output of `reg query` for the current user's Internet Settings key.
 *
 * @param output - the command's standard output.
 * @returns the enabled proxy endpoints, the bypass list, and unsupported mechanisms.
 */
export function parseWindowsRegQuery(output: string): SystemProxyReading {
  const values = registryValues(output)
  const unsupported = new Set<UnsupportedSystemProxy>()
  const autoConfig = values.get('AutoConfigURL')?.trim() ?? ''
  if (autoConfig !== '') unsupported.add('pac')
  const enabled = values.get('ProxyEnable')?.trim().toLowerCase() === '0x1'
  const server = enabled ? values.get('ProxyServer')?.trim() ?? '' : ''
  const endpoints = server === '' ? {} : windowsProxyServer(server, unsupported)
  const override = values.get('ProxyOverride')?.trim() ?? ''
  const entries = override.split(';').map(entry => entry.trim())
    .filter(entry => entry !== '' && entry !== '<local>' && entry !== '<-loopback>')
  return {
    ...endpoints,
    ...entries.length === 0 ? {} : { noProxy: entries.join(',') },
    unsupported: [...unsupported],
  }
}

/**
 * Read one GVariant string as `gsettings` prints it, removing the surrounding quotes.
 *
 * @param output - the command's standard output.
 * @returns the unquoted value, or `undefined` when the output is not a string.
 */
export function parseGVariantString(output: string): string | undefined {
  const trimmed = output.trim()
  if (trimmed === '') return undefined
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1).replace(/\\(['"\\])/g, '$1')
  }
  return trimmed
}

/**
 * Read one GVariant integer as `gsettings` prints it.
 *
 * @param output - the command's standard output.
 * @returns the integer, or `undefined` when it is not a valid port-sized value.
 */
export function parseGVariantUint(output: string): number | undefined {
  const value = Number(output.trim())
  return Number.isInteger(value) && value >= 0 && value <= 65535 ? value : undefined
}

/**
 * Read one GVariant string array as `gsettings` prints it.
 *
 * @param output - the command's standard output.
 * @returns the strings in the array, in order.
 */
export function parseGVariantStringArray(output: string): string[] {
  return [...output.matchAll(/'([^']*)'/g)]
    .map(match => match[1])
    .filter((value): value is string => value !== undefined)
    .map(value => value.replace(/\\(['"\\])/g, '$1'))
}

/** Inputs from the GNOME proxy schema. */
export interface GsettingsProxyValues {
  /** `org.gnome.system.proxy mode`: `none`, `manual`, or `auto`. */
  readonly mode?: string | undefined
  /** HTTP proxy host. */
  readonly httpHost?: string | undefined
  /** HTTP proxy port. */
  readonly httpPort?: number | undefined
  /** HTTPS proxy host. */
  readonly httpsHost?: string | undefined
  /** HTTPS proxy port. */
  readonly httpsPort?: number | undefined
  /** `org.gnome.system.proxy ignore-hosts` entries. */
  readonly ignoreHosts?: readonly string[] | undefined
}

/**
 * Build a reading from the GNOME proxy schema values.
 *
 * @param values - the schema values that could be read.
 * @returns the proxy endpoints, bypass list, and unsupported mechanisms.
 */
export function gsettingsProxyReading(values: GsettingsProxyValues): SystemProxyReading {
  if (values.mode !== 'manual') {
    return { unsupported: values.mode === 'auto' ? ['pac'] : [] }
  }
  const httpProxy = proxyUrl(values.httpHost, values.httpPort)
  const httpsProxy = proxyUrl(values.httpsHost, values.httpsPort)
  const ignore = (values.ignoreHosts ?? []).filter(entry => entry !== '')
  return {
    ...httpProxy === undefined ? {} : { httpProxy },
    ...httpsProxy === undefined ? {} : { httpsProxy },
    ...ignore.length === 0 ? {} : { noProxy: ignore.join(',') },
    unsupported: [],
  }
}

/**
 * Read the interface of the macOS default route from `route -n get default`.
 *
 * @param output - the command's standard output.
 * @returns the interface name, or `undefined` when the route is absent.
 */
export function parseDefaultRouteInterface(output: string): string | undefined {
  return /^\s*interface:\s*(\S+)\s*$/m.exec(output)?.[1]
}

/**
 * Read the interface of the IPv4 default route from `/proc/net/route`.
 *
 * @param content - the proc file's content.
 * @returns the interface name, or `undefined` when no default route exists.
 */
export function parseProcNetRoute(content: string): string | undefined {
  const [header, ...rows] = content.trim().split(/\r?\n/)
  if (header === undefined) return undefined
  const columns = header.trim().split(/\s+/)
  const ifaceIndex = columns.indexOf('Iface')
  const destinationIndex = columns.indexOf('Destination')
  const maskIndex = columns.indexOf('Mask')
  if (ifaceIndex === -1 || destinationIndex === -1 || maskIndex === -1) return undefined
  for (const row of rows) {
    const fields = row.trim().split(/\s+/)
    if (fields[destinationIndex] === '00000000' && fields[maskIndex] === '00000000') {
      return fields[ifaceIndex]
    }
  }
  return undefined
}

/**
 * Whether an interface name is a TUN device. macOS names them `utunN`; Linux
 * commonly names them `tunN`. This is a status hint, not a routing decision.
 *
 * @param name - a default-route interface name.
 * @returns true for a TUN-looking interface name.
 */
export function isTunInterface(name: string): boolean {
  return /^(?:utun|tun|tap)\d*$/i.test(name)
}
