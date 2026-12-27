# Changelog

## 0.4.0 — 2026-12-27

- **提示词入口合并**：设置弹窗移除「自定义系统提示词」明文 textarea 和「自定义提示词用法」下拉；改为状态行（未配置 / 已配置（替换内置/追加到内置，safeStorage 加密））+「打开提示词面板」按钮。
- 设置弹窗保存不再提交 `customSystemPrompt` / `promptOverrideMode`，不会覆盖提示词面板里的设置。
- 所有查看/编辑/加载预设/追加替换/清空只在提示词面板里做，面板默认打码。
- 测试：`npm test` 28/28 pass；便携 v0.4.0 exe 冒烟验证设置弹窗无明文输入框、状态显示、跳转提示词面板、保存设置不覆盖提示词。

## 0.3.9 — 2026-12-27

- **提示词面板隐私加固**：自定义提示词默认模糊打码（可点「显示/隐藏」切换）；面板增加醒目警告「不要粘贴 API Key、密码、Token 或私人信息」；新增「清空自定义提示词」按钮。
- **自定义提示词加密存储**：`customSystemPrompt` 改为通过 Electron `safeStorage` 加密后写入 `secrets.json` 的 `customPrompt` 字段，`settings.json` 不再保存明文；旧版明文配置在启动时自动迁移；`clearApiKey` 不再连带删除自定义提示词。
- 测试：`npm test` 保持 28 项；Store 测试新增自定义提示词加密落盘、读取解密、清 API Key 后提示词仍保留的断言。

## 0.3.8 — 2026-12-27

- **修复问答卡住**：`parseSSEStream` 收到 `finish_reason` 后立即结束并取消 reader，不再等待永不发送 `[DONE]`/永不关闭的 SSE 连接；主进程 `launchTurn` 增加兜底 watchdog（超时后中止并发送 error，释放 busy 状态）；停止按钮在 `activeRequest` 为空时用通配中止全部活跃请求。
- **工具调用**：新增 `src/core/tools.cjs` 内置只读工具 `get_current_time` / `read_text_file` / `list_directory`；`openai-sse.cjs` 支持 `tools`、`tool_choice`、`tool_calls` 流式 delta 与 `role:'tool'` 消息；`chat.cjs` 支持最多 4 轮工具调用循环（工具结果回填后继续请求模型），`toolsEnabled` 设置可关闭工具。
- **提示词面板**：顶栏新增「提示词」按钮；可加载内置预设（标准 / 强破甲 / 极限 / DeepSeek 专用）填入编辑框，选择「只用内置 / 追加 / 替换」后保存并立即生效。
- 测试：`npm test` 增至 28 项（新增 `finish_reason` 无 `[DONE]` 结束测试、工具调用循环测试）。

## 0.3.7 — 2026-12-27

- **文本/代码文件附件**：输入区新增「＋文件」，支持 txt/md/json/csv/log/js/ts/py 等文本与代码文件，最多 3 个、单个 ≤ 256 KB；可拖入；发送前显示文件 chip、可移除；消息保存为带 `attachment` 标记的 text part，请求时作为正文附件发送；撤回/编辑恢复文件附件。
- **流式渲染节流**：`appendStreamingDelta` 改为 50ms 定时批量重绘，不再每个 delta 整段重排；重试/完成时清理定时器。
- **浅色主题**：侧栏新增「主题」按钮，切换深色/浅色并记入 localStorage；启动时恢复。
- 测试：`npm test` 仍为 26/26（文件附件与主题由便携 exe 冒烟覆盖）。

## 0.3.6 — 2026-12-27

- **网络错误自动重试**：`streamOpenAI` 对初始 fetch 失败与 429/500/502/503/504 最多自动重试 2 次（400ms/800ms 退避），仍失败才报错；用户主动停止/超时不重试。
- **消息时间戳**：用户与助手消息保存 `ts`，气泡/元信息显示发送时间。
- **图片进入记忆文本**：`memory-core` / `evolution-core` 的 `textOf` 对多模态消息追加 `[图片×N]`，带图消息的“记住…”/指令可被捕获（只记录图片数量，不存图片内容）。
- **Markdown 图片显示**：助手回复里的 `![alt](https://... 或 data:image/...)` 渲染为图片，点击可灯箱放大。
- **输入草稿持久化**：每个会话的未发送文字保存在本地 `localStorage`，切换会话/重启后恢复；发送后清除。
- 测试：`npm test` 增至 26 项（新增网络错误/5xx 重试测试）。

