/** What the browser half registers, when it unregisters, and that it reads the route status. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RemoteError, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { NetworkStatus } from '@deepseek-ai/dsh-api-remotes/client'
import { apply, inject, NS } from '../src/client/index.ts'
import type { NetworkSectionFace } from '../src/client/index.ts'
import { apply as hostApply } from '../src/index.ts'

/** One Host view of a served namespace. */
function view(ns: string, revision = 0) {
  return {
    ns,
    schema: {},
    value: { mode: 'auto', proxyUrl: '', noProxy: '', detectIntervalMs: 30_000 },
    applies: 'live',
    secrets: [],
    revision,
  }
}

const STATUS: NetworkStatus = {
  mode: 'auto',
  checking: false,
  effective: { source: 'direct', noProxy: 'localhost,127.0.0.1,::1,[::1]' },
  system: { supported: true, detected: false, noProxy: '', unsupported: [] },
  environment: { detected: false },
  tun: { supported: true, detected: false },
  issues: [],
}

/**
 * @param served - namespaces the Host describes; omitted answers a failed read,
 * which leaves the page nothing to register for.
 */
async function bench(served?: string[]) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const describeSettings = vi.fn(() => Promise.resolve(served === undefined
    ? { ok: false, error: new RemoteError('gateway/internal', 'no provider', {}) }
    : { ok: true, value: { writable: true, hasDocument: true, namespaces: served.map(ns => view(ns)) } }))
  const status = vi.fn(() => Promise.resolve({ ok: true, value: STATUS }))
  const refresh = vi.fn(() => Promise.resolve({ ok: true, value: STATUS }))
  const remote = new TestRemote(ctx, { settings: { describe: describeSettings }, networkProxy: { status, refresh } })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  return { ctx, slots: ctx.get('slots') as SlotRegistry, describeSettings, remote, status, refresh }
}

/** The Settings section slot, as the settings shell declares it. */
function declareRoot(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-network apply', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote:networkProxy', 'configForms'])
  })

  it('registers the Network section while the Host serves the namespace', async () => {
    const { ctx, slots, status } = await bench(['network-proxy'])
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    await vi.waitFor(() => { expect(slots.entries('settings.section')).toHaveLength(1) })
    const entry = slots.entries('settings.section')[0]!
    expect(entry.options).toMatchObject({ id: 'network', order: 15 })
    expect(resolveSlotLabel(entry.options.label)).toBe('网络')
    expect(entry.locale).toBe(NS)
    const face = (entry.inject as () => Pick<NetworkSectionFace, 'hooks'>)()
    expect(Object.keys(face.hooks)).toEqual(['network', 'status'])
    expect(face.hooks.network.getSnapshot()).toMatchObject({ available: false, mode: { text: 'auto' } })
    expect(status).not.toHaveBeenCalled()
    expect(face.hooks.status.getSnapshot()).toEqual({ kind: 'idle', busy: false })
  })

  it('registers nothing while the namespace is not served, and follows the Host when that changes', async () => {
    const { ctx, slots, describeSettings, remote } = await bench(['agent-loop'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })
    expect(slots.entries('settings.section')).toHaveLength(0)

    describeSettings.mockResolvedValue({
      ok: true, value: { writable: true, hasDocument: true, namespaces: [view('network-proxy', 1)] },
    })
    remote.emit('settings/document-updated', ['network-proxy', 1])
    await vi.waitFor(() => { expect(slots.entries('settings.section')).toHaveLength(1) })

    describeSettings.mockResolvedValue({ ok: true, value: { writable: true, hasDocument: true, namespaces: [] } })
    remote.emit('settings/document-updated', ['network-proxy', 2])
    await vi.waitFor(() => { expect(slots.entries('settings.section')).toHaveLength(0) })
  })

  it('re-reads the route on a Host change notification', async () => {
    const { ctx, status, remote } = await bench(['network-proxy'])
    declareRoot(ctx.get('slots') as SlotRegistry)
    await ctx.plugin({ inject: [...inject], apply }).await()
    const entry = (ctx.get('slots') as SlotRegistry).entries('settings.section')[0]!
    const face = (entry.inject as () => Pick<NetworkSectionFace, 'hooks' | 'ensureStatus'>)()
    face.ensureStatus()
    await vi.waitFor(() => { expect(status).toHaveBeenCalledTimes(1) })

    remote.emit('network-proxy/changed', [])

    await vi.waitFor(() => { expect(status).toHaveBeenCalledTimes(2) })
  })

  it('collapses the page on teardown', async () => {
    const { ctx, slots } = await bench(['network-proxy'])
    declareRoot(slots)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    await vi.waitFor(() => { expect(slots.entries('settings.section')).toHaveLength(1) })

    await fiber.dispose()

    expect(slots.entries('settings.section')).toHaveLength(0)
  })
})
