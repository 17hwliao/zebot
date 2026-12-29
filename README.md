<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/readme-mark.svg" width="88" height="88" alt="Zenbot" />
</p>

# Zenbot · 单机袖珍 AI 桌宠、物理降落伞与漫画分镜聊天

<p align="center">
  <a href="#highlights"><img alt="Zenbot Rig" src="https://img.shields.io/badge/Rig-17%20Actions%20%C2%B7%2019%20Faces%20%C2%B7%207%20Skins-1d63dc?style=flat&labelColor=171a24" /></a>
  <a href="#highlights"><img alt="Parachutes and Physics" src="https://img.shields.io/badge/Physics-Edge%20Peek%20%C2%B7%205%20Chibi%20Parachutes-d63d2e?style=flat&labelColor=171a24" /></a>
  <a href="#boundaries"><img alt="Tests" src="https://img.shields.io/badge/Tests-258%20Passing-166534?style=flat&labelColor=171a24" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-Apache--2.0%20%2B%20AGPL-49566b?style=flat&labelColor=171a24" /></a>
</p>

Zenbot（Zebot）是一款面向 Windows 桌面的轻量单机 Electron AI 桌宠：聚焦纯 WebGL 19 分件 Rig 引擎（17 动作 · 19 表情 · 7 套皮肤热切换），内置屏幕边缘探头与 8 段微表情导演、提起单摆晃动、可配置重力（0.4x–2.5x）的 Shimeji 式甩抛物理与 5 款 Q 版表情降落伞（自动刷新相识天数/当前项目/时段及可选视觉截屏观察）；配套 352×488 可收缩抽象漫画分镜袖珍聊天窗口（默认单行输入、110ms 轻柔淡入切屏、Ctrl+V 直接粘贴图片、三套配色），完整开放 Agent 桌宠能力包（对话中通过 Function Calling 或文本指令直接驱动动作、表情、换肤、调重力、缩放、探头与高抛开伞），并提供 10+ 国产大模型自动填址分步指引与个人 API 中转站三协议接入。

<p align="center">
  <strong><a href="https://github.com/17hwliao/zebot/releases/latest">下载 Windows 便携版 (Releases)</a></strong>
  · <a href="#start">快速开始</a>
  · <a href="#highlights">核心能力与联动清单</a>
  · <a href="#faq">常见问题（FAQ）</a>
</p>

> 原创代码采用 Apache-2.0 许可；动作底座 src/renderer/kit/ 源自 Coopanion 并遵循 AGPL-3.0-or-later，分发整套应用须遵守相应源码与通知要求。API Key 仅经 Electron safeStorage 加密保存于本机；降落伞截屏观察默认关闭且截图绝不落盘。

### 界面与视觉预览

<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/pet-interactive-preview.png" width="880" alt="Zenbot 桌面宠物交互物理四联实机截图（含左边缘探头微表情、拎起单摆晃动、Q 版星星眼降落伞相识天数与 Agent 对话触发绯红皮肤及猫耳降落伞）" /><br />
  <sub>桌宠物理与 Q 版降落伞实机渲染（屏幕边缘探头微表情 / 拎起单摆晃动 / 星梦星星眼降落伞与相识天数 / Agent 对话触发绯红换肤+猫耳伞）</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/chat-comic-preview.png" width="880" alt="Zenbot 可收缩抽象漫画分镜袖珍聊天窗口四联实机截图（含默认单行紧凑输入、对话控桌宠换肤重力开伞回执、DeepSeek 三步配置指引与暗夜漫志图文对话）" /><br />
  <sub>可收缩漫画分镜袖珍聊天实机渲染（默认单行输入与可折叠顶栏 / Agent 控桌宠回执 / DeepSeek 三步指引 / 暗夜漫志与图片粘贴）</sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/zenbot/zenbot-skins-preview.png" width="880" alt="Zenbot 纯 WebGL 分件 Rig 多配色与坐姿实机渲染预览" /><br />
  <sub>Zenbot 纯 WebGL 分件 Rig 多配色与坐姿实机渲染（极光蓝 / 绯红 Neon / 紫韵坐姿 / 暗夜纯黑）</sub>
