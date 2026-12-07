# 袖珍桌宠的 API 与本地记忆

当前产品入口是人物和随人物展开的小弹窗。默认不启动 Codex CLI、不连接网关、不跟随全局聊天；聊天使用用户配置的 API Key，历史写入本机。网关与多 Agent 路由不属于本阶段。

## 数据流

```text
小弹窗 Renderer
  → window.companion 窄接口
  → 主进程 IPC 身份检查
  → CompanionService
  → ApiChatService
  → OpenAI 兼容 / Anthropic / Gemini HTTP API

ApiChatService → ApiMemory → userData/api-memory.json
ApiChatService → PetRuntime → 人物动作 / 表情
```

Renderer 不取得 API Key、任意文件读取、进程启动或通用 RPC 能力。API 请求在主进程发出；附件先由 `ChatService` 导入应用目录，再向 provider 提供不透明附件 ID。

## 主进程接口

- `bootstrap()`：项目、模型、当前 API 配置摘要、进行中任务、待回答请求。
- `api-settings({preset,baseUrl,apiKey?,model})`：校验并保存 API 配置；省略 `apiKey` 时保留原 Key，切换服务商时清除旧 Key。
- `api-test(payload?)`：可传入当前表单的服务商、地址、模型和可选 Key，只读模型列表，不保存配置、不发送聊天消息、不消耗聊天 token；401/403 报 Key 无效，404/405 提示直接发送消息验证。
- `memory-clear()`：有活动回复时拒绝；否则删除本地会话记忆。
- `search-workspaces` / `use-workspace`：本机有限范围目录查找与工作目录选择。
- `threads` / `read` / `create` / `send` / `interrupt` / `select`：本地会话契约，形状与原有小弹窗一致。
- `import-attachment` / `choose-images` / `remove-attachment` / `transcribe`：附件与语音能力始终独立于 API 配置。

## API 服务

`src/main/api-provider.js` 支持：

- OpenAI 兼容 `POST {baseUrl}/chat/completions`（OpenAI、DeepSeek、OpenRouter、Moonshot、Qwen、SiliconFlow、Ollama、自定义）；
- Anthropic `POST {baseUrl}/messages`；
- Gemini `POST {baseUrl}/models/{model}:streamGenerateContent?alt=sse`；
- 文字与图片（data URL / base64 / inlineData），流式文本，停止，超时；
- `pet_action` 工具和 `[[action:dance]]` 文本兜底。

不自动重试发送请求，避免重复计费。失败时先在 UI 显示错误并保留草稿；结果不明时要求刷新核实。

## 本地记忆

- 文件：`userData/api-memory.json`，原子写入，串行队列；
- 上限：200 个会话、每会话 500 轮；按更新时间淘汰最旧项；
- 上下文：最近 20 轮或约 40000 字符，保留当前消息图片，历史图片不重复上传；
- 图片成功发送后由附件服务标记使用并删除本地原文件；失败或结果不明时保留到重试、手动移除或退出清理。

## 动作调用

动作白名单来自 `src/core/actions.js` 的 18 个动作。API 返回工具调用或文字指令后，`ApiChatService` 发出 `pet.action` 给主进程，主进程转到 `PetRuntime`，由状态机设置动作和临时表情。动作记录与助手文字一起写入本地 turn，弹窗显示为“动作 · dance”一类摘要。

## 后续适配

`CompanionService.registerProvider(id, factory)` 仍保留为通用接入点，但当前不注册任何网关 provider。后续接入具体项目时，先读取目标 API 的真实认证、会话标识、图片上传、流式消息、停止和审批契约，只实现匹配的单个 provider；不把本文件的 API 形状当成网关协议。
