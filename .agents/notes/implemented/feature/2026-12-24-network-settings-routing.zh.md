# Agent Note: 由网络设置选择出站线路

Status: implemented

[English](2026-12-24-network-settings-routing.md) | 中文

## Problem

出站代理策略只从启动环境解析一次。只打开了代理软件「系统代理」开关的用户，或者期待自动使用 TUN 模式的用户，得不到可用线路，也没有办法在不带不同环境变量重新启动的情况下改变它。相反的情况同样常见：为 `curl` 导出的过期变量或只支持 SOCKS 的值，会让 Harness 连向不可用或不支持的线路；要改用代理软件的 HTTP 端口，只能编辑 `.env` 并重启。

## Decision

`dsh-network-proxy` 插件在基础组合中运行，拥有 `ctx.networkProxy`，并提供 `network-proxy` 设置命名空间。其配置选择 `auto`、`system`、`environment`、`manual` 或 `direct`；`proxyUrl`、`noProxy` 与 `detectIntervalMs` 覆盖手动与轮询选项。网络设置页编辑该命名空间、渲染生效线路与检测到的环境，并可通过 Remote `networkProxy/refresh` 强制检测。每次检测完成都会发出 `network-proxy/changed`，页面在该事件上重新读取 `networkProxy/status`。

自动模式让启动环境优先于操作系统，然后退回直连。在 TUN 模式下直连仍是正确的答案：操作系统在应用之下路由数据包，不需要 URL。系统代理模式只读取操作系统，启动环境模式只读取启动快照，手动模式让两种协议使用同一个 URL，直连模式从进程与子进程中清除代理名字。`noProxy` 条目在所有模式中追加。

操作系统读取器在 macOS 上使用 `scutil --proxy`，在 Windows 上读取当前用户的 Internet Settings 注册表值，在 Linux 上通过 `gsettings` 读取 GNOME 代理架构。读取器都是尽力而为，并在纯函数中解析命令输出。TUN 提示（macOS 的 `route -n get default`、Linux 的 `/proc/net/route`）只用于展示，从不影响路由。插件按可配置间隔重新读取操作系统，因此切换代理软件无需重新启动即可被发现。

传输包现在接受在环境之外解析出的策略。`resolveProxySetting` 校验系统或手动 URL，`mergeNoProxy` 合并绕过列表，`installProxyPolicy` 安装该答案，`redactProxyUrl` 让状态与日志不携带凭据。来源为 `system`、`manual` 或 `direct` 的策略会向子进程发布自己的路由，而不是保留启动环境；显式直连还会清除 `ALL_PROXY` 并移除 `NODE_USE_ENV_PROXY`。显式安装会同时替换 dispatcher 与匹配器。卸载仍然恢复外层安装，因此设置插件可以卸载。

本 Note 只取代[出站代理策略](../architecture/2026-08-27-outbound-proxy-policy.zh.md)中关于操作系统与运行时替换的部分；该 Note 的启动安装、环境优先级、拒绝行为与 loopback 规则仍然有效。

## Alternatives considered

**扫描常用代理端口。** 被否决。扫描任意 localhost 端口会接受无关服务，对不使用默认端口的人很脆弱，还会让 Harness 在未获要求时探测用户的机器。操作系统读取器加显式手动 URL 以有声明的方式覆盖了相同需求。

**由 DSH 管理 TUN 客户端。** 被否决。TUN 接口需要管理员权限、平台相关的驱动，以及代理协议实现或随附客户端。DSH 已经作为操作系统的路由受益于 TUN；接管该路由会带来很大的安全面与分发问题，设置页不足以证明其合理。

**在启动时由传输库读取操作系统。** 被否决。那会让一个没有配置面的库因隐藏的平台来源改变路由，也无法让用户选择启动环境、手动或直连。设置页驱动的插件拥有该选择，并调用库的显式安装。

**为每个请求运行本地转发代理。** 被否决。唯一的 dispatcher 已经覆盖所有受支持的调用方与子进程。增加第二个本地监听会多出一个监听器、凭据存储与需要保护的生命周期，而 dispatcher 与全局环境发布已经提供了所需覆盖。

**只记录 TUN 模式。** 被否决。TUN 不需要代理 URL，但仅使用系统代理的情况与过期环境变量的情况仍让用户没有线路也没有反馈。设置页解释两者，自动模式则选择用户要求的线路。

## Consequences

已经使用 TUN 模式的用户无需配置即可继续工作。依赖环境变量的用户看不到变化：自动模式让它们保持优先，启动环境模式则显式表达这一依赖。只打开操作系统代理开关的用户现在会得到线路与可见的解释。

操作系统读取器会在每个轮询周期执行平台命令，且不是变更通知，因此变更要到下一次检测才生效。Windows 没有 TUN 提示。策略切换会优雅关闭旧 dispatcher，可能要等待在途响应。手动代理 URL 保存在设置文档中，已认证的设置读取者可以看到它；状态与诊断会隐藏它。设置策略覆盖的子进程与环境策略覆盖的是同一批；PTC 程序与直连遥测仍在两种答案之外。
