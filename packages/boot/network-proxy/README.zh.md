---
description: "从设置页选择的进程级出站线路：跟随启动环境、操作系统的代理与 TUN 路由，或使用手动代理地址、直连。"
kind: "package-reference"
---

# @deepseek-ai/dsh-network-proxy

[English](README.md) | 中文

## 概述

基础组合会在每个 profile 中挂载本插件，让用户在 **设置 → 网络** 中选择出站线路，而不必在启动前导出代理变量。**自动** 模式优先使用启动环境中的代理，否则跟随操作系统的 HTTP 代理；**TUN 模式** 在应用层之下接管流量，不需要填写代理地址。线路变更会立即作用于当前进程以及此后启动的子进程。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

基础组合提供条目 `network-proxy`，其配置即网络页编辑的 `network-proxy` 设置命名空间。

| 配置 | 默认值 | 含义 |
|---|---|---|
| `mode` | `auto` | `auto`、`system`、`environment`、`manual` 或 `direct` |
| `proxyUrl` | 空 | `manual` 模式用于两种协议的 HTTP 或 HTTPS 代理地址 |
| `noProxy` | 空 | 追加的绕过主机，合并进每个解析结果 |
| `detectIntervalMs` | `30000` | `auto` 与 `system` 模式重新读取操作系统的间隔；`0` 关闭轮询 |

**自动** 优先采用启动环境，其次采用操作系统的 HTTP 代理；两者都没有时安装不受管理的直连策略，TUN 流量可直接工作。**系统代理** 只读取操作系统，**启动环境** 只使用启动时解析的代理变量，**手动** 使用 `proxyUrl`，**直连** 从进程及其子进程中移除代理变量。本机地址始终绕过，`noProxy` 条目只会在该列表上追加。

本服务提供 `ctx.networkProxy`。Remote `status()` 返回生效线路、检测到的系统代理、启动环境、默认路由的 TUN 提示、不支持的机制和需要解释的问题；Remote `refresh()` 重新检测并返回结果。每次检测完成都会发出 `network-proxy/changed`，网络页据此重新读取状态。状态与诊断中的代理地址都会隐藏凭据。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

插件通过 `@deepseek-ai/dsh-http-proxy` 安装解析出的策略，该包拥有 undici 的全局 dispatcher 和代理环境。启动器会在第一个条目挂载前安装启动环境策略；本插件把所选策略叠在其上，插件卸载后恢复启动器的答案。配置变更会重新解析模式、再次读取操作系统，并且只在路由身份变化时替换 dispatcher。旧 dispatcher 会优雅关闭，因此切换会等待已经发出的请求结束。

操作系统读取是尽力而为且分平台的：macOS 使用 `scutil --proxy`，Windows 读取当前用户的 Internet Settings 注册表值，Linux 通过 `gsettings` 读取 GNOME 代理架构。每份输出解析都是纯函数并有基于命令输出的测试。TUN 提示读取默认路由接口（macOS 为 `route -n get default`，Linux 为 `/proc/net/route`）；它只提供信息，从不影响路由。Windows 上不检测 TUN 默认路由。

`auto` 有意让启动环境优先于操作系统，因此用户导出的代理会保留，`$DSH_HOME/.env` 中的答案也仍然优先。所选模式及其设置保存在 profile 配置中，经设置页持久化，且无需重启即可生效。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [网络设置页](../../client/ui-settings-network/README.zh.md) — 编辑本配置并展示状态的设置分区。
- [dsh-http-proxy](../../util/http-proxy/README.zh.md) — 本插件安装的 dispatcher、环境发布与策略词汇。
- [网络代理指南](../../../docs/user/guide/network-proxy.zh.md) — 启动环境与系统代理机制对用户意味着什么。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包只改变出站连接的建立方式，不向模型请求贡献上下文。

#### KV Cache 影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **只支持 HTTP 与 HTTPS 代理** — SOCKS 与 PAC 设置会被报告并跳过受影响的协议；另一协议仍可使用自己可用的代理。
- **不读取系统代理的凭据** — 需要认证的系统代理会失败，直到用户选择手动模式并填写带凭据的地址。
- **操作系统读取因平台而异** — Linux 检测覆盖 GNOME 代理架构；Windows 不检测 TUN；所有读取都依赖平台命令可用，命令不可用时会退回直连。
- **轮询而非变更通知** — 自动与系统代理模式按 `detectIntervalMs` 重新读取操作系统，变更在下次检测生效；网络页的手动检测会立即执行。
- **切换会等待在途请求** — 旧 dispatcher 优雅关闭，因此模式变更可能要等待当前响应结束才安装新策略。
- **手动地址的凭据保存在设置文档中** — 已认证的设置读取者可以看到存储值；发布的状态与诊断会隐藏用户信息。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

纯解析位于 `src/policy.ts`；`src/system-proxy.ts` 负责读取器的进程访问，`src/system-proxy-parse.ts` 负责各平台输出解析。Host 入口维持一条串行检测与安装队列，避免两个答案竞争。

</details>
