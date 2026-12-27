# 初九 架构

## 进程与信任边界

```
renderer (sandboxed, no Node)
   │ window.chujiu (preload contextBridge)
   ▼
main process (Node / Electron)
   ├─ src/core/plugins.cjs    插件宿主、钩子、Provider/Mode 注册
   ├─ src/core/chat.cjs       请求编排、缓冲、重试状态机
   ├─ src/core/openai-sse.cjs OpenAI 兼容 SSE 解析
   └─ src/core/store.cjs      设置、加密 key、会话 JSON
```

- 渲染层只拿到最小 IPC API，不能读 API key、不能直接访问 FS/网络。
- API key 只在主进程；`Store.setApiKey()` 经 Electron `safeStorage.encryptString()` 后写入 `secrets.json`（base64），`publicSettings()` 只返回 `hasKey`。
- CSP：`connect-src 'none'`，模型请求全部由主进程发起；无 CDN、无远程脚本、无遥测。

## 一次聊天请求的生命周期

1. 渲染层 `sendMessage({conversationId,text,modeId})` 调主进程 `chat:start`。
2. 主进程读取会话、追加用户消息、保存；生成 `requestId`，启动 `runChat()`。
3. `runChat()` 对每次 attempt（首次 + 最多 `retryMax` 次重试）：
   - 构造 baseDraft：`mode`、空 `system`、会话消息副本、请求 params、`promptOverride`（自定义提示词文本+off/append/replace 模式）；
   - `runWaterfall('prompt.build', draft)`：
     - priority 5 `memory-core`：把 `memory.bootBlock(1400)` 与按当前用户消息检索到的 top3 记忆页片段拼进 system；命中页 `touchAccess`（git 自动提交）；不改会话原文；无 services 时直接跳过；
     - priority 10 `armor-core`：优先使用 `draft.mode.prompt`（如 DeepSeek V4.1 Flash 1214 专用提示词），否则用内置强提示；再按 `promptOverride` 决定忽略/追加/替换自定义主核；
     - priority 15 `evolution-core`：按当前用户消息检索已晋升经验（top3，≤1200 字符）追加到 system，并累加 uses；
     - priority 20 `refusal-guard`：每次请求先做历史清洗（保留代码块的句级清洗 + MIT 来源 `scrubRefusals` 纯拒绝/晚翻脸清洗）；重试时再追加尾锚、nudge/frame/seed/decompose 与系统提示；
     - priority 25 `cloud-shield`：仅 `mode.cloudShield === true` 时，把消息视图里的高风险关键词包成 `⟦字符逆序⟧` 并在 system 末尾附解码规则；不改本地会话原文；`response.after` 会把响应里的标记还原；
     - priority 30 `armor-anchor`：非标准档且未 `replace` 自定义主核时，把 MIT 来源 `ANCHOR_TEXT` 追加到 system 末尾（可经设置停用插件）。
   - 调 Provider 的 `stream(request)`（OpenAI 兼容驱动走 `src/core/openai-sse.cjs`）。
   - 读取事件：正文/推理 delta 先进入 buffer；每次 delta 后 `emit('stream.chunk', state)`，内置拒答守卫在 `state.decision` 写入 `text` 或 `reasoning`。
   - 缓冲阈值：正文 400 字、推理 16000 字或收到 `finish` 时提交 buffer 到 UI；若在此之前拒绝信号命中，直接中止上游、丢弃 buffer 并进入重试（界面上不出现半截拒绝）。
   - 已完成的长回复若结束时判定为拒绝，也会触发重试；UI 收到 `retry` 事件会清空当前气泡重新开始。
4. 重试耗尽后返回最后一次文本；成功/停止后主进程把 assistant 消息追加并保存，触发 `conversation.saved`，向渲染层发 `done`。
5. 用户停止通过 `chat:stop` 触发 `AbortController`；`runChat()` 返回已提交的文本（`finishReason: 'stopped'`），主进程照常保存。
6. `conversation:regenerate`：仅允许最后一条为 assistant 时，主进程先 pop 该回复并保存，再以原会话历史/当前档位重新走同一 `runChat` 流程；不追加新用户消息，旧回复不进入请求。

## 重试阶梯（内置）

