# Chujiu v0.3.4 — 图片输入

日期：2026-12-27
基线：v0.3.3

## 变更

- 输入区新增「＋图片」按钮（PNG / JPEG / WebP / GIF，最多 4 张、单张源文件 ≤ 8 MB）；支持粘贴图片、拖入输入区；发送前缩略图预览、可移除；撤回本轮恢复文字与图片。
- 用户消息支持多模态 `content` 数组：`[{type:'text', text}, {type:'image_url', image_url:{url:'data:image/...;base64,...'}}]`；纯文本消息仍为字符串，兼容旧会话。
- `src/core/openai-sse.cjs` 保留多模态 content 数组，不再压成纯文本。
- `main.js` `chat:start` 校验 `images` 并构建 content；无文字时标题「图片消息」。
- 渲染层：用户气泡显示图片缩略图；画布会话卡预览显示 `[图片×N]`。
- 版本 0.3.3 → 0.3.4。

## 验证

- `npm test`：24/24 pass，exit 0。
- 便携 v0.3.4 exe mock 冒烟（端口 9359）exit 0：选图预览 1 张 → 发送「请看这张图」→ 保存的 user content 为 `["text","image_url"]` → 上游请求 user content 同样保留图片 data URL → 返回「我看到了图片：图标。」正常显示。

## 交付物

- 源码包：`项目\初九-0.3.4-source.zip`（校验值见同名 `.sha256.txt`）
- Windows 便携包：`项目\初九-0.3.4-win32-x64.zip`（校验值见同名 `.sha256.txt`；解压后运行 `初九.exe`）
