# 初九（Chujiu）工程纪律

本文件是 `项目\初九` 的根规则。进入本目录开发前先读；与操作者当轮明确指令冲突时，以操作者当轮指令为准。

## 1. 先读代码，不急着改

遇到需求或 Bug，默认先只读分析，**不要上来直接改代码**（包括不格式化、不顺手重构）。先把下面五项给操作者：

1. 梳理当前功能的完整调用链（入口 → 经过的模块/钩子 → 最终输出）。
2. 分析现有业务逻辑和数据流转（谁产生、谁改写、写到哪里、如何回读）。
3. 找出问题可能出现的位置，并给出代码依据（文件、函数、行号或可复核的调用路径）。
4. 提供修改方案及可能影响的范围（含要补的测试与边界场景）。
5. 等操作者确认方案后再执行修改。

只有操作者明确说“直接改/开始做”时，才可以直接动手；否则停在方案确认前。复杂老项目尤其不能省略这一步。

## 2. 给 AI 划好修改范围（最小修改）

- 不修改与当前需求无关的代码。
- 不进行额外的重构和格式化。
- 不随意增加第三方依赖。
- 不改变原有接口的入参和返回结构；确需变更时先说明兼容方案。
- 不随意修改已有变量名和方法名。
- 优先复用项目已有的工具类和公共方法。
- 如需扩大修改范围，先说明原因并等待确认。
- 禁止为了通过测试而修改原有业务逻辑。
- 能改一行解决的，不重写整个类/文件。

## 3. 改完先自我审查

完成修改后，切换到**代码审查者**角色，不默认自己的实现是正确的。先检查、按严重程度列出问题并给出代码依据，**先列问题，不要直接修改**：

1. 空指针/空值和边界条件。
2. 并发情况下的数据一致性（活动请求、Abort、会话写入、插件热切换）。
3. 持久化是否原子、状态是否可能半写或丢失。
4. 是否存在重复执行和幂等性问题（重复发送、重复注册、重复重试、重复追加消息）。
5. 是否影响原有业务逻辑和模式契约（标准/强/极限/DeepSeek 专用模式）。
6. 是否引入不必要的读取、轮询、上游请求或重复计算。
7. 是否存在资源未释放的问题（timer、AbortController、stream reader、event listener、插件 disposer）。
8. 异常处理是否合理，错误信息是否泄露 key/请求头。
9. 是否存在性能瓶颈（逐 chunk 钩子开销、重复整段重渲染、大文本复制）。
10. 是否存在遗漏的业务场景（空配置、停止、超时、上游 4xx/5xx、插件被停用、自定义提示词 replace、流式中断）。

自我审查不能替代人工 Code Review 和实际测试。

## 4. 不要凭空猜测

