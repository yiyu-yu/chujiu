# Chujiu v0.3.6 — 网络重试 / 时间戳 / 图片记忆 / 草稿

日期：2026-12-27
基线：v0.3.5

## 变更

- `streamOpenAI` 对初始 fetch 失败与 429/500/502/503/504 最多重试 2 次（400/800ms 退避）；用户停止/超时不重试。
- 用户/助手消息保存 `ts` 并显示发送时间。
- `memory-core` / `evolution-core` 的 `textOf` 对多模态消息追加 `[图片×N]`，带图指令可被记忆/进化捕获（只记数量）。
- Markdown 图片 `![alt](https://... 或 data:image/...)` 渲染为图片，可点击灯箱放大。
- 每会话未发送文字草稿存入 localStorage，切换/重启恢复，发送后清除。
- 版本 0.3.5 → 0.3.6

## 验证

- `npm test`：26/26 pass，exit 0
- 便携 v0.3.6 exe mock 冒烟（端口 9361）exit 0：503×2 后重试成功（upstreamCalls=3）、时间戳 2 个、Markdown 图片灯箱、草稿 localStorage 命中

## 交付物

- 源码包：`项目\初九-0.3.6-source.zip`
- Windows 便携包：`项目\初九-0.3.6-win32-x64.zip`
