---
description: "The Network settings section: routing mode, manual proxy URL, bypass list, detection interval, and the current detected route."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-network

English | [中文](README.zh.md)

## Summary

**Settings → Network** shows which route DSH currently uses, which proxy it found in the operating system or launch environment, and whether a TUN interface carries the default route. The mode, manual proxy URL, bypass list, and detection interval are staged and saved as one configuration write. The section exists while the Host serves the `network-proxy` namespace, so a composition without that plugin shows no Network tab.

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

Open **Settings → Network**. **Current route** lists the effective source and proxy, the bypass list, the system proxy, the launch environment, and the TUN route. **Check now** asks the Host to detect again. The page explains issues the Host reports, such as a SOCKS-only system proxy or an unusable manual URL.

**Mode** selects Automatic, System proxy, Launch environment, Manual, or Direct, with a one-line explanation under the selector. **Proxy URL** appears only in Manual mode. **Bypass list** appends hosts that always connect directly; loopback is always bypassed. **Check every (ms)** controls how often Automatic and System proxy re-read the operating system (zero disables polling). Each field shows the effective value, marks a value the user overrode, and offers a reset. Nothing is written until **Save**; leaving the page drops the drafts, an empty field saves as a reset, and an invalid draft blocks the save.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host half is an empty `apply`, present only so the package holds a Loader row the client module system serves the browser half for. The browser half binds the `network-proxy` entry through `ctx.configForms.get`, renders the shared form model of `ui-primitives`, and registers a `settings.section` entry through `ctx.configForms.whileServed`. `NetworkSectionController` owns the staged form, loads the route through Remote `networkProxy/status`, refreshes through `networkProxy/refresh`, and re-reads after the forwarded `network-proxy/changed` event or a connection reset. Mode, proxy URL, bypass list, and interval are ordinary fields of the settings form; the status render is independent of the staged form.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [network-proxy](../../boot/network-proxy/README.md) — the Host service whose configuration and Remote status this page uses.
- [ui-settings](../ui-settings/README.md) — the settings scope, shared form service, and section slot contract.
- [ui-primitives](../ui-primitives/README.md) — the form frame and fields the page renders.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The route display is refreshed on notifications and explicit requests** — a system proxy that changes without a Host detection interval update appears after the next poll or **Check now**.
- **Manual URL credentials are visible in the field** — the settings document stores the entered URL, so a reader of that document can see it; the status card redacts it.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
