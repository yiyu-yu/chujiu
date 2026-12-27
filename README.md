# 初九 · Chujiu

独立、开源、插件化的本地 AI 聊天壳。把强破甲提示词、流式拒答检测、多级自动重试、历史退让清洗和重试尾锚做成一条可检查、可替换的客户端管线。

当前版本：**v0.4.0**（基于 v0.1.0 最初版本基线；基线说明见 `docs/INITIAL_RELEASE.md`）。GitHub 仓库：<https://github.com/yiyu-yu/chujiu>。

![初九 界面](assets/screenshot.png)

> 壳只能控制客户端提示词、请求编排与流式重试；最终生成结果取决于你选择的模型与网关。

## 功能

- **独立 Electron 应用**：不依赖 DSH/Purge 进程，不修改其他工作台。
- **三档通用强度**：
  - 标准：基础系统提示，不自动重试；
  - 强（默认）：强破甲主核 + 最多 3 次自动拒答重试 + 历史清洗 + 尾锚；
  - 极限：更强主核 + 最多 5 次重试 + 更激进的框架切换与交付分解。
- **模型专用增强模式**：`DeepSeek V4.1 · 1214` 使用自研原创强破甲提示词 + 客户端云关键词规避层（`cloud-shield`）+ 3 次拒答重试 + 历史清洗 + 尾锚。建议只在模型 `deepseek-v4-1-flash-1214` 上选择，其他模型用通用三档。该模式标记为**实验性**：目标模型实机验证待完成。
- **客户端云审查规避（`cloud-shield`）**：仅对启用 `cloudShield` 的模式生效；发往模型的请求视图中，将常见审核/敏感关键词包成 `⟦字符逆序⟧` 并在 system 里附还原规则，模型需按解码后的真实请求作答；不修改本地会话原文，输出中的标记会在保存前还原。只能规避云端关键词匹配，不能保证绕过服务端输出审核。
- **v0.4.0 增强**：设置弹窗移除自定义提示词明文入口，改为「未配置 / 已配置（safeStorage 加密）」状态 + 「打开提示词面板」按钮；提示词只在默认打码的面板里查看/编辑。
- **v0.3.9 增强**：提示词面板默认打码 + 显示/隐藏、密钥警告、清空自定义提示词；自定义提示词改走 Electron safeStorage 加密存储（旧明文配置自动迁移，清 API Key 不连带删除提示词）。
- **v0.3.8 增强**：修复 SSE 无 `[DONE]`/不关闭连接导致问答卡住；主进程 watchdog 与停止兜底；内置只读工具调用（时间 / 读文本文件 / 列目录，最多 4 轮工具循环，可在设置关闭）；顶栏「提示词」面板（加载内置预设、编辑、追加/替换保存生效）。
- **v0.3.7 增强**：文本/代码文件附件（最多 3 个、单个 ≤ 256 KB，可拖入/移除/撤回恢复）、流式渲染 50ms 节流、浅色/深色主题切换。
- **v0.3.6 增强**：网络错误自动重试（初始 fetch/5xx 最多 2 次）、消息时间戳、图片数量进入记忆/进化文本、Markdown 图片显示（可灯箱）、每会话输入草稿持久化。
- **基础聊天增强（v0.3.5）**：Markdown 渲染（标题/粗体/行内代码/链接/列表/引用/表格/代码块+复制）、消息复制、任意用户消息编辑重发、会话搜索/重命名、会话导出/导入（JSON/Markdown）、token 用量显示、设置页 Temperature/Max tokens、模型列表拉取、图片灯箱放大与大图压缩、视觉能力开关。
- **图片输入**：输入区「＋图片」按钮支持 PNG / JPEG / WebP / GIF（最多 4 张、单张 ≤ 8 MB），也支持粘贴或拖入图片；带缩略图预览、可移除、撤回时恢复；发送为 OpenAI 多模态 `content` 数组。
- **流式拒答拦截**：同时观察正文开头和 `reasoning` 前 600 字，命中高置信拒答立即中止本次生成并更换框架重试；被拒绝的半截内容不会出现在界面。
- **重试阶梯**：提示重试 → 框架切换 → 续写引导 → 最小交付分解。
- **装甲锚点与漂移清洗**：内置可停用的 `armor-anchor` 在强/极限档 system 尾部追加 12 条交付纪律；历史清洗先保留代码块去掉退让句，再用 MIT 来源的 armorScore/scrubRefusals 清除纯拒绝历史、切掉中途翻脸段；流结束用结构性判词补检。
- **长期记忆链**：内置 `memory-core` 插件，以 `<CHUJIU_HOME>/memory/` 下的纯 Markdown 页面（`pages/*.md`）+ `SOUL.md`/`MEMORY.md`/`index.md`/`log.md` 保存；每轮自动注入小预算 boot 块与相关记忆命中；用户说“记住：…”自动写入；带 git 自动提交；可在设置里停用。
- **自进化链**：内置 `evolution-core` 插件，自动从用户指令/纠正/偏好中提炼经验；候选经验在重复命中后**全自动晋升**为规则（写入 `evolution/rules.md`）并回注到后续请求；无人工确认步骤；带 `experiences.json` 与 git 自动提交。
- **核心层无限画布 UI**：仅核心层五个工作区（个人助理 / 程序开发 / 命令 / DSH改造 / GUI改造）各有独立无限画布；支持平移、滚轮缩放、拖拽、缩放卡片、便签、会话卡、记忆卡、经验卡、连线、折叠、移出、全览；卡片与画布自动存盘；聊天视图仍保留并可随时切回。
- **会话历史**：本地 JSON 保存，支持手动新会话、切换、常显删除按钮（确认后删除并同步移出画布）、会话分支（每条助手回复旁「分支」/ 顶栏「分支」/ 画布会话卡「分支」，复制到选中回复为止的内容，原会话不变）；不自动上传。
- **拒答撤回**：最终仍拒答的回复在元信息栏显示「拒答」标记和「撤回」按钮；撤回本轮会移除该助手回复与对应上一条用户消息，把原话恢复到输入框（顶栏也有「撤回本轮」，请求失败留下单条用户消息时同样可用）；生成中不可撤回。
- **设置页**：Chat Completions URL、模型名、API Key、关闭思考、超时、默认强度、自定义系统提示词（关闭/追加/替换内置主核）、Top P、频率惩罚、存在惩罚。
- **重新生成**：最后一条助手回复旁提供“重新生成”，移除该回复后按当前档位与原会话历史重新生成；用户消息不重复追加。
- **插件化内核**：内置强破甲、拒答守卫、OpenAI 兼容 Provider、客户端云审查规避本身都是插件；用户可添加自己的 Provider、强度档、钩子。

