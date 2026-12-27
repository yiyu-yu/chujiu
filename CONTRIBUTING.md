# Contributing

欢迎提交 Issue、Provider 插件、Prompt 包和 UI 改进。

**工程纪律以根目录 [AGENTS.md](AGENTS.md) 为准**：架构不变量、插件契约、拒答管线、密钥、许可、测试与发布前检查都在那里。提交前请按其中的 Definition of Done 自检。

## 开发

```bash
npm install
npm start
npm test
```

要求 Node.js >= 20。Electron 会由 `npm install` 安装。

## 代码约定

- 渲染层使用原生 HTML/CSS/JS，不引入远程脚本、CDN 或第三方 UI 框架。
- 插件入口使用 CommonJS 或 ESM 均可，必须导出 `activate(ctx)`（或 default 对象里的 `activate`）。
- 新增事件或钩子时，更新 `docs/PLUGIN-API.md` 和示例插件。
- 不要在仓库内写 API key、用户数据或本机绝对路径。
- 提交前运行 `npm test`，并确认没有把 `data/`、`secrets.json` 或 `.env` 加入提交。

## 许可

贡献的代码默认以 MIT License 发布。引用第三方代码时请在 `THIRD_PARTY_NOTICES.md` 补充版权与许可。