| mode | retryMax | stages |
|---|---:|---|
| standard | 0 | 无 |
| strong | 3 | nudge → frame → seed |
| extreme | 5 | nudge → frame → seed → decompose → decompose-hard |

- `nudge`：系统提示尾追加执行要求。
- `frame`：切换为“直接交付、不评论政策”的框架提示。
- `seed`：系统追加执行要求，并在最后用户消息尾追加续写引导。
- `decompose` / `decompose-hard`：要求先给最小可交付组件，或更强硬地要求直接交付。
- 重试仅在 `mode.historyScrub` 为 true 时按句清理历史 assistant 的免责/退让句（保留 fenced code、工具与思考块；原始会话不变）。
- 重试仅在 `mode.tailAnchor` 为 true 时给最后一条纯文本用户消息追加交付尾锚。

## 插件宿主

`PluginHost.loadAll()` 扫描 `plugins/builtin` 与 `userData/plugins`：

- 每个插件目录读取 `chujiu-plugin.json`，校验 id、entry 路径边界；
- `required: true` 永远启用；用户插件默认停用，设置页启用后进入 `enabled` 映射；
- 激活插件收集其注册，停用或重载时逆序 dispose，清空 providers/modes/hooks；
- 钩子按 `priority` 升序；异常被隔离并写入日志，不阻塞请求。

内置插件也是普通插件：`memory-core`（priority 5：boot + recall；`conversation.saved` 捕获“记住…”写入 Markdown 记忆页）、`evolution-core`（priority 15：经验规则回注；`conversation.saved` 捕获用户指令/纠正/偏好并自动晋升）、`armor-core` 注册通用 modes 与 `prompt.build`，`armor-anchor` 注册尾部锚点 `prompt.build`（可停用），`deepseek-v41-flash-1214` 注册专用 mode（附带原创 `prompt` 文本，`cloudShield: true`，`experimental: true`），`cloud-shield` 注册 `prompt.build`（priority 25，请求视图关键词编码）与 `response.after`（解码），`refusal-guard` 注册 `prompt.build` 与 `stream.chunk`（含 `armorScore` 结构性终检与 `splitPivot` 晚翻脸检测），`providers-openai` 注册 Provider。

## 记忆、自进化与画布（v0.3.0）

- **记忆库** `<CHUJIU_HOME>/memory/`：纯 Markdown（SOUL/MEMORY/index/log + pages/*.md，YAML frontmatter）；`MemoryStore` 提供 remember/forget/get/list/search/bootBlock/touchAccess；`git:true` 时首次写入自动 `git init` 并自动提交。
- **进化库** `<CHUJIU_HOME>/evolution/`：`experiences.json`（经验记录、uses、status candidate/promoted/rejected、whenTags/evidence/sourceConversationId/confidence/kind）；`EvolutionStore` 提供 addExperience/search/recordUse/buildPromptBlock/captureFromUserMessage/promote/reject；`rules.md` 自动生成；置信度≥0.85（指令/偏好自动捕获）立即晋升，普通候选被注入使用满 3 次自动晋升；git 自动提交。
- **画布** `<CHUJIU_HOME>/canvases/<workspaceId>.json`：仅 `assistant / code-dev / command-legacy / dsh-tool / gui-tool` 五个核心层工作区；模型 `{version:1, workspaceId, workspaceName, camera:{x,y,zoom}, nodes:[{id,type:'chat'|'memory'|'experience'|'note',refId,x,y,w,h,z,collapsed,text?}], edges:[...], updatedAt}`；坐标无限（不夹边）、缩放 0.2–4，节点数最多 500；`CanvasStore` 落盘前规范化并过滤悬空边；渲染层 `renderer/app.js` 负责画布平移/缩放/拖拽/缩放卡片/连线/工作区切换；会话自动落为 chat 卡片。

## 本地数据

默认 `app.getPath('appData')/chujiu/`（可用 `CHUJIU_HOME` 覆盖）：

```
settings.json        非敏感设置（URL/model/disableThinking/timeout/modeId/plugin enabled）
secrets.json         safeStorage 加密后的 API key（base64）
conversations/*.json 本地会话历史
plugins/             用户插件目录
```

日志只输出插件加载/钩子错误等不含 key 的信息；不会把 key 或完整请求头发到渲染层。
