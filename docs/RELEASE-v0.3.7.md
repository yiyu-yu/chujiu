# Chujiu v0.3.7 — 文件附件 / 流式节流 / 浅色主题

日期：2026-12-27
基线：v0.3.6

## 变更

- 文本/代码文件附件：输入区「＋文件」，支持 txt/md/json/csv/log/js/ts/py 等，最多 3 个、单个 ≤ 256 KB；可拖入；发送前 file chip、可移除；消息保存带 `attachment` 标记的 text part，请求时作为正文附件发送；撤回/编辑恢复文件附件。
- 流式渲染节流：`appendStreamingDelta` 改为 50ms 定时批量重绘；重试/完成清理定时器。
- 浅色主题：侧栏「主题」按钮切换深/浅色并记入 localStorage，启动恢复。
- 版本 0.3.6 → 0.3.7

## 验证

- `npm test`：26/26 pass，exit 0
- 便携 v0.3.7 exe mock 冒烟（端口 9362）exit 0：文件 chip、附件正文进入上游请求、气泡不铺正文、主题切换与 localStorage 均通过

## 交付物

- 源码包：`项目\初九-0.3.7-source.zip`
- Windows 便携包：`项目\初九-0.3.7-win32-x64.zip`