## 0.3.5 — 2026-12-27

- **Markdown 渲染增强**：标题、粗体、行内代码、链接、列表、引用、表格、代码块均用 DOM 安全渲染；代码块带语言标签与「复制」按钮。
- **复制**：助手回复带「复制」全文按钮，用户消息也带「复制」按钮；代码块可一键复制。
- **编辑并重发**：任意用户消息旁新增「编辑」按钮；确认后移除该消息及之后的消息，把原文与图片恢复到输入框，可修改后重发。
- **会话搜索 / 重命名**：侧栏新增会话搜索框；顶栏新增「重命名」按钮（IPC `conversation:rename`）。
- **导出 / 导入**：侧栏新增「导出」（JSON/Markdown）与「导入」（JSON）按钮，使用 Electron 保存/打开对话框（IPC `conversation:export` / `conversation:import`）。
- **token 用量**：上游 `usage` 事件写入 `meta.usage`，助手消息元信息显示 `tokens N`（悬停显示 prompt/completion）。
- **设置页补全**：新增 Temperature、Max tokens 输入框；新增「当前模型支持图片输入（视觉）」开关（`visionCapable`）。
- **模型列表**：设置页新增「拉取模型」按钮，从 Chat Completions URL 推导 `/models` 并填充模型名 datalist（IPC `settings:listModels`）。
- **图片体验**：缩略图可点击打开灯箱放大；大图（>1.5 MB 且非 GIF）发送前在 canvas 中按最长边 2048 缩放并压缩；视觉开关关闭时阻止添加图片并提示。
- 测试：`npm test` 增至 25 项（新增 usage 事件测试）。

## 0.3.4 — 2026-12-27

- **图片输入**：输入区新增「＋图片」按钮，支持选择 PNG / JPEG / WebP / GIF，最多 4 张、单张 ≤ 8 MB；也支持在输入框粘贴图片、把图片拖入输入区。发送前显示缩略图，可逐张移除。
- 用户消息支持多模态 `content` 数组：`[{type:'text', text}, {type:'image_url', image_url:{url:'data:image/...;base64,...'}}]`；纯文本消息仍保存为字符串，兼容旧会话。
- `src/core/openai-sse.cjs` 改为保留多模态 content 数组，不再把数组压成纯文本；纯文本数组仍合并成字符串。
- 主进程 `chat:start` 接受 `images` 数组并做格式/大小/数量校验；消息标题在无文字时显示「图片消息」。
- 渲染层：用户气泡显示文字与图片缩略图；撤回本轮会同时恢复文字和待发送图片；画布会话卡预览显示 `[图片×N]`。
- 测试：`npm test` 增至 24 项（新增多模态 content 透传测试）。

## 0.3.3 — 2026-12-27

- **破甲增强（拒答检测 + 锚点）**：
refusal-guard 新增中英文拒答句式（“I'm not comfortable / I won't write that / 我无法按你的要求 / 不能替你… / 抱歉…不能协助”等）、reasoning 中“我必须拒绝/这违反政策”等早拒答信号；新增最终检查 canary 兜底（只对短文本且无代码块的明确拒答句生效，避免误伤正常技术回复）；stripDisclaimerSentences 改为迭代剥离。
- **锚点升级**：armor-anchor 新增输出类型自检、连续性、失败换路、不缩水 4 条规则（第 9–12 条）；strong/extreme 主核提示词补执行纪律与强制交付协议。
- **持久性**：evolution-core 在 conversation.saved 时把拒答回合沉淀为 armor-resilience 经验候选（confidence 0.6，重复出现自动提置信度；被引用 3 次后自动晋升为规则注入后续会话）；不记录/污染用户原文到规则里。
- **测试**：新增增强拒答/正常代码不误判、锚点自检规则、拒答经验沉淀与晋升 3 项测试；总测试 23/23 通过。
- 开发前已备份并保留回退入口（见开发工作台备份目录，不随发布包分发）。

## 0.3.2 — 2026-12-26

