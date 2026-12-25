# Agent Note: Network settings choose the outbound route

Status: implemented

English | [中文](2026-12-24-network-settings-routing.zh.md)

## Problem

The outbound proxy policy is resolved once from the launch environment. A user who only toggles their proxy application's system-proxy switch, or who expects TUN mode to be chosen for them, gets no usable route and no way to change it without relaunching with different variables. The opposite case is equally common: a stale variable or a SOCKS-only value exported for `curl` makes the harness connect through a dead or unsupported route, and reaching the proxy application's HTTP port requires editing `.env` and restarting.

## Decision

The `dsh-network-proxy` plugin runs in the base bundle, owns `ctx.networkProxy`, and exposes the `network-proxy` settings namespace. Its configuration selects `auto`, `system`, `environment`, `manual`, or `direct`; `proxyUrl`, `noProxy`, and `detectIntervalMs` cover the manual and polling choices. The Network settings page edits that namespace, renders the effective route and detected surroundings, and can force a detection through Remote `networkProxy/refresh`. Every completed detection emits `network-proxy/changed`, and the page re-reads `networkProxy/status` on that event.

Automatic mode keeps the launch environment ahead of the operating system, then falls back to direct. Direct is still the right answer under TUN mode: the operating system routes the packets below the application, so no URL is needed. System mode reads only the operating system, Environment mode only the launch snapshot, Manual uses one URL for both schemes, and Direct clears the proxy names from the process and children. `noProxy` entries are appended in every mode.

The operating-system reader uses `scutil --proxy` on macOS, the current user's Internet Settings registry values on Windows, and the GNOME proxy schema through `gsettings` on Linux. The readers are best-effort and parse command output in pure functions. A TUN hint (`route -n get default` on macOS, `/proc/net/route` on Linux) is display-only and never changes routing. The plugin re-reads the operating system on a configurable interval, so toggling a proxy application is picked up without relaunching.

The transport package now accepts a policy resolved outside the environment. `resolveProxySetting` validates system or manual URLs, `mergeNoProxy` combines bypass lists, `installProxyPolicy` installs the answer, and `redactProxyUrl` keeps credentials out of status and logs. A policy whose source is `system`, `manual`, or `direct` publishes its routing to children instead of preserving the launch environment; explicit direct also clears `ALL_PROXY` and withholds `NODE_USE_ENV_PROXY`. An explicit installation replaces the dispatcher and its matcher together. Disposal still restores the outer installation, so the settings plugin can be unloaded.

This note supersedes only the operating-system and runtime-replacement parts of [the outbound proxy policy](../architecture/2026-08-27-outbound-proxy-policy.md); the boot installation, environment precedence, rejection behavior, and loopback rules there remain in force.

## Alternatives considered

**Port scanning the usual proxy ports.** Rejected. Scanning arbitrary localhost ports accepts unrelated services, is fragile for people who do not use a default port, and makes the harness probe the user's machine without being asked. The operating-system reader plus an explicit manual URL covers the same need with a declared source.

**Managing a TUN client from DSH.** Rejected. A TUN interface needs administrator rights, a platform-specific driver, and a proxy protocol implementation or bundled client. DSH already benefits from TUN as an operating-system route; taking ownership of that route would add a large security surface and a distribution problem that a settings page cannot justify.

**Reading the operating system inside the transport library at boot.** Rejected. That would make a library with no configuration surface change its routing from a hidden platform source, and it would not let the user select Environment, Manual, or Direct. The settings-driven plugin owns the choice and calls the library's explicit installation instead.

**Running a local forwarding proxy for every request.** Rejected. The one dispatcher already routes all supported callers and children. A second local listener would add a listener, a credential store, and a lifecycle to protect, while the dispatcher and global environment publication already provide the needed coverage.

**Only documenting TUN mode.** Rejected. TUN needs no proxy URL, but the system-proxy-only case and the stale-environment case still leave users with no route and no feedback. The settings page explains both, and Automatic mode chooses the route they asked for.

## Consequences

A user who can already use TUN mode keeps working with no configuration. A user who relied on environment variables sees no change: Automatic keeps them first, and Environment makes that dependence explicit. A user who toggled only the operating system's proxy now gets a route and a visible explanation.

The operating-system reader adds platform commands to every polling cycle and is not a change notification, so a change lands at the next detection. Windows has no TUN hint. A policy switch closes the previous dispatcher gracefully, which can wait for an in-flight response. A manual proxy URL is stored in the settings document and is visible to authenticated settings readers, while status and diagnostics redact it. The children a settings policy covers are the same ones the environment policy covers; PTC programs and direct telemetry remain outside either answer.
