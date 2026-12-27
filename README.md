<p align="center">
  <img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/readme-mark.svg" width="88" height="88" alt="Zenbot" />
</p>

# Zenbot · 单机袖珍 AI 桌宠与漫画分镜聊天

<p align="center">
  <a href="#highlights"><img alt="Zenbot Rig" src="https://img.shields.io/badge/Rig-15%20Motions%20%C2%B7%207%20Skins-1d63dc?style=flat&labelColor=171a24" /></a>
  <a href="#start"><img alt="Runtime" src="https://img.shields.io/badge/Node-22%2B%20%C2%B7%20Electron-d63d2e?style=flat&labelColor=171a24" /></a>
  <a href="#boundaries"><img alt="Tests" src="https://img.shields.io/badge/Tests-219%20Passing-166534?style=flat&labelColor=171a24" /></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-Apache--2.0%20%2B%20AGPL-49566b?style=flat&labelColor=171a24" /></a>
</p>

Zenbot（Zebot）是一款面向个人 Windows 桌面的轻量单机 Electron AI 桌宠：集成 19 分件 WebGL 桌宠（15 动作 · 19 表情 · 7 套皮肤热切换）、352×488 抽象漫画分镜袖珍聊天窗口（极光漫志 / 暖纸漫志 / 暗夜漫志三配色，带 16×10 像素切屏与按钮轻触声）、10+ 主流国产大模型自动填址与分步获取指引，以及支持 OpenAI 兼容 / Anthropic / Gemini 三协议的个人 API 中转站与本地 Ollama 接入。

<p align="center">
  <strong><a href="https://github.com/17hwliao/zebot/releases/latest">下载 Windows 便携版 (Releases)</a></strong>
  · <a href="#start">快速开始</a>
  · <a href="#highlights">模型与 API 配置指引</a>
  · <a href="#faq">常见问题（FAQ）</a>
</p>

> 原创代码采用 Apache-2.0 许可；动作底座 src/renderer/kit/ 源自 Coopanion 并遵循 AGPL-3.0-or-later，分发整套应用须遵守相应源码与通知要求。API Key 仅经 Electron safeStorage 加密保存于本机，不上传任何第三方中转服务器。

### 界面与视觉预览

<table>
  <tr>
    <td valign="top" width="50%"><img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/assets/chat-comic-preview.png" width="400" alt="Zenbot 抽象漫画分镜袖珍聊天窗口四联实机截图预览（含极光漫志、尖尾对话气泡、DeepSeek 三步配置指引与暗夜漫志）" /><br /><sub>抽象漫画分镜袖珍聊天实机渲染（极光待命 / 尖尾对话泡 / 国模三步配置指引 / 暗夜漫志）</sub></td>
    <td valign="top" width="50%"><img src="https://raw.githubusercontent.com/17hwliao/zebot/main/docs/zenbot/zenbot-skins-preview.png" width="400" alt="Zenbot 桌面宠物多配色与坐姿 WebGL 分件 Rig 实机渲染预览" /><br /><sub>Zenbot 分件 Rig 多配色与坐姿实机渲染（原版极光蓝 / 绯红 Neon / 紫韵蹲姿 / 暗夜纯黑）</sub></td>
  </tr>
</table>

<a id="highlights"></a>

## 核心亮点

| 使用场景 | 提供的能力与设计 |
| :--- | :--- |
| 抽象漫画分镜袖珍聊天（352×488） | 采用非方正折角 SVG 安全盒与固定像素指向尖尾气泡、漫画网点背景、五类斜切/箭头语义按钮、16×10 像素网格切屏与按钮轻触声；提供「极光漫志 / 暖纸漫志 / 暗夜漫志」三套配色并跨重启持久化。 |
| 10+ 国产大模型自动填址与分步指引 | 内置 DeepSeek、智谱 GLM、通义千问（阿里云百炼）、Kimi、豆包（火山方舟 Ark）、硅基流动、MiniMax、腾讯混元、百度千帆、阶跃星辰；切换即自动填入官方地址与推荐模型，展开「查看配置步骤」可看 1-2-3 实操步骤与密钥格式提示，白名单外链直达官方控制台。 |
| 个人 API 站 / 中转站与本地 Ollama | 支持 One API / New API / LiteLLM 等个人中转站与自定义端点：自由切换 OpenAI 兼容 / Anthropic / Gemini 三协议，粘贴根域名自动补齐 /v1 或 /v1beta 并实时预览请求端点，支持一键拉取模型、本机回环免 Key 与高级参数调节。 |
| Zenbot WebGL 分件 Rig 与动作联动 | 19 分件 + 19 表情 + 15 动作 + 7 套配色无闪烁热切换（失败自动回退精灵）；AI 可在对话中通过工具或指令标记实时触发挥手、跳跃、点头等动作，单屏 60 FPS 低开销常驻。 |
| 本机优先与安全边界 | API Key 经 Electron safeStorage 加密存盘、更换站点不继承旧 Key、防跨站密钥误发；对话记忆按项目目录原子写入本机，支持多图粘贴拖放与 Windows 离线语音转文字。 |

