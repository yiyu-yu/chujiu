# Chujiu v0.3.8 — 修卡死 / 工具调用 / 提示词面板

日期：2026-12-27
基线：v0.3.7

## 变更

- **修复问答卡住**：`parseSSEStream` 收到 `finish_reason` 立即结束并取消 reader，不再等待永不发送 `[DONE]` 或永不关闭的 SSE 连接；主进程 `launchTurn` 增加 watchdog（超时自动中止并发送 error）；停止按钮在 `activeRequest` 为空时通配中止全部活跃请求。
- **工具调用**：新增 `src/core/tools.cjs` 内置只读工具 `get_current_time` / `read_text_file` / `list_directory`；`openai-sse.cjs` 支持 `tools`、`tool_choice`、`tool_calls` delta 与 `role:'tool'` 消息；`chat.cjs` 支持最多 4 轮工具循环；`toolsEnabled` 设置可关闭。
- **提示词面板**：顶栏「提示词」按钮；可加载标准/强破甲/极限/DeepSeek 专用预设到编辑框，选择只用内置 / 追加 / 替换，保存立即生效。
- 版本 0.3.7 → 0.3.8

## 验证

- `npm test`：28/28 pass，exit 0
- 便携 v0.3.8 exe mock 冒烟（端口 9363）exit 0：两轮 SSE 不关闭连接也能完成；工具调用两轮、tool 结果回填、busy 释放；提示词面板加载 341 字符并保存为 replace
