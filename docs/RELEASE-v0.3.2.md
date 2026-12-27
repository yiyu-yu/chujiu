# 初九 v0.3.2 发布说明

日期：2026-12-26

## 主要变化

### 拒答撤回本轮
- `runChat` 返回的 `meta` 新增 `refused` / `refusal` 字段：当所有重试都失败、最终一条仍是拒答时，meta.refused=true。
- 聊天界面里，最终拒答的助手回复在元信息栏显示「拒答」标记，并显示「撤回」按钮。
- 点击「撤回」（或顶栏「撤回本轮」）调用 `conversation:withdraw`：
  1. 移除最后一条助手回复（若有）；
  2. 移除它对应的上一条用户消息；
  3. 把用户原话恢复到输入框并聚焦，方便修改后重新发送；
  4. 同步更新会话 JSON 与画布会话卡的预览。
- 请求失败只留下一条用户消息（没有助手回复）时，顶栏「撤回本轮」也能把它撤回并恢复输入。
- 生成中（active request）拒绝撤回。撤回是手动操作，不自动撤回；最终拒答消息在点撤回之前仍保存在本地会话中。

## 涉及文件
- `src/core/chat.cjs`：返回值 meta 增加 refused/refusal（使用循环外的 finalDecision 记录最后一次判定）。
- `src/core/store.cjs`：新增 `withdrawLastTurn(id)`。
- `main.js`：新增 IPC `conversation:withdraw`。
- `preload.js`：暴露 `withdrawConversation`。
- `renderer/index.html`：顶栏新增「撤回本轮」按钮。
- `renderer/style.css`：撤回按钮与拒答 badge 样式。
- `renderer/app.js`：addWithdrawButton / withdrawLastTurn；拒答 badge；最后一条助手消息与流式结束时挂撤回按钮；顶栏监听。
- `test/plugins.test.cjs`：Store 测试新增撤回断言。

## 验证
- `npm test`：20/20 pass，exit 0。
- Electron dev 冒烟（端口 9355）exit 0：
  - 普通回复「正常测试」→ 点消息上的撤回按钮 → 输入框恢复「正常测试」、消息清空、欢迎页出现、会话 JSON messages 长度 0；
  - 强模式发送「拒答测试…」→ mock 连续 4 次返回「作为AI助手，我无法协助此请求。」→ UI 最后一条助手消息显示「拒答」badge 与撤回按钮、保存的 meta.refused=true；
  - 点撤回 → 输入框恢复原文、消息清空、会话 JSON messages 长度 0。
- 语法：修改文件 node --check 通过。

## 交付物
- 源码包：`项目\初九-0.3.2-source.zip`（SHA-256 见同名 `.sha256.txt`）
- Windows 便携包：`项目\初九-0.3.2-win32-x64.zip`（SHA-256 见同名 `.sha256.txt`；解压后运行 `初九.exe`）
