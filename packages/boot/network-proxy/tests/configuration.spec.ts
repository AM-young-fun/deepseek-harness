/** The plugin through the real Loader: its settings namespace, live re-resolution, and disposal. */

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { boot, initProfile, readProfilePatches, type ProfileContext } from '@deepseek-ai/dsh-app-boot'
import ConfigEditor from '@deepseek-ai/dsh-config-editor'
import Settings from '@deepseek-ai/dsh-settings'
import NetworkProxy from '../src/index.ts'

it('loads its configuration through Settings and applies a live mode change', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-network-proxy-')))
  let ctx: Awaited<ReturnType<typeof boot>> | undefined
  try {
    const dir = join(home, 'profiles', 'test')
    initProfile(dir, ['test-bundle'])
    const bundle = join(dir, 'node_modules', 'test-bundle')
    mkdirSync(bundle, { recursive: true })
    writeFileSync(join(home, 'package.json'), '{"name":"test-installation"}\n')
    writeFileSync(join(bundle, 'package.json'), JSON.stringify({
      name: 'test-bundle',
      version: '1.0.0',
      dsh: { bundle: { patch: 'cordis.patch.yml' } },
    }))
    writeFileSync(join(bundle, 'cordis.patch.yml'), readFileSync(new URL('./fixtures/network.patch.yml', import.meta.url)))
    writeFileSync(join(dir, 'cordis.yml'), '[]\n')
    const profile: ProfileContext = {
      name: 'test',
      startedBundles: ['test-bundle'],
      dir,
      patchPath: join(dir, 'cordis.patch.yml'),
      installAnchor: join(home, 'package.json'),
      cwd: home,
      home,
      overlayPaths: [],
      telemetryDisabledEnv: undefined,
    }
    const start = () => boot('test', join(dir, 'cordis.yml'), readProfilePatches('test', profile), (root) => {
      root.provide('profileContext', profile)
      Object.assign(root.loader.builtins, {
        editor: ConfigEditor,
        settings: Settings,
        'network-proxy': NetworkProxy,
      })
    })
    ctx = await start()
    const service = ctx.get('networkProxy')!
    expect(service).toBeDefined()

    await vi.waitFor(() => { expect(service.status()).toMatchObject({ mode: 'direct', effective: { source: 'direct' } }) })

    await ctx.settings.update('network-proxy', {
      mode: 'manual',
      proxyUrl: 'http://127.0.0.1:8080',
      noProxy: 'intranet.example',
    })

    await vi.waitFor(() => {
      expect(service.status()).toMatchObject({
        mode: 'manual',
        effective: {
          source: 'manual',
          httpProxy: 'http://127.0.0.1:8080',
          httpsProxy: 'http://127.0.0.1:8080',
        },
      })
    })
    expect(service.status().effective.noProxy).toContain('intranet.example')

    await ctx.fiber.dispose()
    ctx = undefined
    expect(readFileSync(profile.patchPath, 'utf8')).toContain('http://127.0.0.1:8080')
  } finally {
    try {
      await ctx?.fiber.dispose()
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  }
})
