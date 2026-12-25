---
description: "Process-wide outbound routing selected from Settings: follow the launch environment, the operating system's proxy and TUN routing, or use a manual proxy URL or a direct connection."
kind: "package-reference"
---

# @deepseek-ai/dsh-network-proxy

English | [中文](README.zh.md)

## Summary

The base bundle mounts this plugin in every profile so a user can choose outbound routing in **Settings → Network** instead of exporting proxy variables before launch. **Automatic** uses a proxy from the launch environment when one is set, otherwise the operating system's HTTP proxy; **TUN mode** needs no proxy URL because it routes traffic below the application. A policy change applies to the running process and to the children spawned afterwards.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The base bundle provides the entry `network-proxy`; its configuration is the `network-proxy` settings namespace the Network page edits.

| Configuration | Default | Meaning |
|---|---|---|
| `mode` | `auto` | `auto`, `system`, `environment`, `manual`, or `direct` |
| `proxyUrl` | empty | HTTP or HTTPS proxy URL used by `manual` mode for both schemes |
| `noProxy` | empty | Additional bypass hosts, merged into every resolved policy |
| `detectIntervalMs` | `30000` | Re-read the operating system at this interval in `auto` and `system` modes; `0` disables polling |

**Automatic** takes the launch environment first, then the operating system's HTTP proxy. With neither, it installs an unmanaged direct policy: TUN traffic works without a URL. **System proxy** reads only the operating system, **Launch environment** only the proxy variables resolved at launch, **Manual** uses `proxyUrl`, and **Direct** removes proxy variables from the process and its children. Loopback is always bypassed, and `noProxy` entries only add to that list.

The service publishes `ctx.networkProxy`. Remote `status()` returns the effective route, the detected system proxy, the launch environment, the default-route TUN hint, unsupported mechanisms, and issues; Remote `refresh()` detects again and returns the resulting status. Every completed detection emits `network-proxy/changed`, which the Network page uses to re-read the status. Proxy URLs in status and diagnostics are redacted.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin installs the resolved policy through `@deepseek-ai/dsh-http-proxy`, which owns undici's global dispatcher and the proxy environment. Boot installs the launch-environment policy before the first entry mounts; this plugin layers the selected policy over it, and disposing the plugin restores the boot answer. A config change re-resolves the mode, detects the operating system again, and replaces the dispatcher only when the routing identity changed. The previous dispatcher closes gracefully, so a switch waits for requests already in flight.

The operating-system reader is best-effort and platform-specific: `scutil --proxy` on macOS, the current user's Internet Settings registry values on Windows, and the GNOME proxy schema through `gsettings` on Linux. Each parse is pure and tested from command output. The TUN hint reads the default-route interface (`route -n get default` on macOS, `/proc/net/route` on Linux); it is informational and never changes routing. A TUN default route on Windows is not detected.

`auto` deliberately keeps the launch environment ahead of the operating system, so a user who exported a proxy keeps it and a `$DSH_HOME/.env` answer still wins. The selected mode and its settings live in the profile configuration, persist through Settings, and apply without a restart.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Network settings page](../../client/ui-settings-network/README.md) — the Settings section that edits this configuration and renders its status.
- [dsh-http-proxy](../../util/http-proxy/README.md) — the dispatcher, environment publication, and policy vocabulary this plugin installs.
- [Network proxy guide](../../../docs/user/guide/network-proxy.md) — what the launch environment and system proxy mechanisms mean for users.

-----

<a id="model-experience"></a>
## Model Experience

None, as this package changes how outbound connections are established without contributing context to a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **HTTP and HTTPS proxies only** — SOCKS and PAC settings are reported and skipped for the affected scheme; the other scheme can still use its own usable proxy.
- **System-proxy credentials are not read** — a system proxy that requires authentication fails until the user selects Manual mode and enters a URL with credentials.
- **Operating-system reads differ by platform** — Linux detection covers the GNOME proxy schema; Windows TUN detection is absent; all readers depend on their platform command remaining available and fail to a direct answer when it is not.
- **Polling, not change notification** — Automatic and System modes re-read the operating system at `detectIntervalMs`; a change lands at the next check. The Network page's manual check runs immediately.
- **A switch waits for in-flight requests** — the previous dispatcher closes gracefully, so a mode change can take until an active response completes before the new policy is installed.
- **A manual URL's credentials live in the settings document** — authenticated Settings readers can see the stored value; published status and diagnostics redact user information.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The pure resolution lives in `src/policy.ts`; `src/system-proxy.ts` owns process access to the readers, and `src/system-proxy-parse.ts` owns each platform's output parsing. The Host entry keeps one serialized detection and install queue, so two answers never race.

</details>
