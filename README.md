<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/mark-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/mark-light.svg">
    <img src="assets/mark-light.svg" alt="Zenbot" width="112">
  </picture>
</p>

<h1 align="center">Zenbot</h1>

<p align="center"><strong>以桌面人物为入口的单机袖珍 AI 桌宠。</strong></p>

<p align="center">面向个人桌面的轻量 Electron 桌宠：本地 API Key 图文对话、对话式动作触发、多配色热切换与单屏低开销常驻。</p>

<p align="center">
  <a href="#能力"><img alt="Zenbot Rig" src="https://img.shields.io/badge/Rig-15%20Motions%20%C2%B7%207%20Skins-e63946?style=flat&amp;labelColor=080b11" /></a>
  <a href="#快速开始"><img alt="Runtime" src="https://img.shields.io/badge/Node-22%2B%20%C2%B7%20Electron-e63946?style=flat&amp;labelColor=080b11" /></a>
  <a href="#验证"><img alt="Tests" src="https://img.shields.io/badge/Tests-195%20Passing-e63946?style=flat&amp;labelColor=080b11" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-Apache--2.0%20%2B%20AGPL-e63946?style=flat&amp;labelColor=080b11" /></a>
</p>

<p align="center">
  <a href="#能力">能力</a> &nbsp;·&nbsp;
  <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
  <a href="#使用边界">使用边界</a> &nbsp;·&nbsp;
  <a href="#阅读路径">阅读路径</a> &nbsp;·&nbsp;
  <a href="#验证">验证</a> &nbsp;·&nbsp;
  <a href="#维护">维护</a> &nbsp;·&nbsp;
  <a href="#许可">许可</a>
</p>

---

Zenbot 不试图做成重型多 Agent 控制台、远程同步客户端或语音播报器。它只聚焦于桌面上的最小陪伴闭环：常驻人物动画、随人物贴边展开的袖珍聊天弹窗、用户自管 API Key 的图文对话，以及纯本地的会话记忆。

| 轻量常驻 | 对话与动作联动 | 本地可控 |
| :--- | :--- | :--- |
| 单屏锁定与 60 FPS 节流，高刷屏稳定运行；关闭聊天窗口仅隐藏常驻托盘，无任务栏大窗口。 | 支持 OpenAI 兼容、Anthropic 与 Gemini 三类协议，AI 可通过工具或指令标记触发 15 个动作与 19 个表情。 | API Key 经 Electron `safeStorage` 加密存于本机，对话记忆按项目目录隔离保存，不依赖外部网关。 |

<p align="center">
  <img src="docs/zenbot/zenbot-skins-preview.png" alt="Zenbot 多配色与坐姿实机渲染预览（原版极光蓝 / 绯红 Neon / 紫韵蹲姿 / 暗夜纯黑）" width="100%">
</p>

---

## 能力

| 模块 | 入口 | 解决的问题 | 当前状态 |
| :--- | :--- | :--- | :--- |
| **Zenbot 分件 Rig 与多配色** | [`src/renderer/figures/zenbot-rig.js`](src/renderer/figures/zenbot-rig.js) | 19 分件 + 19 表情 + 15 动作，独立坐姿图对齐与手势联动；支持 7 套配色（极光蓝 / 绯红 Neon / 赤陶 / 紫韵 / 玫红橙 / 暗夜纯黑 / 银白）无闪烁热切换，失败自动回退精灵。 | 稳定可用 |
| **袖珍聊天与增量流式** | [`src/renderer/chat.js`](src/renderer/chat.js) | 约 352 × 488 DIP 无边框贴边弹窗，自动择边并按帧跟随人物；支持项目目录搜索、多图粘贴/拖放、增量 DOM 流式更新与按项目隔离草稿。 | 稳定可用 |
| **多协议 API 与本地记忆** | [`src/main/api-provider.js`](src/main/api-provider.js) | 内置 12 个 API 预设（OpenAI、DeepSeek、OpenRouter、Kimi、Qwen、SiliconFlow、Ollama、Anthropic、Gemini 等），支持流式、停止、超时与本地 JSON 原子写入记忆。 | 稳定可用 |
| **状态机与动作队列** | [`src/core/pet-state.js`](src/core/pet-state.js) | 可插拔状态机与有界动作队列，多动作连续到达按序播放并输出执行回执，支持 Windows 离线语音转文字与可选关键词唤醒。 | 稳定可用 |
| **单屏落点与热插拔补偿** | [`src/main/display-layout.js`](src/main/display-layout.js) | 启动按鼠标所在显示器锁定单屏，右键支持切换显示器；显示器热插拔、缩放或旋转后自动夹紧人物与弹窗坐标。 | 稳定可用 |