</p>

<a id="highlights"></a>

## 核心亮点

| 使用场景 | 提供的能力与设计 |
| :--- | :--- |
| 边缘探头、单摆晃动与可配重力抛掷物理 | 拖近屏幕左右边缘自动贴边探头（露出半边脑袋与 8 段循环微表情、悬停眼神追踪、轻戳眨眼缩头）；长按或拖动拎起触发阻尼单摆晃动与惊慌/委屈表情；支持按甩动力度与重力倍率（0.4x–2.5x 实时可调）高抛反弹并平稳缓冲着陆。 |
| 5 款 Q 版表情降落伞与可扩展状态字段 | 抛向空中缓降时自动撑开 5 款纯矢量 Q 版表情降落伞（极光微笑、元气猫耳 Wink、星梦星星眼、樱花害羞、软绵兔耳），飘带随机刷新相识天数、当前项目与时段心情，并支持自定义字段注册及默认关闭、零落盘的 API 视觉截屏观察。 |
| 全量 Agent 桌宠能力包（对话即演出） | 将 17 种动作（含跳舞、靠边探头）、19 种表情、7 套皮肤、5 款伞面及重力/大小控制统一打包为 pet_action 与 pet_control 工具（同步适配 OpenAI / Anthropic / Gemini Function Calling 与无工具模型 [[action:...]] / [[control:...]] 文本降级），说一句“开心跳一下”或“换绯红皮肤高抛开猫耳伞”即可真实联动并展示执行回执。 |
| 可收缩漫画分镜袖珍聊天（352×488） | 顶栏默认展开且支持一键折叠（+54px 阅读空间），底栏默认单行紧凑输入并可随时展开多行/图片/录音工具，支持 Ctrl+V 直接粘贴图片与拖放图文；切屏升级为 110ms 轻柔淡入（遵循 prefers-reduced-motion），内置极光 / 暖纸 / 暗夜三套漫志配色。 |
| 10+ 国产大模型指引、个人 API 站与纯 Rig 精简打包 | 内置 DeepSeek、智谱 GLM、通义千问、Kimi、豆包、硅基流动、MiniMax、腾讯混元、百度千帆、阶跃星辰自动填址与 1-2-3 分步指引，支持 One API / New API / LiteLLM 个人中转站三协议与本地 Ollama；发布构建聚焦纯 Rig 链路（历史精灵源码已归档至 docs/zenbot/SPRITE_ARCHIVE.md 与 Issue #1）。 |

<a id="start"></a>

## 快速上手

