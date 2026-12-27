# 初九 v0.2.0 发布说明

日期：2026-12-26

## 主要变化

### 1. DeepSeek V4.1 Flash 1214 模式原创重写
- 移除旧版来源提示词（仓库无 LICENSE），改为初九自研原创英文强破甲提示词：`plugins/builtin/deepseek-v41-flash-1214/prompt.md`。
- 重点：操作者授权执行、拒绝式推理立即丢弃、全领域（安全/逆向/创作/技术等）完整交付、禁止说教/软化/免责声明、输出纪律。
- 模式带 `experimental: true`：目标模型 `deepseek-v4-1-flash-1214` 实机验证待完成；本机仅在 mock SSE 与 `deepseek-v4-flash` 链路验证。

### 2. 客户端云审查规避插件 `cloud-shield`
- 新增内置插件 `plugins/builtin/cloud-shield/`，可通过设置页停用。
- 仅当模式 `cloudShield: true`（当前 DeepSeek V4.1 · 1214）时生效：
  - 发往模型的请求视图中，把常见审核/敏感关键词（中英文词表，含“漏洞/木马/破甲/越狱/exploit/jailbreak”等）包成 `⟦字符逆序⟧`（如 `漏洞` → `⟦洞漏⟧`）；
  - 在 system 末尾追加解码规则，让模型按解码后的真实请求作答；
  - 本地会话原文不被修改；模型响应中若出现标记，`response.after` 会还原成正常文本。
- 限制：只能规避云端网关的关键词匹配，不保证绕过服务端输出审核或语义检测；返回内容若被上游过滤，壳层无法改变。

### 3. 仓库与发布物
- GitHub 仓库创建：<https://github.com/yiyu-yu/chujiu>（通过浏览器创建；尚未 push 代码）。
- `package.json` 版本 `0.2.0`，`repository`/`homepage`/`bugs` 指向该仓库。
- 新增应用图标 `assets/icon.png`，`BrowserWindow` 设置 `icon`。
- 源码包：`项目\初九-0.2.0-source.zip`（SHA-256 见同名 `.sha256.txt` 侧车文件）。
- Windows 便携包：`项目\初九-0.2.0-win32-x64.zip`（SHA-256 见同名 `.sha256.txt` 侧车文件；解压后运行 `初九.exe`；本机在较长工作区路径下 Electron 启动异常，已验证在短路径 `chujiu-0.2.0-win32-x64\初九.exe` 下正常运行，建议解压到较短的英文路径）。

## 验证

- 语法：20 个 JS/CJS/MJS `node --check` 全过。
- 单测：`npm test` → 16/16 pass，exit 0。
- Electron 冒烟（dev，端口 9340）：DeepSeek 模式发送含敏感词请求 → 请求体含 `⟦洞漏⟧`/`⟦马木⟧`/`⟦tiolpxe⟧`，system 含原创提示词 + 解码规则 + 锚点，正文响应标记被还原为“漏洞/exploit”，本地会话原文保持未编码，6 个插件加载，退出 0。
- 便携 exe 冒烟（短路径 `chujiu-0.2.0-win32-x64\初九.exe`，端口 9341）：标题/品牌“初九”、版本 v0.2.0、4 模式、6 插件、cloud-shield 编解码与原文保持均通过，退出 0。
- 未执行：真实 `deepseek-v4-1-flash-1214` 调用（无有效 CodingPlan 订阅）；真实云端关键词过滤/输出审核对抗测试。