<a id="start"></a>

## 快速上手

需要 **Node.js 22+**（当前面向 Windows 桌面环境）；也可直接从 [Releases](https://github.com/17hwliao/zebot/releases/latest) 下载便携版压缩包免装 Node 运行。首次打开若未配置模型，点击输入区「连接模型」即可直达配置页并保留草稿。

```powershell
git clone https://github.com/17hwliao/zebot.git
cd zebot
npm install
npm run chat
# 运行 219 项单元测试与 Electron 隔离 UI 探针
npm test
npm run chat:ui-check
```

<a id="boundaries"></a>

## 工程边界与可核验保证

| 环节 | 可核对的证据 | 异常与安全兜底 |
| :--- | :--- | :--- |
| API 密钥存储与跨站隔离 | 主进程通过 Electron safeStorage 加密落盘，绝不向渲染器透传明文 Key；切换站点或域名自动清除旧 Key 继承并拦截跨站提交。 | 未配置 API Key 时可正常体验桌宠动画、换肤、项目浏览与本地草稿，不会伪造回复。 |
| 外部链接与严格 CSP | 「去获取 Key ↗」仅放行主进程 ALLOWED_EXTERNAL_URLS 白名单 HTTPS 地址；渲染器采用零 innerHTML 与严格 CSP。 | 非白名单或畸形 URL 在主进程直接拒绝，不调用系统浏览器。 |
| 发送失败与结果不明保护 | 流式断线或超时自动标记 uncertain 锁定重复发送并保留草稿与附件，防重复扣费。 | 刷新核实对话记录或新建对话即可安全恢复。 |
| 开源许可边界 | 原创代码为 Apache-2.0（LICENSE）；动作底座 src/renderer/kit/ 源自 Coopanion 为 AGPL-3.0-or-later。 | 仅按 Apache-2.0 复用时请排除 src/renderer/kit/；整套分发须遵守 AGPL 源码与通知条款。 |

<a id="faq"></a>

## 常见问题（FAQ）

**第一次打开没有配置 API Key 可以直接用吗？**

可以。桌宠动画、7 套配色热切换、缩放拖拽、项目目录搜索与本地图文草稿全部立即可用；输入区主按钮为可点击的「连接模型」，点击或按 Enter 直接跳转到「模型 API」视图，已有草稿与待发图片会完整保留。

**如何接入 DeepSeek、通义千问、Kimi、豆包等国产大模型？**

在「模型 API」顶部快捷按钮或分组下拉中选择对应国产服务商，官方兼容地址和推荐模型会自动填入；点「去获取 Key ↗」直达官方控制台，展开「查看配置步骤」即可查看 1-2-3 实操指引（如豆包火山方舟 ep-xxx 推理接入点说明、阿里云百炼地域提示）。

**支持 One API / New API 等个人中转站或本地 Ollama 吗？**

完全支持。选择「个人 API 站 / 中转站」或「自定义接口」，自由切换 OpenAI 兼容、Anthropic 或 Gemini 协议，直接粘贴根域名会自动补齐 /v1 或 /v1beta 并实时预览请求端点，点击「拉取模型」可一键获取站点可用模型列表；本机 Ollama 或 localhost / 127.0.0.1 服务支持免填 API Key。

**API Key 和聊天记录会上传到作者服务器吗？**

不会。Zenbot 是纯本地单机应用，不依赖任何第三方网关或云端同步；API Key 使用 Electron safeStorage 加密保存在本机 %APPDATA%\codex-pet，聊天记录按项目目录保存在本机 JSON 中，仅在用户手动发送消息或点击测试/拉取模型时直连你配置的服务商。

<a id="english"></a>

## English Overview

Zenbot (Zebot) is a lightweight, local-first Electron AI desktop pet for Windows featuring a 19-part WebGL character rig (15 motions, 19 expressions, 7 hot-swappable skins) paired with a 352x488 Abstract Manga Zine pocket chat window (Aurora / Reading / Studio themes with pixel-grid transitions, folded directional speech bubbles, and button tactile sound). It includes one-click auto-filled endpoints and step-by-step setup guides for 10+ major Chinese LLM providers (DeepSeek, Zhipu GLM, Qwen/DashScope, Kimi/Moonshot, Doubao/Volcengine Ark, SiliconFlow, MiniMax, Tencent Hunyuan, Baidu Qianfan, StepFun), full personal API relay station configuration (OpenAI-compatible, Anthropic, Gemini protocols with URL normalization and live model discovery), local Ollama support, encrypted local API key storage via Electron safeStorage, and 219 passing automated tests plus isolated Electron UI probes.

## 许可

本项目以 **Apache-2.0 AND AGPL-3.0-or-later** 开源发布，详见 [LICENSE](LICENSE)。
