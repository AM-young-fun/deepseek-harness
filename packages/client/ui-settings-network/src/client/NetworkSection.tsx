/** The Network settings page: current routing, its detected surroundings, and the staged routing preference. */

import { useCallback } from 'react'
import type { NetworkIssue, NetworkMode } from '@deepseek-ai/dsh-api-remotes/client'
import { Button, SettingsForm, SettingsValueField, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  formLabels, ISSUE_LABELS, MODE_HINTS, MODE_LABELS, MODE_ORDER, SOURCE_LABELS,
  type NetworkSettingsLocaleKey,
} from './locales.ts'
import type { NetworkSectionFace, NetworkStatusState } from './section-controller.ts'
import styles from './NetworkSection.module.css'

/** Props the renderer binds for the Network section. */
export type NetworkSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.network'>
  & InjectFace<NetworkSectionFace>

/** Render one host-and-proxy pair without repeating an endpoint both schemes share. */
function proxySummary(status: { readonly httpProxy?: string; readonly httpsProxy?: string }): string {
  if (status.httpProxy === status.httpsProxy) return status.httpProxy ?? ''
  return [
    status.httpProxy === undefined ? undefined : `HTTP ${status.httpProxy}`,
    status.httpsProxy === undefined ? undefined : `HTTPS ${status.httpsProxy}`,
  ].filter((part): part is string => part !== undefined).join(' · ')
}

/** One labelled status value. */
function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.statusRow}>
      <dt className={styles.statusLabel}>{label}</dt>
      <dd className={styles.statusValue}>{value}</dd>
    </div>
  )
}

/** The detected route, its sources, and what DSH could not follow. */
function StatusCard({
  state, t, onRefresh,
}: {
  state: NetworkStatusState
  t: (key: NetworkSettingsLocaleKey, params?: Record<string, string | number>) => string
  onRefresh: () => void
}) {
  if (state.kind === 'idle' || state.kind === 'loading') {
    return (
      <section className={styles.statusCard} aria-live="polite">
        <p className={styles.statusPending}>{t('checking')}</p>
      </section>
    )
  }
  if (state.kind === 'error') {
    return (
      <section className={styles.statusCard} aria-live="polite">
        <div className={styles.statusHead}>
          <h3 className={styles.statusTitle}>{t('statusTitle')}</h3>
          <Button variant="outline" size="sm" onClick={onRefresh}>{t('checkNow')}</Button>
        </div>
        <p className={styles.statusIssue} role="status">{t('statusError')}</p>
      </section>
    )
  }
  const value = state.value
  const busy = state.busy || value.checking
  const route = proxySummary(value.effective)
  let system = t('noSystemProxy')
  if (!value.system.supported) system = t('systemUnavailable')
  else if (value.system.detected) system = proxySummary(value.system)
  let tun = t('tunNotDetected')
  if (!value.tun.supported) tun = t('tunUnavailable')
  else if (value.tun.detected) {
    tun = value.tun.interface === undefined
      ? t('tunDetected')
      : t('tunDetectedInterface', { interface: value.tun.interface })
  }
  return (
    <section className={styles.statusCard} aria-live="polite">
      <div className={styles.statusHead}>
        <h3 className={styles.statusTitle}>{t('statusTitle')}</h3>
        <Button variant="outline" size="sm" disabled={busy} onClick={onRefresh}>
          {busy ? t('checking') : t('checkNow')}
        </Button>
      </div>
      <dl className={styles.statusRows}>
        <StatusRow
          label={t('statusRoute')}
          value={route === '' ? t('directConnection') : `${t(SOURCE_LABELS[value.effective.source])} · ${route}`}
        />
        <StatusRow label={t('statusBypass')} value={value.effective.noProxy === '' ? t('none') : value.effective.noProxy} />
        <StatusRow
          label={t('statusSystem')}
          value={system}
        />
        <StatusRow
          label={t('statusEnvironment')}
          value={value.environment.detected ? proxySummary(value.environment) : t('noEnvironmentProxy')}
        />
        <StatusRow
          label={t('statusTun')}
          value={tun}
        />
      </dl>
      {value.issues.map(issue => (
        <IssueRow key={issue} issue={issue} t={t} />
      ))}
      <p className={styles.tunNote}>{t('tunNote')}</p>
    </section>
  )
}

/** One condition the Host reported, rendered with its localized explanation. */
function IssueRow({ issue, t }: {
  issue: NetworkIssue
  t: (key: NetworkSettingsLocaleKey) => string
}) {
  return <p className={styles.statusIssue} role="status">{t(ISSUE_LABELS[issue])}</p>
}

