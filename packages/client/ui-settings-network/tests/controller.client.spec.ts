import { describe, expect, it, vi } from 'vitest'
import type { NetworkStatus, SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import { stubConfigForm, type StubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { NetworkSectionController, type NetworkSettings } from '../src/client/section-controller.ts'

/** A complete status value with the given effective source. */
function status(overrides: Partial<NetworkStatus> = {}): NetworkStatus {
  return {
    mode: 'auto',
    checking: false,
    effective: { source: 'direct', noProxy: 'localhost,127.0.0.1,::1,[::1]' },
    system: { supported: true, detected: false, noProxy: '', unsupported: [] },
    environment: { detected: false },
    tun: { supported: true, detected: false },
    issues: [],
    ...overrides,
  }
}

/** Make the stub behave like a Host that accepts every write. */
function acceptWrites<T>(host: StubConfigForm<T>): void {
  const section = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().value as object })
  const layer = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().user as object })
  host.mutate.mockImplementation((ops: readonly SettingsPathOpView[]) => {
    const value = { ...section() }
    const user = { ...layer() }
    for (const op of ops) {
      const field = op.path[0]!
      if (op.op === 'set') {
        value[field] = op.value
        user[field] = op.value
      } else {
        Reflect.deleteProperty(user, field)
        value[field] = (host.scope.getSnapshot().base as Record<string, unknown> | undefined)?.[field]
      }
    }
    host.publish({ value: value as T, user })
    return Promise.resolve(true)
  })
  host.unset.mockImplementation((field: string) => {
    const user = Object.fromEntries(Object.entries(layer()).filter(([key]) => key !== field))
    const base = host.scope.getSnapshot().base as Record<string, unknown> | undefined
    host.publish({ value: { ...section(), [field]: base?.[field] } as T, user })
  })
}

describe('NetworkSectionController', () => {
  it('projects every field and saves edits in one write pass', async () => {
    const host = stubConfigForm<NetworkSettings>()
    acceptWrites(host)
    host.publish({
      status: 'ready',
      writable: true,
      value: { mode: 'auto', proxyUrl: '', noProxy: '', detectIntervalMs: 30_000 },
      base: { mode: 'auto', proxyUrl: '', noProxy: '', detectIntervalMs: 30_000 },
      user: {},
    })
    const controller = new NetworkSectionController(host.scope, {
      status: async () => status(),
      refresh: async () => status(),
    })
    const face = controller.inject()

    expect(face.hooks.network.getSnapshot()).toMatchObject({
      available: true,
      writable: true,
      dirty: false,
      mode: { text: 'auto', overridden: false },
      proxyUrl: { text: '', overridden: false },
      noProxy: { text: '', overridden: false },
      detectIntervalMs: { text: '30000', overridden: false },
    })

    face.edit('mode', 'manual')
    face.edit('proxyUrl', 'http://127.0.0.1:7890')
    face.edit('noProxy', 'intranet.example')
    face.edit('detectIntervalMs', '5000')
    expect(face.hooks.network.getSnapshot().dirty).toBe(true)

    face.save()
    await vi.waitFor(() => { expect(host.mutate).toHaveBeenCalledTimes(1) })
    expect(host.mutate.mock.calls[0]![0]).toEqual([
      { op: 'set', path: ['mode'], value: 'manual' },
      { op: 'set', path: ['proxyUrl'], value: 'http://127.0.0.1:7890' },
      { op: 'set', path: ['noProxy'], value: 'intranet.example' },
      { op: 'set', path: ['detectIntervalMs'], value: 5_000 },
    ])
    expect(face.hooks.network.getSnapshot().dirty).toBe(false)
  })

  it('rejects a mode text outside the accepted set', () => {
    const host = stubConfigForm<NetworkSettings>()
    host.publish({ status: 'ready', writable: true, value: { mode: 'auto' }, base: { mode: 'auto' }, user: {} })
    const controller = new NetworkSectionController(host.scope, {
      status: async () => status(),
      refresh: async () => status(),
    })
    const face = controller.inject()

    face.edit('mode', 'bogus')

    expect(face.hooks.network.getSnapshot()).toMatchObject({ dirty: true, invalid: true })
    expect(face.hooks.network.getSnapshot().mode).toMatchObject({ text: 'bogus', invalid: true })
  })

  it('loads the current route and reports a failed read', async () => {
    const host = stubConfigForm<NetworkSettings>()
    const statusRead = vi.fn().mockResolvedValueOnce(status()).mockRejectedValueOnce(new Error('offline'))
    const controller = new NetworkSectionController(host.scope, {
      status: statusRead,
      refresh: async () => status(),
    })
    const face = controller.inject()

    expect(face.hooks.status.getSnapshot()).toEqual({ kind: 'idle', busy: false })
    await controller.load()
    expect(face.hooks.status.getSnapshot()).toMatchObject({ kind: 'ready', busy: false })

    await controller.load()
    expect(face.hooks.status.getSnapshot()).toEqual({ kind: 'error', busy: false })
  })

  it('marks the route busy while refreshing and publishes the result', async () => {
    const host = stubConfigForm<NetworkSettings>()
    let settle: ((value: NetworkStatus) => void) | undefined
    const controller = new NetworkSectionController(host.scope, {
      status: async () => status(),
      refresh: () => new Promise<NetworkStatus>((resolve) => { settle = resolve }),
    })
    const face = controller.inject()
    await controller.load()

    const pending = controller.refreshStatus()
    expect(face.hooks.status.getSnapshot()).toMatchObject({ kind: 'ready', busy: true })

    settle?.(status({ mode: 'system', effective: { source: 'system', httpProxy: 'http://127.0.0.1:7890', noProxy: '' } }))
    await pending

    expect(face.hooks.status.getSnapshot()).toMatchObject({ kind: 'ready', busy: false })
    expect(face.hooks.status.getSnapshot()).toMatchObject({
      value: { mode: 'system', effective: { source: 'system' } },
    })
  })

  it('ignores answers that arrive after disposal', async () => {
    const host = stubConfigForm<NetworkSettings>()
    let settle: ((value: NetworkStatus) => void) | undefined
    const controller = new NetworkSectionController(host.scope, {
      status: () => new Promise<NetworkStatus>((resolve) => { settle = resolve }),
      refresh: async () => status(),
    })
    const face = controller.inject()
    const pending = controller.load()
    controller.dispose()
    settle?.(status())
    await pending

    expect(face.hooks.status.getSnapshot()).toEqual({ kind: 'loading', busy: false })
  })
})