刻意划清的边界：

- **形象层与动作底座解耦**：`src/renderer/figures/` 负责角色绘制与皮肤贴图，`src/core/pet-state.js` 仅输出归一化状态和动作队列，不绑定特定模型接口。
- **配置与记忆严格隔离**：API Key 留存在主进程加密配置中，不向渲染器透传或打印；更换服务商或 API 地址后不继承旧 Key。
- **历史适配器降级为兼容模块**：原有 Codex rollout 与 WebSocket 网关适配器保留在 `src/adapters/` 中作为历史参考，不再是默认启动入口。

---

## 快速开始

需要 **Node.js 22+**（当前主要面向 Windows 桌面环境）。应用运行后仅在 `%APPDATA%\codex-pet` 写入本地配置、会话记忆与临时附件，不会修改系统全局设置。

```powershell
# 1. 克隆仓库并安装依赖
git clone https://github.com/17hwliao/zebot.git
cd zebot
npm install

# 2. 启动桌宠（仅常驻人物）
npm start

# 3. 启动桌宠并直接展开袖珍聊天弹窗
npm run chat
```

常用交互入口：

| 操作 | 触发方式 |
| :--- | :--- |
| 打开 / 收起袖珍聊天 | 双击人物、点击托盘图标、右键「打开袖珍聊天」或 `Ctrl+Alt+C`（`Esc` 收起） |
| 切换配色皮肤 | 右键人物 →「zenbot 配色 / 服装」或 `Ctrl+Alt+S` 循环切换 |
| 调整人物大小 | 人物上滚轮、右键「人物大小」或弹窗顶部 `−` / `+`（45%–125%，重启保留） |
| 切换所在显示器 | 右键人物 →「显示器」（多屏环境下可见） |
| 手动唤醒 / 完全退出 | `Ctrl+Alt+Space` 唤醒 · 托盘「退出」或 `Ctrl+Alt+Q` 完全退出 |