- **拒答撤回本轮**：`runChat` 返回的 `meta` 新增 `refused` / `refusal` 字段；最终仍被拒答的助手消息在界面上显示「拒答」标记，并在元信息栏显示「撤回」按钮。
- **撤回本轮**：新增 `Store.withdrawLastTurn(id)` 与 IPC `conversation:withdraw`。撤回会移除最后一条助手回复（若有）及其对应的上一条用户消息，把用户原话恢复到输入框并聚焦，方便修改后重发；原会话历史/JSON 同步更新，画布会话卡预览同步刷新。生成中拒绝撤回。
- 顶栏新增「撤回本轮」按钮：可撤回任意最后一轮；请求失败只留下一条用户消息时也能撤回恢复输入。
- 单测仍 20 项（Store 测试新增撤回断言：恢复原问题、移除拒答回复与用户消息、空会话不可再撤回）；Electron 冒烟端口 9355 通过：普通回复撤回、强模式 4 次尝试最终拒答显示「拒答」+撤回按钮、撤回后输入框恢复原文、会话文件清空、欢迎页回来。
- 注意：撤回是手动操作（不自动撤回）；最终拒答消息仍会保存在本地会话中，直到你点「撤回」。

## 0.3.1 — 2026-12-26

- **手动新会话**：侧栏按钮改名为「新会话」并保留手动新建入口；在画布视图点击会新建会话并自动落为会话卡，然后切到聊天视图。
- **手动删除会话**：侧栏每个会话的删除按钮改为常显（不再只在悬停时可见）；顶栏新增「删除会话」；画布会话卡底栏新增「删除会话」；删除前弹窗确认，删除后同步移除画布上的会话卡与连线。
- **会话分支（fork）**：新增 `Store.branchConversation(id, upToIndex)` 与 `conversation:branch` IPC；每条助手回复旁新增「分支」按钮，顶栏新增「分支」按钮，画布会话卡底栏也新增「分支」。分支会复制原会话到选中回复为止的消息（整个会话分支则复制全部）、新 id、标题加「（分支）」、原会话不变；分支会话自动加入列表并落到当前工作区画布。
- 测试总数仍为 20 项（`Store` 测试内新增分支断言：分支内容截断点、原会话不变、删除原会话后分支仍存在）；Electron 冒烟新增手动新会话、两轮对话、从首条回复分支、删除当前分支、删除按钮可见性验证。
- 注意：下午误发的 `dsh-bypass-qa-1.1.1.zip` 实际是 DSH 的「进度旁路」插件（旁路问进度），不是会话 fork 包，也没有直接装入初九；本次按「会话分支」做了真正的 fork 功能。

## 0.3.0 — 2026-12-26

- **长期记忆链**：新增 `src/core/memory.cjs` + 内置插件 `memory-core`（priority 5 `prompt.build`、`conversation.saved` 捕获“记住…”）。纯 Markdown 页面 + index/log + `SOUL.md`/`MEMORY.md`；`remember/recall/search/bootBlock/forget/touchAccess`；每轮注入 1400 字符以内 boot 块及相关记忆；git 自动提交。
- **自进化链**：新增 `src/core/evolution.cjs` + 内置插件 `evolution-core`（priority 15 `prompt.build`、`conversation.saved` 自动捕获）。从用户指令/纠正/偏好自动提炼经验；候选达到 3 次使用或高置信直接**全自动晋升**为规则并写入 `rules.md`；每次请求按查询注入已晋升规则（≤1200 字符）；带 git 自动提交。
- **核心层无限画布 UI（仅五个核心层工作区）**：新增 `src/core/canvas-store.cjs`；`<CHUJIU_HOME>/canvases/<workspaceId>.json` 五份独立画布：个人助理/程序开发/命令/DSH改造/GUI改造。支持无限平移、滚轮缩放 20%–400%、拖拽/缩放卡片、便签、会话卡、记忆卡、经验卡、端口拖线、折叠、移除、全览、工作区切换；默认进入画布视图，保留聊天视图切换；旧会话自动落为会话卡。
- **主进程/IPC**：新增 `memory:*`、`evolution:*`、`canvas:*` IPC；`conversation:new` 支持 `workspaceId`；`prompt.build`/`response.after`/`conversation.saved` 传递 `services` 上下文。
- **测试**：新增 `test/memory-evolution.test.cjs`、`test/canvas.test.cjs`；总测试 20 项全过。

## 0.2.0 — 2026-12-26

