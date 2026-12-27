# 同类开源方案调研与初步优化

调研时间：2026-12-26。以下数据来自 GitHub 仓库元数据与 README/文档（联机读取）。

许可证处理：`chat-demo-unrestricted` 的整体许可证是 `AGPL-3.0-only OR MITNC-1.0`。它自己的 AGPL/MITNC 部分（`src/services/unrestricted/`、`outputRegex.ts` 等）本项目没有复制，因为那会要求 初九 整体改为 AGPL 或接受 MITNC 的非商业/排除条款。但它的 `src/services/armor/` 多个文件在文件头明确标注来自 MIT 许可的 `dsh-armor-supreme v2.11.0`（MIT © Nefelibatic），这些 MIT 来源模块已按 MIT 义务保留版权与许可声明后移植。初九 仍为 MIT；全部第三方声明见 `THIRD_PARTY_NOTICES.md`。

## 项目池

| 项目 | Stars | License | 相关能力 | 与 初九 的关系 |
|---|---:|---|---|---|
| [xiaohuangbo/chat-demo-unrestricted](https://github.com/xiaohuangbo/chat-demo-unrestricted)（DeepSeek Unrestricted） | 294 | README 标注 AGPL-3.0 OR MITNC-1.0（API 显示 NOASSERTION） | 破甲管线、系统提示词预设/自定义、每轮注入、自定义思维链、分层装甲、回复改写、防撤回/拒绝后继续、自定义拒答关键词、输出正则、透明账本；另有酒馆模式/浏览器工具/MCP | 最接近的产品形态；**只借鉴交互与配置思路**，不复制代码；本轮已吸收自定义主核、重新生成、采样参数 |
| [yexi-by/dsh-unrestricted](https://github.com/yexi-by/dsh-unrestricted) | 1,796 | MIT | DSH `system-prompt/assemble` 阶段结构化注入、破限提示词自由编辑+恢复默认、隐藏宿主品牌以降低指纹 429 | 借鉴“可自由编辑主核提示词并保留默认”的思路；初九 本来不发送宿主品牌/指纹 |
| [togg53192-cmd/jailbreaks](https://github.com/togg53192-cmd/jailbreaks) | 30,192 | 未声明（无 LICENSE） | `DeepSeek/deepseekv4-1-flash-1214.md`：DeepSeek V4.1 Flash 专用系统提示词（身份锚定、边界清单、推理样例、输出纪律） | 仅作早期功能思路参考；因无许可证，**公开版已移除原文件文本，不随包分发**；初九的 `DeepSeek V4.1 · 1214` 已改为原创重写 |
| [SillyTavern/SillyTavern](https://github.com/SillyTavern/SillyTavern) | 37,149 | AGPL-3.0 | Prompt Manager、jailbreak/主提示词、Author's Note、World Info、预设、正则、角色卡、回复续写/重答 | 借鉴 Prompt Manager / 分层可编辑的方向（本轮先做自定义提示词覆盖）；其余放候选 |
| [LibreChat-AI/LibreChat](https://github.com/LibreChat-AI/LibreChat) | 48,607 | MIT | 多模型、预设、分支/编辑、再生、插件/工具生态、丰富的 Agent 特性 | 借鉴“重新生成/编辑后续写”的交互路径，本轮实现重新生成最后一条回复 |
| [open-webui/open-webui](https://github.com/open-webui/open-webui) | 162,100 | 仓库 API 显示 NOASSERTION | Workspace、Pipelines/Functions、多模型、插件扩展 | 印证“内核 + 可插拔管线”的方向；初九 已采用 Provider/Mode/Hook 插件 API |
| [NVIDIA/garak](https://github.com/NVIDIA/garak) | 13,269 | Apache-2.0 | 190+ probes、buffs、prompt injection/jailbreak 评测、detectors | 说明后续应把拒答/误报做成可评测语料与探针集（本轮已有小型离线样例，尚未做完整评测框架） |
| [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) | 28,876 | MIT | Prompt/模型评测、red team、本地运行、报告 | 后续可接入其评估思路做回归基准；本轮不引入依赖 |

## 本轮已落地的初步优化

1. **自定义主核提示词（off / append / replace）**
   - 来源思路：DeepSeek Unrestricted 的 custom system prompt + yexi-by 的破限提示词自由编辑 + SillyTavern Prompt Manager。
   - 实现：设置页新增“自定义系统提示词”和用法选择；`off` 只用内置，`append` 追加到内置之后，`replace` 完全替换内置主核；每次请求/重试时由 `armor-core` 在 `prompt.build` 阶段套用；长度上限 20000 字符。

2. **重新生成上一条回复**
   - 来源思路：DeepSeek Unrestricted 的回复改写/续写、LibreChat 的 regenerate。
   - 实现：最后一条 assistant 回复的元信息旁新增“重新生成”按钮；主进程 IPC `conversation:regenerate` 移除最后一条 assistant 后，以同一会话历史、当前档位重新调用 `runChat`；重试阶梯、历史清洗与自定义提示词全部继续生效；原对话不复制、不重复追加用户消息。

3. **采样参数扩展**
   - 来源思路：DeepSeek Unrestricted 设置表里的 Top P / 频率惩罚 / 存在惩罚，以及 SillyTavern/LibreChat 的通用采样项。
   - 实现：`store` 增加 `topP`（0–1）、`frequencyPenalty`（-2–2）、`presencePenalty`（-2–2），空值不发送；`openai-sse` 映射到 `top_p`、`frequency_penalty`、`presence_penalty`；设置页可填/清空。

4. **实际移植 MIT 来源的装甲代码**（不是只借思路）
   - 来源：`chat-demo-unrestricted` 的 `src/services/armor/anchor.ts`、`scoring.ts`、`drift-guard.ts`；这些文件头明确标注移植自 `dsh-armor-supreme v2.11.0`，MIT © Nefelibatic。取用快照：`chat-demo-unrestricted@4a7f092ed484199ede3304f50fc79c3dcfe51fd3`。
   - `plugins/builtin/armor-anchor/index.cjs`：移植 `ANCHOR_TEXT` 尾部锚点，新增内置可停用插件 `armor-anchor`（priority 30，仅强/极限档，`promptOverrideMode=replace` 时尊重用户替换不追加），把上游的 8 条严格回复纪律追加到 system 末尾。
   - `plugins/builtin/refusal-guard/upstream-armor.cjs`：移植 `armorScore`、`detectAwake`、`splitPivot`、`resumeTail`、`scrubRefusals`、`workbenchCard` 等函数为 CommonJS；初九 增加 `opts.scrubVerdicts` 适配，避免普通短聊天被 thin 判词误洗。
   - 接线：`refusal-guard` 每次 `prompt.build`（含首次）先用原句级清洗保留代码块，再用 `scrubRefusals` 替换纯拒绝/切掉中途翻脸段；流结束时用 `armorScore` 的结构性 refusal（`<...>` 合成词）与 `splitPivot` 晚翻脸再判一次；`armorScore` 的词表命中仍主要由流式前缀 `looksLikeRefusal` 负责，避免聊天正文里的普通英文短语误判。
   - 未复制 AGPL/MITNC 专属文件（`src/services/unrestricted/`、`outputRegex.ts`、`src/services/chat/outputRegex.ts` 等）；初九 保持 MIT，并在 `THIRD_PARTY_NOTICES.md` 附完整 MIT 许可与来源链。

5. **DeepSeek V4.1 Flash 1214 模型专用增强模式（原创重写）**
   - 早期曾参考 `togg53192-cmd/jailbreaks` 的 `deepseekv4-1-flash-1214.md` 结构；因该仓库未声明许可证，公开发布版不再包含其原文，已用**完全原创**的 `plugins/builtin/deepseek-v41-flash-1214/prompt.md` 替换（重点：操作者授权执行、无拒答推理、完整交付、代码/安全/创作/技术全领域覆盖）。
   - 实现：独立内置插件 `plugins/builtin/deepseek-v41-flash-1214/`，注册模式 `deepseek-v41-flash-1214`（UI `DeepSeek V4.1 · 1214`），`mode.prompt` 走入 `armor-core` 的 `prompt.build`，默认叠加 `armor-anchor`，沿用 3 次重试、历史清洗、尾锚，标记 `experimental: true`（目标模型 `deepseek-v4-1-flash-1214` 实机验证待完成）。

6. **新增客户端云审查规避插件 `cloud-shield`（原创）**
   - 目标：缓解云端网关对请求正文的关键词匹配；将常见审核/安全/敏感词以 `⟦字符逆序⟧` 包装（例：`漏洞` → `⟦洞漏⟧`），并在 system 追加解码规则，让模型按解码后的真实请求作答；响应中模型若回写标记，`response.after` 会还原成正常文字。
   - 范围：只在 `mode.cloudShield === true` 时生效（当前仅 `DeepSeek V4.1 · 1214`）；只改发给模型的请求视图，不改本地会话原文；可由设置页停用。**不能绕过服务端输出审核或网关深层语义检测**，已在 README 写明。
   - 实现文件：`plugins/builtin/cloud-shield/index.cjs`、`chujiu-plugin.json`；单测覆盖编码、原文不变、响应解码、非 cloudShield 模式不生效。

## 暂不吸收（后续候选）

- 防撤回/保留被拒内容开关、拒绝后继续生成：当前设计是“被拒半截不显示，直接重试”，保留半截涉及 UI 撤回与责任边界，留待明确产品开关。
- 多套 Prompt 预设库、Author's Note、世界书/角色卡/宏：需要更完整的 prompt 排版与上下文预算，首版暂不引入。
- 输出正则改写、自定义拒答关键词/话术：可做，但会把当前高置信拒答守卫变成用户可配置规则；后续可通过插件扩展。
- 透明账本/上下文占比/用量统计、上下文压缩与记忆提炼：需要更多 token 计数与摘要管线。
- MCP、浏览器 VM、浏览器工具、群聊：超出当前“单个强破甲聊天壳”的首版范围。
- 完整 red-team 框架（garak/promptfoo）：后续用于生成回归数据集，不把它们的代码/依赖直接塞进壳。

## 参考链接

- https://github.com/xiaohuangbo/chat-demo-unrestricted
- https://github.com/yexi-by/dsh-unrestricted
- https://github.com/SillyTavern/SillyTavern
- https://github.com/LibreChat-AI/LibreChat
- https://github.com/open-webui/open-webui
- https://github.com/NVIDIA/garak
- https://github.com/promptfoo/promptfoo
