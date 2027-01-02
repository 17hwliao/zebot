<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/readme-mark.svg" width="96" height="96" alt="Zenbot 红蓝折角 Z 字标志" />
</p>

# Zenbot（Zebot）· Windows 双引擎 AI 桌宠

[![Dual Engine · WebGL Rig + Sprite v2](https://img.shields.io/badge/Dual%20Engine-WebGL%20Rig%20%2B%20Sprite%20v2-1D63DC?style=flat&labelColor=171A24)](#engines)
[![Motions · 42 Multi-Frame · 19 Faces · 7 Skins](https://img.shields.io/badge/Motions-42%20Multi--Frame%20%C2%B7%2019%20Faces%20%C2%B7%207%20Skins-1D63DC?style=flat&labelColor=171A24)](#highlights)
[![Physics · Edge Peek · 5 Chibi Parachutes](https://img.shields.io/badge/Physics-Edge%20Peek%20%C2%B7%205%20Chibi%20Parachutes-D63D2E?style=flat&labelColor=171A24)](#highlights)
[![Tests · 305 Passing](https://img.shields.io/badge/Tests-305%20Passing-13724B?style=flat&labelColor=171A24)](#boundaries)
[![Release · v0.2.0](https://img.shields.io/badge/Release-v0.2.0-1D63DC?style=flat&labelColor=171A24)](https://github.com/17hwliao/zebot/releases)
[![License · Apache-2.0 + AGPL](https://img.shields.io/badge/License-Apache--2.0%20%2B%20AGPL-49566B?style=flat&labelColor=171A24)](LICENSE)

把 Zenbot 拎到屏幕边缘，它会探出头来。向上高抛，看它撑开 5 款 Q 版降落伞中的一款。按 **Ctrl+Alt+C** 打开 352×488 的袖珍聊天窗，还可以直接对它说「坐下来，笑着招招手」。

Zenbot 是一款本地优先的 Electron 桌宠。WebGL Rig 用骨骼驱动动作，Sprite v2 用 42 张精绘动作帧演出，两种引擎都支持坐姿联动和 7 套皮肤。无需配置模型即可玩桌宠。想用对话控制动作、表情和渲染器时，可从 10+ 国产模型服务预设、个人 API 中转站或本机 Ollama 开始。v0.2.0 可在应用内检查更新和下载新版本。

**[下载 Windows 便携版](https://github.com/17hwliao/zebot/releases/latest)** · [快速开始](#start) · [双引擎对比](#engines) · [核心能力](#highlights) · [常见问题（FAQ）](#faq)

> 默认便携包只含 Rig。想用 Sprite v2，请运行源码或使用含精灵资源的构建。API Key 使用 Electron `safeStorage` 在本机加密保存。降落伞截屏观察默认关闭，开启后截图仅在内存中处理并发送给所选模型服务。原创代码与动作底座分别适用 Apache-2.0 和 AGPL-3.0-or-later，详见[许可](#license)。

## 实机预览

<img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/dual-engine-preview.png" width="880" alt="Zenbot 双引擎实机四联图，展示 Sprite v2 偶像舞、坐姿招手、WebGL Rig 坐姿骨骼联动和绯红 Neon 配色" />

<img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/pet-interactive-preview.png" width="880" alt="Zenbot 物理交互实机四联图，展示屏幕边缘探头、提起时的单摆、星星眼降落伞和换肤后高抛开猫耳伞" />

<img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/chat-comic-preview.png" width="880" alt="Zenbot 袖珍漫画聊天实机四联图，展示收缩栏、对话控制桌宠、DeepSeek 配置指引及暗夜主题图文消息" />

<a name="start"></a>

## 快速开始

**直接使用**　从 [Releases](https://github.com/17hwliao/zebot/releases) 下载适合的 Windows x64 便携包，完整解压后运行 `Zenbot.exe`。右键桌宠可以选择动作与配色。打开聊天窗，点击「连接模型」即可配置 API。

**从源码运行**　在 Windows 安装 Node.js 22 或更高版本，在 PowerShell 中执行以下命令。

```powershell
git clone https://github.com/17hwliao/zebot.git
cd zebot
npm ci
npm start
```

| 快捷键 | 用途 |
| --- | --- |
| Ctrl+Alt+C | 打开聊天 |
| Ctrl+Alt+S | 切换到下一套皮肤 |
| Ctrl+Alt+P | 显示或隐藏桌宠 |
| Ctrl+Alt+Q | 退出应用 |

<a name="engines"></a>

## 双引擎渲染对比（WebGL Rig vs Sprite v2）

| | WebGL Rig · 默认 | Sprite v2 · 精灵原画 |
| --- | --- | --- |
| 动作 | 19 个分件，转身时调整透视，360° 旋身时交换肢体前后层次 | 79 张预解码资源，含 42 张多帧动作图。走跑各 4 帧，偶像舞 6 帧 |
| 坐姿 | 静坐时使用抱膝原画，招手等动作启用可动骨骼，双膝移至裙摆前方 | 6 组坐姿动作共 16 帧。静坐时可换表情、眨眼及说话 |
| 皮肤 | 切换分件贴图，保留动作状态 | 选择性调整冷色区域，保留线稿与高光 |
| 本次启动 | `npx electron . --zenbot-rig` | `npx electron . --zenbot-sprite` |
| Agent 参数 | `pet_control({ renderer: "rig" })` | `pet_control({ renderer: "sprite" })` |
| Windows 打包 | `npm run package:win` | `node scripts/package-win.mjs --with-sprite` 同时包含两种引擎 |

在托盘或桌宠右键菜单中选择 **zenbot 渲染器**，下次启动沿用该选择。「自动」优先使用 Rig。命令行参数仅影响本次运行。两种打包命令共用输出路径，如需同时保留两个版本，请先移走上一次的包和校验文件。

<a name="highlights"></a>

## 核心能力

| 想做什么 | 操作与效果 |
| --- | --- |
| 和桌宠互动 | 拖到屏幕边缘看 8 段探头微表情。长按提起看单摆晃动，按甩动力度抛出，重力可调至 0.4–2.5 倍 |
| 让它开伞 | 缓降时可见 5 款 Q 版表情伞。伞下飘带轮换相识天数、当前项目和时段心情，也支持扩展字段 |
| 用对话控制桌宠 | Agent 通过 `pet_action` 和 `pet_control` 调用 17 种动作、19 种表情，切换引擎和皮肤，调节重力、大小（0.4–1.4 倍）或指定探头方向和伞面 |
| 把聊天窗留在桌角 | 可折叠顶栏和输入区，Ctrl+V 粘贴图片，也能拖入图片或使用语音转写。极光、暖纸、暗夜三套配色，110 ms 淡入遵循减少动态效果设置 |
| 连接模型 | 国产服务预设提供地址、推荐模型和分步指引。个人中转站支持 OpenAI 兼容、Anthropic 和 Gemini 三种协议 |
| 获取新版本 | v0.2.0 内置更新器可检查 GitHub Releases，下载便携包并定位文件。保留原版本，解压新包后再运行 |

### 常用命令

```powershell
npm run chat
npm test
npx electron scripts/probe-pet-physics.cjs
npx electron scripts/probe-pet-physics.cjs --force-prefers-reduced-motion
npm run chat:ui-check
```

<a name="boundaries"></a>

## 工程边界与可核验保证

| 环节 | 行为与限制 |
| --- | --- |
| 本地数据 | 项目、对话和草稿在本机管理。联网聊天时，所选服务会接收请求内容和随消息发送的图片。切换 API 站点时应重新填写密钥 |
| 截屏观察 | `privacy.parachuteScreenGlance` 默认关闭。主动开启后，缓降可触发截屏，调用间隔至少 45 秒。应用不把截图写入磁盘，调用失败回到本地字段 |
| 页面安全 | 渲染器使用 CSP，聊天消息与伞面文字通过 DOM 构建，不使用 `innerHTML` 注入内容。获取 Key 的外链由主进程校验 HTTPS 白名单 |
| 更新完整性 | 下载时计算 SHA-256。若发布页提供受支持的校验清单，则比对对应文件摘要，缺项或不匹配时中止。未提供清单时无法验证发布方摘要 |
| 测试范围 | 本阶段 305 项自动化测试通过。Electron 探针另行验证双引擎、物理交互及聊天窗口，模型响应与桌面观察输入由探针模拟 |

<a name="faq"></a>

## 常见问题（FAQ）

**第一次打开没有配置 API Key 可以直接玩桌宠吗？**

可以。先试试换肤、边缘探头或高抛开伞。要开始对话时，点击输入区的「连接模型」，已有草稿与图片会保留。没有可用模型时不会生成虚假回复。

**WebGL Rig（骨骼）和 Sprite v2（精灵原画）两个引擎怎么切换，有什么区别？**

打开右键菜单的「zenbot 渲染器」。喜欢连续的肢体动作可以选 Rig，喜欢逐帧画出的表情和舞姿可以选精灵。精灵选项不可用时，请检查是否使用了默认精简包，参见[双引擎对比](#engines)。

**对话里怎么让 AI 直接控制桌宠切换引擎、做动作、换肤或高抛开伞？**

连接模型后试试「切换到精灵原画」「开心地跳一下」或「换绯红皮肤，高抛开猫耳伞」。模型可通过工具调用执行操作。部分不支持工具调用的模型可使用文本指令降级，执行效果取决于模型是否返回有效指令。

**如何接入 DeepSeek、通义千问、Kimi、豆包或个人 API 中转站？**

打开「模型 API」，选择服务商，展开「查看配置步骤」，核对自动填入的地址和模型，填写 Key 后保存。使用 One API、New API 或 LiteLLM 时，选个人中转站并按站点提供的协议填写地址，核对端点预览。本机 Ollama 可以免填 Key。

**降落伞上的「正在看」截屏观察安全吗？应用内更新会校验安装包完整性吗？**

截屏观察默认关闭。开启后，当前屏幕可能包含的私人信息也会发送给配置的模型服务，处理敏感内容时请保持关闭。更新器有匹配的校验清单时才会核验 SHA-256。仅计算本地摘要无法证明文件来自发布者。

## English Overview

Zenbot (Zebot) is a local-first Electron desktop pet for Windows. Choose the default 19-part WebGL rig or run the full build for Sprite v2, with 42 hand-drawn frames across multi-frame animations. Both engines support seated gestures, 19 expressions and seven skins. Drag the pet to a screen edge or toss it to open one of five parachutes.

The compact chat window supports images, Ollama and remote model APIs. An agent can change the renderer, trigger actions and adjust physics. Screen observation is off by default. The v0.2.0 in-app updater checks GitHub Releases and verifies downloads when a checksum manifest is available. This revision passed 305 automated tests.

<a name="license"></a>

## 许可

原创代码采用 Apache-2.0。动作底座 [src/renderer/kit/](src/renderer/kit/) 源自 Coopanion，适用 AGPL-3.0-or-later。单独复用 Apache-2.0 部分时请排除该目录。整套应用分发须遵守相应的源码和通知要求，详见 [LICENSE](LICENSE)。
