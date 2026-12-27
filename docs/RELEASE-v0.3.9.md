# Chujiu v0.3.9 — 提示词面板隐私加固

日期：2026-12-27
基线：v0.3.8

## 变更

- 提示词面板自定义内容默认模糊打码，点「显示/隐藏」切换。
- 面板增加醒目警告：不要粘贴 API Key、密码、Token 或私人信息；自定义提示词会发给所选模型/网关，并以 safeStorage 加密保存在本机。
- 新增「清空自定义提示词」按钮（清空文本并把模式设回 off 后保存）。
- `customSystemPrompt` 改为 Electron `safeStorage` 加密后写入 `secrets.json` 的 `customPrompt`，`settings.json` 不再保存明文；旧版明文配置在启动时自动迁移；`clearApiKey` 不再连带删除自定义提示词。
- 版本 0.3.8 → 0.3.9

## 验证

- `npm test`：28/28 pass，exit 0
- 便携 v0.3.9 exe 冒烟（端口 9364）exit 0：settings/secrets 均无明文、重开面板默认打码、显示/隐藏切换、清空后模式 off
