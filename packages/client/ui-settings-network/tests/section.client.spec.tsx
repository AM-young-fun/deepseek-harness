// @vitest-environment jsdom
/** The Network section as Settings renders it: routed status, mode fields, and staged saves. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NetworkStatus } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { NetworkSection, type NetworkSectionProps } from '../src/client/NetworkSection.tsx'
import type { NetworkSectionState, NetworkStatusState } from '../src/client/section-controller.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en, params?: Record<string, string | number>) =>
  Object.entries(params ?? {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), en[key])

const SETTLED: NetworkSectionState = {
  available: true,
  writable: true,
  dirty: false,
  invalid: false,
  saving: false,
  failed: false,
  mode: { text: 'auto', overridden: false, invalid: false },
  proxyUrl: { text: '', overridden: false, invalid: false },
  noProxy: { text: '', overridden: false, invalid: false },
  detectIntervalMs: { text: '30000', overridden: false, invalid: false },
}

const READY: NetworkStatus = {
  mode: 'auto',
  checking: false,
  effective: { source: 'system', httpProxy: 'http://127.0.0.1:7890', httpsProxy: 'http://127.0.0.1:7890', noProxy: 'localhost,127.0.0.1,::1,[::1]' },
  system: { supported: true, detected: true, httpProxy: 'http://127.0.0.1:7890', httpsProxy: 'http://127.0.0.1:7890', noProxy: '', unsupported: [] },
  environment: { detected: false },
  tun: { supported: true, detected: true, interface: 'utun4' },
  issues: [],
}

function renderSection(
  form: Partial<NetworkSectionState> = {},
  status: NetworkStatusState = { kind: 'ready', value: READY, busy: false },
) {
  const formStore = createSnapshotStore<NetworkSectionState>({ ...SETTLED, ...form })
  const statusStore = createSnapshotStore<NetworkStatusState>(status)
  const actions = {
    edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn(),
    refreshStatus: vi.fn(), ensureStatus: vi.fn(),
  }
  const props = {
    close: vi.fn(), t, ...actions,
    useNetwork: bindSnapshotSelector(formStore),
    useStatus: bindSnapshotSelector(statusStore),
  } as NetworkSectionProps
  render(<NetworkSection {...props} />)
  return { actions, formStore, statusStore }
}

describe('NetworkSection', () => {
  it('asks for the route the first time the page opens', () => {
    const { actions } = renderSection({}, { kind: 'idle', busy: false })

    expect(actions.ensureStatus).toHaveBeenCalledOnce()
    expect(screen.getByText(en.checking)).toBeTruthy()
  })

  it('renders the effective route, system proxy, environment, and TUN state', () => {
    renderSection()

    expect(screen.getByText(en.statusTitle)).toBeTruthy()
    expect(screen.getByText(`${en.sourceSystem} · http://127.0.0.1:7890`)).toBeTruthy()
    expect(screen.getByText(en.noEnvironmentProxy)).toBeTruthy()
    expect(screen.getByText(t('tunDetectedInterface', { interface: 'utun4' }))).toBeTruthy()
    expect(screen.getByText(en.tunNote)).toBeTruthy()
  })

  it('shows the manual proxy field only in Manual mode and stages both edits', () => {
    const { actions } = renderSection({ mode: { text: 'auto', overridden: false, invalid: false } })
    expect(screen.queryByLabelText(en.proxyUrl)).toBeNull()

    fireEvent.change(screen.getByLabelText(en.mode), { target: { value: 'manual' } })
    expect(actions.edit).toHaveBeenCalledWith('mode', 'manual')

    cleanup()
    const manual = renderSection({ mode: { text: 'manual', overridden: false, invalid: false } })
    fireEvent.change(screen.getByLabelText(en.proxyUrl), { target: { value: 'http://127.0.0.1:8080' } })
    expect(manual.actions.edit).toHaveBeenCalledWith('proxyUrl', 'http://127.0.0.1:8080')
  })

  it('says TUN route detection is unavailable on a platform without a route check', () => {
    renderSection({}, {
      kind: 'ready',
      value: { ...READY, tun: { supported: false, detected: false } },
      busy: false,
    })

    expect(screen.getByText(en.tunUnavailable)).toBeTruthy()
  })

  it('shows override affordances and resets the selected field', () => {
    const { actions } = renderSection({
      mode: { text: 'system', overridden: true, invalid: false },
      noProxy: { text: 'intranet.example', overridden: true, invalid: false },
    })

    expect(screen.getAllByText(en.overridden)).toHaveLength(2)
    const resets = screen.getAllByRole('button', { name: en.reset })
    fireEvent.click(resets[0]!)

    expect(actions.resetField).toHaveBeenCalledWith('mode')
  })

  it('asks the Host to detect again and disables the action while busy', () => {
    renderSection({}, { kind: 'ready', value: READY, busy: true })
    const button = screen.getByRole('button', { name: en.checking })
    expect(button).toHaveProperty('disabled', true)
    cleanup()

    const second = renderSection()
    fireEvent.click(screen.getByRole('button', { name: en.checkNow }))
    expect(second.actions.refreshStatus).toHaveBeenCalledOnce()
  })

  it('saves staged edits and blocks an invalid draft', () => {
    const { actions } = renderSection({ dirty: true })
    fireEvent.click(screen.getByRole('button', { name: en.save }))
    expect(actions.save).toHaveBeenCalledOnce()
    cleanup()

    renderSection({ dirty: true, invalid: true, detectIntervalMs: { text: 'soon', overridden: true, invalid: true } })
    expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true)
    expect(screen.getByText(en.invalidNumber)).toBeTruthy()
  })

  it('renders the conditions reported by the Host and reports a failed read', () => {
    renderSection({}, { kind: 'ready', value: { ...READY, issues: ['system-pac-unsupported'] }, busy: false })
    expect(screen.getByText(en.issuePac)).toBeTruthy()
    cleanup()

    renderSection({}, { kind: 'error', busy: false })
    expect(screen.getByText(en.statusError)).toBeTruthy()
  })

  it('says the deployment is read-only and disables its fields', () => {
    renderSection({ writable: false })
    expect(screen.getByText(en.readOnly)).toBeTruthy()
    expect(screen.getByLabelText(en.mode)).toHaveProperty('disabled', true)
  })
})