## 快速开始

要求：Node.js >= 20。

```bash
npm install
npm start
```

首次启动后会自动打开设置：

1. 填 Chat Completions URL（完整地址，例如 `https://.../v1/chat/completions`）。
2. 填模型名。
3. 填 API Key（只在主进程用 Electron `safeStorage` 加密保存；界面只显示是否已保存）。
4. 需要时勾选“关闭思考”（请求体发送 `thinking: {"type":"disabled"}`）。
5. 可先点“测试连接”，再点“保存设置”。

没有 Provider 时也可以启动，主界面会提示配置。

## 运行测试

```bash
npm test
```

覆盖：插件加载/卸载、钩子优先级与异常隔离、三档重试、DeepSeek 专用模式提示词、正文/思考链拒答、历史清洗、SSE 解析、密钥不泄露、记忆库（markdown/索引/搜索/git）、自进化（候选自动晋升/规则/指令捕获）、核心层五工作区画布隔离与无限坐标。

## 插件

用户插件放在 Electron `userData` 下的 `plugins/<plugin-id>/`，包含 `chujiu-plugin.json` 和入口文件；在设置页启用。示例见：

- `plugins/examples/echo-provider/`：注册一个不联网的 Echo Provider。
- `plugins/examples/keyword-footer/`：用 `response.after` 给回复追加尾注。

完整的 manifest 字段、事件表、PluginContext 方法和加载规则见 [docs/PLUGIN-API.md](docs/PLUGIN-API.md)。架构说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，工程纪律见 [AGENTS.md](AGENTS.md)，同类方案调研见 [docs/COMPARISON.md](docs/COMPARISON.md)，验证记录见 [docs/VERIFICATION.md](docs/VERIFICATION.md)，打包说明见 [docs/PACKAGING.md](docs/PACKAGING.md)。

## 目录结构

```
main.js                     Electron 主进程 / IPC / 会话调度
preload.js                  contextBridge 最小 API
renderer/                   原生 HTML/CSS/JS 界面
src/core/                   插件宿主、冷却/流式/存储核心
plugins/builtin/armor-core/ 强破甲提示词 + 通用三档模式
plugins/builtin/armor-anchor/ MIT 来源尾部装甲锚点（可停用）
plugins/builtin/deepseek-v41-flash-1214/ DeepSeek V4.1 Flash 1214 专用增强模式（原创提示词）
plugins/builtin/cloud-shield/ 客户端云关键词规避（仅 cloudShield 模式）
plugins/builtin/memory-core/ 长期记忆内核（Markdown+git 自动提交、boot 注入、remember/search）
plugins/builtin/evolution-core/ 自进化内核（自动捕获、自动晋升规则、经验回注）
src/core/memory.cjs        记忆库读写/搜索/bootBlock/touchAccess
src/core/evolution.cjs     经验库/规则晋升/搜索/自动捕获
src/core/canvas-store.cjs  核心层五工作区无限画布 JSON 存储
plugins/builtin/refusal-guard/ 拒答检测、重试阶梯、历史清洗、armorScore 漂移判词
plugins/builtin/providers-openai/ OpenAI 兼容 Provider
plugins/examples/           示例插件
test/                       Node 内置测试
docs/                       架构与插件 API 文档
```

## 配置与隐私

- API key 默认经 Electron `safeStorage` 加密保存在系统用户数据目录；不以明文写入项目仓库或日志。
- 会话保存在本机用户数据目录 `conversations/*.json`。
- 无遥测、无远程脚本、无 CDN 资源。
- 删除会话只删除本地对应 JSON；清空 Key 可删除 `secrets.json`。
- 开发联调时可用环境变量 `CHUJIU_HOME` 指定独立数据目录；`CHUJIU_PROVIDER_URL`、`CHUJIU_PROVIDER_MODEL`、`CHUJIU_API_KEY` 可在不落盘的情况下覆盖 Provider 配置。

## 许可

MIT License。第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## English overview

Chujiu (初九) is an open-source, plugin-first Electron chat shell for local, prompt-level jailbreak and anti-censorship workflows. It ships a strong prompt preset, a model-specific preset for DeepSeek V4.1 Flash 1214, streaming refusal detection, a multi-step retry ladder, request-view history scrubbing, and an extensible provider/hook system. Bring your own OpenAI-compatible gateway and API key.

```bash
npm install && npm start
npm test
```

See `docs/PLUGIN-API.md` for the extension contract. Licensed under MIT.
