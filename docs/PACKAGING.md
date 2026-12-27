# 打包说明

这些命令未随仓库附带构建依赖；首次打包前需要联网安装 Electron 与打包工具。

## Windows 便携版（推荐首发）

```bash
npm install
npx @electron/packager . 初九 --platform=win32 --arch=x64 --out=dist --overwrite --ignore="^/data($|/)" --ignore="^/dist($|/)" --ignore="^/tmp($|/)"
```

产物在 `dist/初九-win32-x64/`，双击其中的 `初九.exe`。API key 与聊天记录保存在用户自己的 `%APPDATA%\chujiu\`，不随安装包分发。

## 压缩源码包

```bash
git archive --format=zip -o dist/chujiu-0.1.0.zip HEAD
```

或压缩整个项目目录但排除 `node_modules/`、`dist/`、`data/`、`tmp/`、`.env*` 和 `secrets.json`。

## 发布前自检

- `npm test` 全过；
- 仓库内没有 API key、`secrets.json`、`data/`、本机绝对路径；
- `THIRD_PARTY_NOTICES.md` 与 `LICENSE` 随包附带；
- 截图使用本地 mock Provider，没有真实账号信息。