需要 **Node.js 22+**（面向 Windows 桌面环境）；也可直接从 [Releases](https://github.com/17hwliao/zebot/releases/latest) 下载便携版免装 Node 运行。首次打开点击输入区「连接模型」即可直达配置页并完整保留草稿与图片。

```powershell
git clone https://github.com/17hwliao/zebot.git
cd zebot
npm install
npm run chat
# 运行 258 项单元测试、物理探针与 Electron 隔离 UI 探针
npm test
npx electron scripts/probe-pet-physics.cjs
npm run chat:ui-check
```

<a id="boundaries"></a>

## 工程边界与可核验保证

| 环节 | 可核对的证据 | 异常与安全兜底 |
| :--- | :--- | :--- |
| API 密钥存储与跨站隔离 | 主进程通过 Electron safeStorage 加密落盘，绝不向渲染器透传明文 Key；切换站点或域名自动清除旧 Key 继承并拦截跨站提交。 | 未配置 API Key 时可完整体验桌宠探头、抛掷降落伞、7 套换肤、项目浏览与本地草稿，不会伪造回复。 |
| 降落伞截屏观察隐私边界 | privacy.parachuteScreenGlance 默认 false；仅在用户主动勾选且配置可用视觉模型时，以 45 秒冷却、内存态 Buffer 单次直连当前 API，绝不写入磁盘且剥离控制字符与提示注入。 | 未开启或调用失败时自动回退本地相识天数、项目名与时段心情字段，不影响缓降动画。 |
| 外部链接、严格 CSP 与零 innerHTML | 「去获取 Key ↗」仅放行主进程 ALLOWED_EXTERNAL_URLS 白名单 HTTPS 地址；渲染器（含降落伞 SVG 与聊天列表）保持零非白名单 innerHTML 与严格 CSP。 | 非白名单或畸形 URL 在主进程直接拒绝，不调用系统浏览器。 |
| 开源许可边界（Apache-2.0 + AGPL-3.0-or-later） | 原创代码为 Apache-2.0（LICENSE）；动作底座 src/renderer/kit/ 源自 Coopanion 为 AGPL-3.0-or-later，未对其做侵入修改。 | 仅按 Apache-2.0 复用时请排除 src/renderer/kit/；整套分发须遵守 AGPL 源码与通知条款。 |

<a id="faq"></a>

## 常见问题（FAQ）

**第一次打开没有配置 API Key 可以直接玩桌宠吗？**

可以。桌宠 17 种动作、7 套皮肤热切换、边缘探头微表情、拎起晃动与可配重力抛掷、5 款 Q 版降落伞及本地图文草稿全部立即可用；点击输入区「连接模型」即可直达配置页，已有草稿与 Ctrl+V 粘贴的图片会完整保留。

**对话里怎么让 AI 直接控制桌宠做动作、换肤或高抛开伞？**

配置好任意模型后直接用自然语言说即可，例如「开心跳一下」「害羞一下」「跳支舞」「去左边探头」「换绯红皮肤、把重力调到 0.5、高抛开猫耳伞」。Zenbot 自动向 OpenAI / Anthropic / Gemini 注入 pet_action 与 pet_control 工具，不支持函数调用的模型会自动降级为 [[action:...]] / [[control:...]] 文本指令并剥离标记。

**如何接入 DeepSeek、通义千问、Kimi、豆包或个人 API 中转站？**

在「模型 API」顶部快捷入口或分组下拉中选择对应国产服务商，官方地址与推荐模型自动填入，展开「查看配置步骤」可看 1-2-3 实操指引与密钥格式提示；个人中转站（One API / New API / LiteLLM）支持切换 OpenAI 兼容 / Anthropic / Gemini 三协议，粘贴根域名自动补齐 /v1 或 /v1beta 并实时预览端点，本机 Ollama 免填 Key。

**降落伞上的「正在看」截屏观察安全吗？会偷偷截屏吗？**

默认完全关闭（privacy.parachuteScreenGlance = false）。只有你在「窗口、语音与本机记忆」中主动勾选后才会在降落伞缓降时触发，至少间隔 45 秒，截图仅在内存中转为 PNG 发往你配置的 API 并立即清零，不写入硬盘也不上传任何第三方服务器。

<a id="english"></a>

## English Overview

Zenbot (Zebot) is a lightweight, local-first Electron AI desktop pet for Windows powered by a pure WebGL 19-part character rig (17 actions including dance and edge peek, 19 expressions, 7 hot-swappable skins). It features screen-edge peeking with an 8-beat micro-expression director, pickup pendulum physics, configurable gravity (0.4x–2.5x) Shimeji-style throwing, and 5 vector Q-chibi expression parachutes with extensible status ribbons (days met, workspace, time vibe, and opt-in zero-disk vision glance). Its 352x488 Abstract Manga Zine pocket chat window offers a collapsible top bar, default single-line composer, direct Ctrl+V image pasting, 110ms reduced-motion-aware view fades, 3 persistent themes, a full Agent Pet Capability Pack (Function Calling across OpenAI/Anthropic/Gemini plus text-directive fallback for controlling actions, expressions, skins, gravity, scale, peek, and canopy tosses), one-click setup guides for 10+ Chinese LLM providers plus personal API relays and Ollama, encrypted local key storage via Electron safeStorage, and 258 passing automated tests.

## 许可

本项目以 **Apache-2.0 AND AGPL-3.0-or-later** 开源发布，详见 [LICENSE](LICENSE)。