/** The mode selector with the same override affordances as the shared text fields. */
function ModeField({
  id, value, hint, overridden, disabled, t, onEdit, onReset,
}: {
  id: string
  value: NetworkMode
  hint: string
  overridden: boolean
  disabled: boolean
  t: (key: NetworkSettingsLocaleKey) => string
  onEdit: (value: string) => void
  onReset: () => void
}) {
  const messageId = `${id}-hint`
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <label className={styles.fieldLabel} htmlFor={id}>{t('mode')}</label>
        {overridden
          ? (
            <span className={styles.fieldBadges}>
              <Tag tone="neutral">{t('overridden')}</Tag>
              <Button variant="ghost" size="sm" disabled={disabled} onClick={onReset}>{t('reset')}</Button>
            </span>
          )
          : null}
      </div>
      <select
        id={id}
        className={styles.select}
        value={value}
        disabled={disabled}
        aria-describedby={messageId}
        onChange={(event) => { onEdit(event.target.value) }}
      >
        {MODE_ORDER.map(mode => (
          <option key={mode} value={mode}>{t(MODE_LABELS[mode])}</option>
        ))}
      </select>
      <p id={messageId} className={styles.fieldHint}>{hint}</p>
    </div>
  )
}

/**
 * Render the Network settings page.
 * @param props - the section runtime, locale copy, staged form, route status, and actions.
 * @returns the section content.
 */
export function NetworkSection(props: NetworkSectionProps) {
  const form = props.useNetwork(snapshot => snapshot)
  const status = props.useStatus(snapshot => snapshot)
  const { t, edit, resetField, refreshStatus, ensureStatus } = props
  if (status.kind === 'idle') ensureStatus()
  const onEditMode = useCallback((value: string): void => { edit('mode', value) }, [edit])
  const onResetMode = useCallback((): void => { resetField('mode') }, [resetField])
  const onEditProxyUrl = useCallback((value: string): void => { edit('proxyUrl', value) }, [edit])
  const onResetProxyUrl = useCallback((): void => { resetField('proxyUrl') }, [resetField])
  const onEditNoProxy = useCallback((value: string): void => { edit('noProxy', value) }, [edit])
  const onResetNoProxy = useCallback((): void => { resetField('noProxy') }, [resetField])
  const onEditInterval = useCallback((value: string): void => { edit('detectIntervalMs', value) }, [edit])
  const onResetInterval = useCallback((): void => { resetField('detectIntervalMs') }, [resetField])
  const mode = form.mode.text as NetworkMode
  return (
    <div className={styles.section}>
      <h2 className={styles.title}>{t('title')}</h2>
      <p className={styles.intro}>{t('description')}</p>
      <StatusCard state={status} t={t} onRefresh={refreshStatus} />
      <SettingsForm flushStart labels={formLabels(t)} state={form} onSave={props.save} onDiscard={props.discard}>
        <div className={styles.formCard}>
          <ModeField
            id="network-mode"
            value={mode}
            hint={t(MODE_HINTS[mode])}
            overridden={form.mode.overridden}
            disabled={!form.writable}
            t={t}
            onEdit={onEditMode}
            onReset={onResetMode}
          />
          {mode === 'manual'
            ? (
              <SettingsValueField
                id="network-proxy-url"
                label={t('proxyUrl')}
                hint={t('proxyUrlHint')}
                overriddenLabel={t('overridden')}
                resetLabel={t('reset')}
                invalidLabel={t('invalidProxyUrl')}
                disabled={!form.writable}
                {...form.proxyUrl}
                onEdit={onEditProxyUrl}
                onReset={onResetProxyUrl}
              />
            )
            : null}
          <SettingsValueField
            id="network-no-proxy"
            label={t('noProxy')}
            hint={t('noProxyHint')}
            overriddenLabel={t('overridden')}
            resetLabel={t('reset')}
            invalidLabel={t('invalidValue')}
            disabled={!form.writable}
            {...form.noProxy}
            onEdit={onEditNoProxy}
            onReset={onResetNoProxy}
          />
          <SettingsValueField
            id="network-detect-interval"
            label={t('detectIntervalMs')}
            hint={t('detectIntervalMsHint')}
            overriddenLabel={t('overridden')}
            resetLabel={t('reset')}
            invalidLabel={t('invalidNumber')}
            numeric
            disabled={!form.writable}
            {...form.detectIntervalMs}
            onEdit={onEditInterval}
            onReset={onResetInterval}
          />
        </div>
      </SettingsForm>
    </div>
  )
}
