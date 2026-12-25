---
description: "网络设置分区：线路模式、手动代理地址、绕过列表、检测间隔，以及当前检测到的线路。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-network

[English](README.md) | 中文

## 概述

**设置 → 网络** 显示 DSH 当前使用的线路、从操作系统或启动环境中找到的代理，以及默认路由是否经过 TUN 接口。模式、手动代理地址、绕过列表与检测间隔会暂存后作为一次配置写入保存。只有 Host 提供 `network-proxy` 命名空间时该分区才存在，因此没有挂载该插件的组合不会出现网络标签页。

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

打开 **设置 → 网络**。**当前线路** 列出生效来源与代理、绕过列表、系统代理、启动环境和 TUN 线路。**立即检测** 让 Host 重新检测。页面会解释 Host 报告的问题，例如系统只提供 SOCKS 代理或手动地址不可用。

**模式** 可选自动、系统代理、启动环境、手动或直连，选择器下方会解释当前模式。**代理地址** 只在手动模式出现。**绕过列表** 追加始终直连的主机；本机地址始终绕过。**检测间隔（毫秒）** 控制自动与系统代理模式重新读取操作系统的频率（0 表示关闭轮询）。每个字段显示生效值，标记用户覆盖的值并提供恢复默认。只有点击 **保存** 才会写入；离开页面会丢弃草稿，空字段保存为恢复默认，无效草稿会阻止保存。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

Host 半边是空 `apply`，只用于让包占有一条 Loader 条目，以便客户端模块系统提供浏览器半边。浏览器半边通过 `ctx.configForms.get` 绑定 `network-proxy` 条目，渲染 `ui-primitives` 的共享表单模型，并通过 `ctx.configForms.whileServed` 注册 `settings.section` 条目。`NetworkSectionController` 拥有暂存表单，通过 Remote `networkProxy/status` 读取线路、通过 `networkProxy/refresh` 重新检测，并在转发事件 `network-proxy/changed` 或连接重置后重新读取。模式、代理地址、绕过列表与间隔是设置表单的普通字段；状态渲染独立于暂存表单。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [network-proxy](../../boot/network-proxy/README.zh.md) — 本页使用其配置与 Remote 状态的 Host 服务。
- [ui-settings](../ui-settings/README.zh.md) — 设置作用域、共享表单服务与分区插槽契约。
- [ui-primitives](../ui-primitives/README.zh.md) — 页面渲染的表单框架与字段。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本包是浏览器侧设置界面，不注册任何模型表面。

#### KV Cache 影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **线路显示会在通知与显式请求时刷新** — 系统代理若在 Host 检测间隔之外发生变化，会在下次轮询或 **立即检测** 后出现。
- **手动地址的凭据显示在输入框中** — 设置文档保存输入的地址，因此该文档的读取者可以看到；状态卡会隐藏它。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
