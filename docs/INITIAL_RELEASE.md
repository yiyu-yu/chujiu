# 初九 · 最初版本（v0.1.0）

- 版本号：`0.1.0`（见根目录 `VERSION` 与 `package.json`）
- 定版日期：2026-12-26
- 基线名称：**初九最初版本 / Chujiu Initial Baseline**
- 对应源码包：`项目\初九-最初版本-v0.1.0-source.zip`（冻结副本，只读；SHA-256 侧车文件：`项目\初九-最初版本-v0.1.0-source.zip.sha256.txt`）
- 当前开发包：后续版本见根目录 `VERSION` 与 `CHANGELOG.md`；v0.1.0 冻结副本保持不变。
- Git 状态：当前阶段按操作者要求不提交 git、不打 tag；本基线由本地源码包和 SHA-256 侧车文件固化。

## 本版包含

- 独立 Electron 聊天壳：OpenAI 兼容 Chat Completions / SSE、插件宿主、Provider/Mode/Hook 扩展。
- 四档模式：`standard`、`strong`、`extreme`、`deepseek-v41-flash-1214`（模型专用增强模式）。
- 内置插件：`armor-core`、`armor-anchor`、`deepseek-v41-flash-1214`、`refusal-guard`、`providers-openai`。
- 强破甲管线：正文/推理早拒、nudge/frame/seed/decompose 重试、历史清洗、尾锚、MIT 来源 `armorScore`/`scrubRefusals` 漂移守卫。
- 自定义系统提示词（off/append/replace）、重新生成、Top P/频率惩罚/存在惩罚。
- 工程纪律：`AGENTS.md`、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md`、`docs/PLUGIN-API.md`、`docs/VERIFICATION.md`、`docs/COMPARISON.md`、`docs/PACKAGING.md`、`docs/FORUM_POST.md`、`THIRD_PARTY_NOTICES.md`。

## 基线验证

- `npm test`：15/15 pass（以 `docs/VERIFICATION.md` 实测为准）。
- Electron mock 冒烟：改名/品牌、DeepSeek V4.1 · 1214 模式、锚点 system、三采样参数、重新生成、停止/错误事件通过。
- 发布自检：无绝对盘符路径、无私有目录引用、无实际 API key；zip 不含 `secrets.json`、`data/`、`node_modules/`。

## 后续规则

- 本版本作为初九最初版本基线；后续功能/修复在 `CHANGELOG.md` 新版本段落记录，不覆盖冻结的 `初九-最初版本-v0.1.0-source.zip`。
- 若需修订基线，必须由操作者明确批准新版本号并重新冻结。