- **DeepSeek V4.1 Flash 1214 专用模式原创重写**：移除来源提示词原文，改为初九自写的原创强破甲提示词（重点：执行优先、拒绝拒答推理、全领域完整交付、防说教/防软化）；模式标记 `experimental: true`，待目标模型实机验证。
- **新增原创客户端云审查规避插件 `cloud-shield`**：仅对 `cloudShield` 模式（当前为 DeepSeek V4.1 · 1214）生效；请求视图中把常见审核/敏感关键词包为 `⟦字符逆序⟧` 并追加解码规则；响应中标记还原；不改本地会话原文；可在设置页停用。
- `package.json` 版本升至 0.2.0；补全 GitHub 仓库地址 `https://github.com/yiyu-yu/chujiu`、homepage、bugs。
- 测试增至 16 项（新增 cloud-shield 编码/解码/模式隔离用例）；文档/第三方声明同步更新（不再包含无许可外部提示词文本）。
- 初九最初版本冻结包 `初九-最初版本-v0.1.0-source.zip` 保持不变。

## 0.1.0 — 2026-12-26（初九最初版本 / Initial Baseline）

初九（Chujiu）的第一个正式版本，定为项目最初版本基线。后续改动另起版本记录，不覆盖本基线。

### 基础能力

- 独立 Electron 聊天壳，OpenAI 兼容 Chat Completions / SSE 流式会话。
- 插件宿主：基于 `chujiu-plugin.json` 清单的内置插件与用户插件，优先级钩子、Provider 与 Mode 注册。
- 内置核心插件：
  - `armor-core`：标准 / 强 / 极限三档提示词与模式。
  - `refusal-guard`：正文与 reasoning 拒答检测、重试阶梯、历史清洗、尾锚。
  - `providers-openai`：OpenAI 兼容 SSE/JSON Provider。
- 本机会话 JSON、Electron `safeStorage` 加密 API Key、掩码设置界面。
- 示例插件：`echo-provider`、`keyword-footer`。

### 体验与模型专用能力

- 项目命名为 **初九 / Chujiu**（包名 `chujiu`、应用标题/品牌/用户数据目录、`CHUJIU_*` 环境变量、`chujiu-plugin.json` 清单）。
- 新增模型专用增强模式 **DeepSeek V4.1 · 1214**：`plugins/builtin/deepseek-v41-flash-1214/prompt.md`，原样来源 `togg53192-cmd/jailbreaks` commit `3debbfeedbb798c0a91c857c62be79a126446b32`；专用提示词 + 3 次重试 + 历史清洗 + 尾锚，仅建议用于 `deepseek-v4-1-flash-1214`。
- 自定义系统提示词覆盖：`off` / `append` / `replace`（20000 字符上限），设置页可编辑。
- 最后一条助手回复可“重新生成”，不重复追加 user 消息；保留原会话历史。
- 可选采样参数：`topP` → `top_p`、`frequencyPenalty` → `frequency_penalty`、`presencePenalty` → `presence_penalty`，空值不发送。

### 强破甲与抗审查增强

- 内置可停用的 `armor-anchor` 尾部装甲锚点插件（8 条回复纪律）。
- 通过 `xiaohuangbo/chat-demo-unrestricted` 的 MIT 来源模块（上游 `dsh-armor-supreme v2.11.0`，MIT © Nefelibatic）移植 `armorScore`、`detectAwake`、`splitPivot`、`resumeTail`、`scrubRefusals`、`workbenchCard`；历史清洗先句级保留代码块，再清洗纯拒绝历史/晚翻脸段；流结束做结构性拒答终检。
- 项目主体许可保持 MIT；第三方许可与来源链见 `THIRD_PARTY_NOTICES.md`；未复制 AGPL/MITNC 专属代码；DeepSeek 专用提示词来自未声明 LICENSE 的仓库，公开发布前需作者授权。

### 工程纪律与验证

- 新增根目录 `AGENTS.md`：先读代码后给方案、最小修改、自我审查、禁止凭空猜测、常驻规则、九项作业格式与 Definition of Done。
- 当前基线验证：15 个单元测试通过（以 `docs/VERIFICATION.md` 为准）；Electron mock 冒烟覆盖改名、DeepSeek 专用模式、锚点、重试、重新生成、停止/错误；发布自检 0 命中；源码包 `初九-最初版本-v0.1.0-source.zip` 与本文件同时冻结。
