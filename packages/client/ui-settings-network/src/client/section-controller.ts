/** Staged configuration and live route state for the Network settings page. */

import type { NetworkMode, NetworkStatus } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsNumberField, settingsTextField,
  type SettingsFieldSpec, type SettingsFieldState, type SettingsFormActions, type SettingsFormScope, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MODE_ORDER } from './locales.ts'

/** Profile entry and settings namespace this page edits. */
export const NETWORK_NS = 'network-proxy'

/** The fields this page edits from the network-proxy schema. */
export interface NetworkSettings {
  /** Routing preference. */
  mode?: NetworkMode
  /** Manual proxy URL. */
  proxyUrl?: string
  /** Additional bypass entries. */
  noProxy?: string
  /** Polling interval for Automatic and System modes. */
  detectIntervalMs?: number
}

/** What the page renders for the form. */
export interface NetworkSectionState extends SettingsFormShell {
  /** Mode selector. */
  mode: SettingsFieldState
  /** Manual proxy URL field. */
  proxyUrl: SettingsFieldState
  /** Bypass list field. */
  noProxy: SettingsFieldState
  /** Detection interval field. */
  detectIntervalMs: SettingsFieldState
}

/** Live route state, independent of the staged form. */
export type NetworkStatusState =
  | { readonly kind: 'idle'; readonly busy: false }
  | { readonly kind: 'loading'; readonly busy: boolean }
  | { readonly kind: 'ready'; readonly value: NetworkStatus; readonly busy: boolean }
  | { readonly kind: 'error'; readonly busy: boolean }

/** Host reads the detected route and forces one detection. */
export interface NetworkStatusReader {
  /** Read the current route without detecting again. */
  status(): Promise<NetworkStatus>
  /** Detect again and return the resulting route. */
  refresh(): Promise<NetworkStatus>
}

/** The registration-side face the page's slot entry injects. */
export interface NetworkSectionFace extends SettingsFormActions {
  /** Force one detection and refresh the displayed route. */
  refreshStatus: () => void
  /** Read the route the first time the page renders. */
  ensureStatus: () => void
  hooks: {
    /** Staged settings bound by the renderer as useNetwork. */
    network: SnapshotStore<NetworkSectionState>
    /** Detected route bound by the renderer as useNetworkStatus. */
    status: SnapshotStore<NetworkStatusState>
  }
}

/** Convert a draft mode into the value the Host schema accepts. */
function settingsModeField(): SettingsFieldSpec {
  return {
    field: 'mode',
    format: value => typeof value === 'string' && (MODE_ORDER as readonly string[]).includes(value) ? value : 'auto',
    parse: text => (MODE_ORDER as readonly string[]).includes(text) ? { kind: 'set', value: text } : undefined,
  }
}

/** Bridges one network-proxy settings entry and its route status onto the page. */
export class NetworkSectionController {
  private readonly form: SettingsFormModel<NetworkSettings>
  private readonly formStore: SnapshotStore<NetworkSectionState>
  private readonly statusStore: SnapshotStore<NetworkStatusState> = createSnapshotStore<NetworkStatusState>({ kind: 'idle', busy: false })
  private refreshing = false
  private disposed = false

  /**
   * @param scope - the shared configuration form of the network-proxy entry.
   * @param remote - reads and refreshes the detected route.
   */
  constructor(
    scope: SettingsFormScope<NetworkSettings>,
    private readonly remote: NetworkStatusReader,
  ) {
    this.form = new SettingsFormModel(scope, [
      settingsModeField(),
      settingsTextField('proxyUrl'),
      settingsTextField('noProxy'),
      settingsNumberField('detectIntervalMs'),
    ])
    this.formStore = this.form.bind(() => this.projection())
  }

  /**
   * Build the face the page's slot registration injects.
   * @returns the page's snapshots, form actions, and status refresh action.
   */
  inject(): NetworkSectionFace {
    return {
      hooks: { network: this.formStore, status: this.statusStore },
      ...this.form.actions(),
      refreshStatus: () => { void this.refreshStatus() },
      ensureStatus: () => {
        if (this.statusStore.getSnapshot().kind === 'idle') void this.load()
      },
    }
  }

  /** Read the current route once. */
  async load(): Promise<void> {
    const previous = this.statusStore.getSnapshot()
    if (previous.kind === 'idle') this.statusStore.set({ kind: 'loading', busy: false })
    try {
      const value = await this.remote.status()
      if (this.disposed) return
      this.statusStore.set({ kind: 'ready', value, busy: previous.busy })
    } catch {
      if (this.disposed) return
      this.statusStore.set({ kind: 'error', busy: previous.busy })
    }
  }

  /** Re-read the route after a Host notification only when the page has shown it. */
  refreshIfLoaded(): void {
    if (this.statusStore.getSnapshot().kind !== 'idle') void this.load()
  }

  /** Detect again and publish the resulting route. */
  async refreshStatus(): Promise<void> {
    if (this.refreshing || this.isDisposed()) return
    this.refreshing = true
    this.setBusy(true)
    try {
      const value = await this.remote.refresh()
      if (this.isDisposed()) return
      this.statusStore.set({ kind: 'ready', value, busy: false })
    } catch {
      if (this.isDisposed()) return
      this.statusStore.set({ kind: 'error', busy: false })
    } finally {
      this.refreshing = false
    }
  }

  /** Release the form subscription and ignore later answers. */
  dispose(): void {
    this.disposed = true
    this.form.dispose()
  }

  /** Whether the controller is disposed; a method keeps an awaited mutation visible. */
  private isDisposed(): boolean {
    return this.disposed
  }

  /** Publish the busy flag on whichever state the route store currently holds. */
  private setBusy(busy: boolean): void {
    const current = this.statusStore.getSnapshot()
    if (current.kind === 'ready') this.statusStore.set({ ...current, busy })
    else if (current.kind === 'loading') this.statusStore.set({ kind: 'loading', busy })
    else if (current.kind === 'idle') this.statusStore.set({ kind: 'idle', busy: false })
    else this.statusStore.set({ kind: 'error', busy })
  }

  /** Read the staged form and its fields. */
  private projection(): NetworkSectionState {
    return {
      ...this.form.shell(),
      mode: this.form.field('mode'),
      proxyUrl: this.form.field('proxyUrl'),
      noProxy: this.form.field('noProxy'),
      detectIntervalMs: this.form.field('detectIntervalMs'),
    }
  }
}