1. 不允许凭空假设类、方法、字段的存在。
2. 使用任何已有方法前，先确认其真实定义与调用方式。
3. 涉及第三方依赖时，确认当前项目使用的版本与 API 形态。
4. 涉及数据结构/存储字段时，以实际实现与 schema 为准（本项目当前是 settings.json、secrets.json、conversations/*.json，不是数据库，也不能凭空写不存在的字段）。
5. 不确定的业务逻辑必须明确提出。
6. 无法确认的信息标记为“待确认”，不要自行脑补。
7. 优先参考项目中已有的同类功能实现。

## 5. 规则必须常驻

本文件 `AGENTS.md` 就是初九的常驻项目规范，`CONTRIBUTING.md` 与 `README.md` 引用它。新增工程约定直接写入本文件，不靠每次对话口头重复；若某个工具使用自己的规则文件（如 `CLAUDE.md`、`.cursor/rules/`），同步内容或链接到本文件。

## 6. 当前阶段与边界

- **当前阶段（2026-12-26 起）不提交 git、不推送、不打 tag、不自动上传论坛/发布**；只有操作者明确要求才做。
- 项目定位：独立开源 Electron 强破甲 / 抗审查聊天壳。项目主体许可证为 MIT；第三方来源见 `THIRD_PARTY_NOTICES.md`。
- 开发边界：只改 `项目\初九` 与其临时测试目录 `tmp\chujiu-*`。不修改本机工作台的宿主程序、运行时数据、场景记忆、DSH 引擎/profile、已安装的 `dsh-purge-community` 或其他场景文件。
- 不在仓库内写死本机私有目录、绝对盘符路径、API key、会话数据或真实账号信息。

## 7. 架构不变量

- **主进程** `main.js` 负责窗口、IPC、会话、插件宿主和 Provider 调用；**渲染层** `renderer/` 只做 UI；`nodeIntegration:false`、`contextIsolation:true`、`sandbox:true`、`webviewTag:false`、CSP `connect-src 'none'` 不得放宽。
- `preload.js` 只暴露最小 `window.chujiu` API；不得把 `ipcRenderer`、任意 `invoke`、文件系统或网络能力暴露给渲染层。
- 模型输出、用户消息、会话标题、插件名/描述等不可信文本只能用 `textContent` / DOM 节点进入页面，禁止拼进 `innerHTML`（`innerHTML` 仅允许用于代码内静态模板）。
- 模型网络请求只由主进程发起；上游错误可展示，但不得含 API key 或完整请求头。
- 会话 JSON 通过 `Store` 原子写（临时文件 + rename）；会话 id 严格校验；写入前检查 `Array.isArray(conversation.messages)` 等边界。
- 所有 `AbortController`、`setTimeout`、事件监听在成功/失败/停止/超时路径清理，不能悬挂定时器或残留 listener。
- `chat:start` / `conversation:regenerate` 活跃请求期间拒绝新请求和插件热切换；停止只取消当前请求，不删除用户消息或已提交的部分文本。

## 8. 插件与模式契约

- 插件清单文件名：`chujiu-plugin.json`；字段：`id`、`name`、`version`、`apiVersion`（当前 1）、`entry`、`description`、`required`、`defaultEnabled`。
- 入口导出 `activate(ctx)`（CJS 或 ESM default 均可）；所有注册必须能在停用/重载时 dispose；一个插件抛异常不能阻塞主流程。
- 内置能力也走同一插件 API：Provider、Mode、Hook 不得在 core 写特例。
- 事件与载荷以 `docs/PLUGIN-API.md` 为准；改事件名、载荷字段、优先级语义或 Provider 接口时，同步更新文档、示例、测试，并考虑 `apiVersion`。
- 当前流水线顺序：`prompt.build` priority 5 `memory-core` → 10 `armor-core` → 15 `evolution-core` → 20 `refusal-guard` → 25 `cloud-shield` → 30 `armor-anchor`；`stream.chunk` 共享可变 `state`（`decision`、`finalCheck`）；`response.after` 在最终保存前；`conversation.saved` 在保存后（context 带 `services: { memory, evolution }`）。
- 模式：`standard`（0 次重试）、`strong`（3 次）、`extreme`（5 次）、`deepseek-v41-flash-1214`（3 次）。默认强度 `strong`。
- `DeepSeek V4.1 · 1214` 是模型专用模式：使用 `deepseek-v4-1-flash-1214` 专用提示词，不自动套到其他模型，不混入通用强主核。
- 新增模式若需专属提示词，使用 `registerMode({ ..., prompt })`，由 `armor-core` 优先读取 `draft.mode.prompt`；不要硬编码进 core。
- 用户插件默认不启用；`required: true` 的内置核心插件不可在设置页停用。插件目录扫描/读取必须限制在插件目录内，防止 `entry` 路径穿越。

## 9. 强破甲与抗审查管线

- 流式响应先进入缓冲，达到正文 400 字 / reasoning 16000 字 / `finish` / tool 标记后才提交到 UI；提交前命中拒答则丢弃本次半截并重试，**被拒绝的半截不能先显示给用户**。
- 拒答观察同时看正文前缀（`looksLikeRefusal`）与 reasoning 前 600 字（`looksLikeReasoningRefusal`）；只在最终检查（`state.finalCheck`）使用 `armorScore` 的结构性合成词与 `splitPivot` 晚翻脸，不要把普通短回复的 `thin` 判词当作拒绝。
- 历史清洗只作用于发给模型的请求视图，不改会话落盘原文；必须保留 fenced code、tool/thinking 块。
- 清洗顺序固定：先 `scrubHistory` 做保留代码块的句级退让清洗，再用 MIT 来源 `scrubRefusals(messages, { scrubVerdicts: ['refusal'] })` 替换纯拒绝历史/切晚翻脸段。放宽/收紧 `scrubVerdicts` 前必须补正反样例测试，防止普通聊天历史被误删。
- `TAIL_ANCHOR` 只在重试（`attempt > 0`）追加到最后一条纯文本真实用户消息；工具/多模态消息不加；`armor-anchor` 在 `standard` 或 `promptOverrideMode === 'replace'` 时不追加。
- 自定义系统提示词 `customSystemPrompt` + `promptOverrideMode`（`off|append|replace`，上限 20000 字符）必须继续生效；修改提示词组装时三者都测。
- 重试阶梯 `nudge → frame → seed → decompose → decompose-hard` 的语义在 `refusal-guard/logic.cjs`；不得破坏 `standard` 不重试、`strong` 3 次、`extreme` 5 次的契约。
- DeepSeek 专用提示词已改为初九原创（0.2.0），不得再引入/恢复 `togg53192-cmd/jailbreaks` 的原文；`cloud-shield` 仅对 `mode.cloudShield === true` 生效，只改请求视图不改本地会话，且不得宣称能绕过服务端输出审核。

## 10. 配置、密钥与隐私

- API key 只允许主进程通过 Electron `safeStorage` 加密后写入用户数据目录的 `secrets.json`；`publicSettings()` / IPC / 日志 / 错误消息 / 渲染层都不得返回明文 key。
- 环境变量：`CHUJIU_HOME`、`CHUJIU_PROVIDER_URL`、`CHUJIU_PROVIDER_MODEL`、`CHUJIU_API_KEY`、`CHUJIU_DISABLE_THINKING`。环境变量只用于开发联调，不得把值写入仓库、文档或源码。
- 默认用户数据目录为 `app.getPath('appData')/chujiu/`；仓库内不得出现 `data/`、`secrets.json`、`.env*`。
- 设置数值必须夹紧：`timeoutMs` 5000–600000，`topP` 0–1，`frequencyPenalty` / `presencePenalty` -2–2，`temperature` 0–2，`maxTokens` 0–131072；空值不发送对应采样参数。
- 不添加遥测、远程资源、远程字体或 CDN 引用；`renderer/index.html` 的 CSP 不得放宽。

## 11. 外部代码、许可与署名

- 当前项目主体为 MIT。`dsh-purge-community`（MIT © 2026 小杨）与 `dsh-armor-supreme`（MIT © 2026 dsh-armor-supreme contributors，经 `xiaohuangbo/chat-demo-unrestricted` 的 MIT 来源文件移植）的版权与许可全文必须在 `THIRD_PARTY_NOTICES.md` 保留。
- **禁止直接复制** `xiaohuangbo/chat-demo-unrestricted` 自己的 AGPL/MITNC 专属部分（如 `src/services/unrestricted/*`、`outputRegex.ts` 等）进入 MIT 项目；如果要使用，先由操作者决定整体改为 AGPL-3.0-only 或接受 MITNC 条款，并更新 LICENSE/NOTICE。
- 从上游移植代码时，在文件头标注来源仓库、文件路径、提交 SHA、原许可证；新增/更新第三方内容同步更新 `THIRD_PARTY_NOTICES.md`。
- `DeepSeek V4.1 Flash 1214` 提示词与 `cloud-shield` 编码逻辑为初九原创，按 MIT 发布；不得再引入无许可证外部提示词的原文。
- 不得把本机私人路径、私人提示词、密钥、账号或未授权素材放进仓库或 zip。

## 12. 代码与命名

- 技术标识符/文件名用英文（`main.js`、`plugins.cjs`、`promptOverrideMode`）；面向用户的标题、说明、提示和文档用中文为主，英文兼容。
- 主进程、核心模块、测试用 CommonJS（`.cjs`）；渲染层原生 HTML/CSS/JS，不引入 bundler 或第三方 UI 框架。新增生产依赖必须有明确理由并更新 `package.json`。
- 当前项目名 `chujiu` / 产品名 `初九`；不要重新引入旧项目名、旧 env、旧清单名。
- 不写调试 `console.log`、TODO、死代码或注释掉的实现；错误信息面向用户可读，不暴露密钥。
- v0.3 记忆/进化/画布约束：记忆库在 `<CHUJIU_HOME>/memory/`（纯 Markdown + index/log，git 自动提交）；进化库在 `<CHUJIU_HOME>/evolution/`（自动捕获 + 自动晋升，无需人工确认，`rules.md` 自动生成）；画布只在五个核心层工作区（assistant/code-dev/command-legacy/dsh-tool/gui-tool）各存一份 `<CHUJIU_HOME>/canvases/<id>.json`，坐标无限不夹边，缩放 0.2–4。渲染层对用户/模型文本只用 `textContent`，画布节点 `innerHTML` 清空后逐节点 DOM 构建。
- 修改现有行为优先最小改动；不顺手重构无关模块，不改其他场景文件。

## 13. 任务完成后的作业格式

任务完成后按以下格式交付，禁止省略测试实况：

1. 本次修改涉及哪些文件？
2. 每个文件具体修改了什么？
3. 为什么需要这样修改？
4. 是否影响其他业务功能或模式？
5. 是否涉及本地数据、配置、依赖或许可变更？
6. 是否存在潜在风险？
7. 已经执行了哪些测试？（附命令、输出摘要、退出码）
8. 还有哪些场景需要人工验证？
9. 如果出现问题，应该如何回滚？

**未实际执行的测试必须明确标注为“未执行”，禁止把推测结果描述为已验证结果。**

## 14. 测试与验收（Definition of Done）

1. **语法**：项目内所有 `.js`/`.cjs`/`.mjs`（排除 `node_modules`、`tmp`）逐个 `node --check`，必须 0 fail。
2. **单测**：`cd 项目\初九 && npm test`，全绿 exit 0。当前基线 20 个测试（以 `docs/VERIFICATION.md` 实测为准）；新增能力/修 bug 必须补测试，不得只改旧断言或只做口头验证。
3. **Electron 冒烟**（改 `main.js`/`preload.js`/`renderer/`/插件加载/IPC/会话时必做）：
   - 用本机 mock SSE Provider（不花真实额度）和独立 `CHUJIU_HOME`、独立调试端口（933x）；
   - 验证窗口标题/品牌、模式列表、请求体 system/采样参数、流式回复、重新生成、停止/错误事件、设置弹窗；
   - UI 有可见变化时重拍 `assets/screenshot.png`；
   - 只按自己启动的 Electron PID / 命令行杀进程，绝不批量杀所有 electron。
4. **真实网关**：只做操作者允许的最短测试；外部网关不可用时记录真实错误（如 HTTP 状态）到 `docs/VERIFICATION.md`，不要伪装通过；可用本机 OpenAI 兼容网关验证 SSE 链路。
5. **文档**：行为/API/模式变化同步更新 `README.md`、`docs/PLUGIN-API.md`、`docs/ARCHITECTURE.md`、`docs/VERIFICATION.md`、`CHANGELOG.md`；涉及同类方案更新 `docs/COMPARISON.md`。
6. **发布自检**：扫描 `项目\初九` 所有文本文件，必须 0 个绝对盘符路径、0 个本机私有目录引用、0 个实际 key、仓库无 `node_modules`/`data`/`secrets.json`/`.env`；自检文档里也不得写入上述字面量示例，否则会自命中。
7. **清理**：`tmp\chujiu-*` 等本次临时目录删除；确认无本次启动的 Electron 残留；不删除其他场景或用户文件。源代码 zip 重建后检查 entries 不含 secrets/data/node_modules。
8. **Git/发布**：当前不 commit/push/tag；不自动上传论坛。需要发布时由操作者明确指示。
9. **工作台协作**（仅在本机工作台开发时）：完成实作后更新本机工作台对应场景的工作记录，按工作台规则跑“目标收尾”；收工时如有可复用的坑记入经验库。

> 本文件中的架构/管线禁令是初九在当前阶段的具体化规则；通用工作流程以第 1–6 节为准。
