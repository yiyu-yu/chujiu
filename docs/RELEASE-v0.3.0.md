# 初九 v0.3.0 发布说明

日期：2026-12-26

## 主要变化

### 1. 长期记忆链
- 新增 `src/core/memory.cjs` 与内置插件 `memory-core`。
- 存储：`<CHUJIU_HOME>/memory/` 下纯 Markdown：`SOUL.md`、`MEMORY.md`、`index.md`、`log.md`、`pages/*.md`（YAML frontmatter：id/title/tags/summary/created/updated/last_access/salience/source）。
- 能力：remember / forget / get / list / search / bootBlock / touchAccess；每轮 prompt.build 注入小预算 boot 块（≤1400 字符）与按用户消息检索到的 top3 相关记忆；用户说“记住…”时自动写入；git 自动提交。
- 插件：`plugins/builtin/memory-core/`（priority 5 `prompt.build`，`conversation.saved` 捕获）。

### 2. 自进化链（全自动）
- 新增 `src/core/evolution.cjs` 与内置插件 `evolution-core`。
- 存储：`<CHUJIU_HOME>/evolution/` 下 `experiences.json`、`rules.md`、`events.jsonl`；git 自动提交。
- 自动捕获：用户指令（记住/以后…都/每次都要/必须/禁止等）、纠正（不对/错了/应该是等）、偏好（我喜欢/我习惯等）。
- 自动晋升：高置信指令/偏好立即晋升为规则；普通候选被注入使用满 3 次自动晋升；`rules.md` 自动重建；无需人工确认。
- 回注：每轮 prompt.build 检索已晋升规则（top3，≤1200 字符）追加到 system 并累加 uses。

### 3. 核心层无限画布 UI
- 仅五个核心层工作区各有独立画布：个人助理（assistant）/ 程序开发（code-dev）/ 命令（command-legacy）/ DSH改造（dsh-tool）/ GUI改造（gui-tool）。
- 新增 `src/core/canvas-store.cjs`；数据落在 `<CHUJIU_HOME>/canvases/<workspaceId>.json`。
- 画布模型：`{version:1, workspaceId, workspaceName, camera:{x,y,zoom}, nodes:[{id,type:'chat'|'memory'|'experience'|'note',refId,x,y,w,h,z,collapsed,text?}], edges:[...]}`。
- 无限：坐标不夹边、缩放 20%–400%、每画布最多 500 节点、可任意平移。
- UI：默认进入画布视图；顶栏“画布/聊天”切换；左侧核心工作区下拉；工具条：+会话卡、+便签、+记忆卡、+经验卡、全览；节点支持拖拽、右下角缩放、折叠、移出、端口拖线；便签可编辑；会话卡显示最近对话并可“打开对话”跳转聊天；记忆/经验卡显示内容与状态；自动防抖存盘。
- 旧会话按 `workspaceId`（旧数据缺省归个人助理）自动落为会话卡；每个工作区独立文件，互不串画布。

### 4. 其他
- 版本升至 `0.3.0`；测试基线从 16 项增至 20 项（新增记忆/进化/画布测试）。
- 文档同步：README、CHANGELOG、AGENTS、ARCHITECTURE、PLUGIN-API、VERIFICATION。
- 复用既有 v0.2.0 能力：强破甲、三档重试、DeepSeek 专用原创提示词、cloud-shield 关键词编码层。

## 验证摘要
- `node --check`：27 个 JS/CJS/MJS，0 fail。
- `npm test`：20/20 pass，exit 0。
- Electron mock 冒烟（记忆/进化）：指令“以后回答都先给代码”自动晋升规则；下一轮请求注入 `【初九经验规则】`；“记住：输出都要带测试命令”写入记忆页；下一轮注入 `【初九长期记忆】`；git 仓库有提交；exit 0。
- Electron mock 冒烟（画布）：5 工作区可选、默认画布可见、会话卡自动生成、便签存盘、滚轮缩放、工作区画布隔离、会话预览更新、记忆卡添加、截图刷新；exit 0。
- 发布扫描：63 个文件，绝对路径 0 / 私有引用 0 / 实际 key 0。
- 未验证：真实 `deepseek-v4-1-flash-1214` 调用（无有效订阅）；画布连线只做基础拖线渲染，尚无自动布局/小地图/撤销重做。

## 交付物
- 源码包：`项目\初九-0.3.0-source.zip`（SHA-256 见同名 `.sha256.txt`）。
- Windows 便携包：`项目\初九-0.3.0-win32-x64.zip`（SHA-256 见同名 `.sha256.txt`；解压后运行 `初九.exe`；建议解压到较短英文路径）。