> 如不想配置 Node.js 环境，可直接从 [Releases](https://github.com/17hwliao/zebot/releases) 下载 Windows 便携版压缩包（`Zenbot-v0.1.0-win32-x64-portable.zip`），解压后双击 `Zenbot.exe` 即可运行。本地自打包可执行 `npm run package:win`；如需重建 Zenbot 配色贴图，可执行 `python scripts/build-zenbot-schemes.py`。

---

## 使用边界

| 场景 | 使用方式与限制 |
| :--- | :--- |
| **未配置 API Key** | 桌宠动画、换肤、缩放、项目目录浏览和本地历史查阅正常可用；发送按钮锁定为「先配置 API」，不会伪造助手回复。 |
| **精灵渲染器模式（`sprite`）** | 用于无 WebGL 或显式回退场景；仅支持默认外观，换肤菜单在 `sprite` 模式下自动隐藏，切回 `auto` 或 `rig` 即可恢复多配色。 |
| **语音输入与唤醒** | 聊天语音依赖本机 Windows 中文语音识别器离线转文字并供编辑后发送；可选关键词唤醒需额外执行 `npm install --include=optional` 与 `npm run voice:model`。 |
| **暂不支持的能力** | 不包含 TTS 语音朗读、多 Agent 网关路由与跨设备同步；已主动移除存在视觉瑕疵的 `dizzy`、`sleep`、`dance` 三个动作。 |
| **高风险或外部联调** | 真实第三方 API 的视觉支持与限流策略因服务商而异；发送超时或结果不明时界面会锁定重复发送并提示先核实记录。 |

---

## 阅读路径

| 主题 | 入口 |
| :--- | :--- |
| 整体状态、动作与窗口设计 | [`docs/DESIGN.md`](docs/DESIGN.md) |
| Zenbot 动作接入与 Rig 基准 | [`docs/zenbot/MOTION_INTEGRATION.md`](docs/zenbot/MOTION_INTEGRATION.md) · [`docs/zenbot/MOTION_PARITY.md`](docs/zenbot/MOTION_PARITY.md) · [`docs/zenbot/RIG_CONTRACT.md`](docs/zenbot/RIG_CONTRACT.md) |
| 历史会话与网关兼容参考 | [`docs/COMPANION-INTEGRATION.md`](docs/COMPANION-INTEGRATION.md) · [`docs/EVENT-PROTOCOL.md`](docs/EVENT-PROTOCOL.md) |
| 第三方动作底座许可说明 | [`src/renderer/kit/NOTICE.md`](src/renderer/kit/NOTICE.md) · [`src/renderer/kit/LICENSE`](src/renderer/kit/LICENSE) |

---

## 验证

本地全套自动化校验（均在隔离临时目录运行，不触碰用户真实配置与 API Key）：

```powershell
# 单元测试（195 项：状态机队列、API 协议、本地记忆、流式增量 DOM、单屏热插拔、Rig 动作与皮肤热切换）
npm test

# Electron 隔离 UI 探针（单屏布局、缩放持久化、目录搜索、图片草稿、模拟流式、焦点隔离与关闭隐藏）
npm run chat:ui-check

# Rig 美术资产与清单一致性校验（需 Python 3 + Pillow + NumPy）
python scripts/check-zenbot-rig-art.py
```

上述检查覆盖本地核心逻辑、Electron 渲染与隔离 UI 交互（GitHub Actions CI 在每次 `push` / `pull_request` 自动执行 `npm test`）；已使用真实 DeepSeek API 完成连接检查、流式文本与 `pet_action` 工具动作触发冒烟，其余第三方服务商视觉与限流策略需按实机环境自行确认。

---

## 维护

- 主分支为 `main`，已配置 GitHub Actions CI（[`.github/workflows/ci.yml`](.github/workflows/ci.yml)）与 Windows 便携版打包脚本（[`scripts/package-win.mjs`](scripts/package-win.mjs)），首个正式发布版本为 `v0.1.0`。
- 修改 Zenbot 配色脚本或分件清单后，需同步执行 `npm test` 与 `python scripts/check-zenbot-rig-art.py`。

```text
codex-pet/
├─ assets/                  # 双主题 SVG 标识、关键词表与 Zenbot 素材（含 7 套配色）
├─ docs/                    # 设计文档、Zenbot Rig 契约与实机验收图
├─ scripts/                 # 配色生成、美术校验、Windows 语音转写与 Electron UI 探针
├─ src/
│  ├─ core/                 # 状态机、动作白名单与有界动作队列
│  ├─ main/                 # Electron 窗口、多屏布局、加密配置、API 适配与本地记忆
│  ├─ preload/              # 受限 IPC 桥接（window.pet / window.companion）
│  ├─ renderer/             # 舞台渲染、Rig 皮肤热切换、增量流式袖珍聊天 UI
│  ├─ adapters/             # 历史 Codex / 网关事件适配器与 mock 源
│  └─ voice/                # 可选本地关键词唤醒模块
└─ tests/                   # 195 项 Node 原生自动化测试
```

---

## 许可

- Copyright (C) 2026 `17hwliao`。本项目有权独立授权的原创代码采用 **`Apache-2.0`** 许可，完整协议见根目录 [`LICENSE`](LICENSE)。
- 动作底座 [`src/renderer/kit/`](src/renderer/kit/NOTICE.md) 源自 [Coopanion](https://github.com/Pal-AI-Lab/Coopanion)，遵循 **`AGPL-3.0-or-later`** 许可，完整上游许可全文见 [`src/renderer/kit/LICENSE`](src/renderer/kit/LICENSE)。
- 当前渲染器直接导入上述组件。分发整套应用时须遵守 AGPL 的相应源码和通知要求。通过网络向用户提供修改版交互服务时，还须按 AGPL 第 13 条向这些用户提供相应源码。仅按 Apache-2.0 复用时，请排除该组件及其衍生代码。
