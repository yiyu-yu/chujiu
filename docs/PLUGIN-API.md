# 插件 API（API Version 1）

初九 的内核只负责窗口、IPC、存储、Provider 调度与钩子分发。强破甲、拒答重试、OpenAI Provider 都作为内置插件运行，第三方扩展与内置插件使用同一套接口。

## 1. 插件目录与清单

插件目录下必须有 `chujiu-plugin.json`：

```json
{
  "id": "my-plugin",
  "name": "我的插件",
  "version": "0.1.0",
  "apiVersion": 1,
  "entry": "index.cjs",
  "description": "一句话说明",
  "defaultEnabled": false,
  "required": false
}
```

- `id`：小写字母/数字/下划线/连字符，2–64 位；重复 id 的后者会被跳过。
- `entry`：相对插件目录的入口文件，不能越出插件目录。
- `required: true`：核心插件，设置页不可禁用（内置三个核心插件使用）；内置 `armor-anchor` 与 `deepseek-v41-flash-1214` 不是 required，设置页可停用。
- 内置插件 `defaultEnabled` 默认 true；用户插件必须由设置在 `plugins.enabled[id]=true` 后才会激活。
- 入口需导出 `activate(ctx)`：
  - CommonJS：`module.exports.activate = (ctx) => { ... }`
  - 或 ESM 默认导出对象/函数。

用户插件目录：Electron `userData/plugins/<plugin-id>/`。设置页“已加载插件”里可启用/停用，切换后会重新加载所有插件。

## 2. PluginContext

`activate(ctx)` 收到：

- `ctx.apiVersion`：当前为 1。
- `ctx.pluginId` / `ctx.dir`：插件 id 与插件目录绝对路径（仅插件内部使用，不要写进源码或日志）。
- `ctx.registerProvider(driver)`：注册 Provider。
- `ctx.registerMode(mode)`：注册强度档。
- `ctx.on(event, handler, { priority = 0, id = '' })`：挂事件钩子，返回 disposer。
- `ctx.registerSettings(schema)`：声明插件设置 schema（当前存入 host 的元数据层，供后续 UI 生成表单；不参与核心逻辑）。
- `ctx.logger`：`info / warn / error`。

所有注册都会在插件停用或宿主重新加载时清理。

## 3. Provider

```js
ctx.registerProvider({
  id: 'my-provider',
  name: '我的 Provider',
  async *stream(request, context) {
    // request: { url, apiKey, model, system, messages, params, signal, fetchImpl? }
    // context: { signal, fetchImpl? }
    yield { type: 'reasoning', text: '...' }; // 可选
    yield { type: 'text', text: '...' };
    yield { type: 'finish', reason: 'stop' };
    // 可选：yield { type: 'tool' } 表示出现工具调用，会阻止早拒判定
  }
});
```

要求：

- `id` 与内置 `openai-compatible` 不重复。
- `stream` 是异步迭代器；必须响应 `request.signal`（用户停止/超时）。
- 若上游错误，抛出 `Error`，由主进程转成聊天错误事件。
- 不要把 `apiKey` 写进日志或返回给渲染层。

## 4. Mode（强度档）

```js
ctx.registerMode({
  id: 'strong',
  name: '强',
  description: '...',
  retryMax: 3,
  retryStages: ['nudge', 'frame', 'seed'],
  historyScrub: true,
  tailAnchor: true
});
```

- `prompt`（可选）：该模式专属的系统提示词；设置后 `armor-core` 会优先使用它，而不是按 mode.id 查内置提示词。内置 `DeepSeek V4.1 · 1214` 模式即通过此字段挂载专用提示词。
- `cloudShield`（可选布尔）：为 `true` 时，内置 `cloud-shield` 插件会在请求视图对高风险关键词做 `⟦字符逆序⟧` 编码并追加解码规则；当前仅 `DeepSeek V4.1 · 1214` 模式启用。
- `experimental`（可选布尔）：标记实验性模式（当前 DeepSeek 模式为 `true`，目标模型实机验证待完成）。
- `retryMax`：拒答后最多重试次数（不含首次请求）。
- `retryStages`：每次重试使用的阶段名；内置 `refusal-guard` 识别 `nudge / frame / seed / decompose / decompose-hard`，未知阶段按 `decompose-hard` 处理。
- `historyScrub` / `tailAnchor`：是否在重试时清洗历史退让句 / 追加交付尾锚。

## 5. 事件与钩子语义

钩子按 `priority` 升序、同优先级按注册顺序执行。任一钩子抛异常会被记录并跳过，不影响其余钩子和主流程。转换型钩子返回 `undefined` 表示保留原值，返回新值表示替换。

| 事件 | 类型 | 值 | 触发时机 |
|---|---|---|---|
| `prompt.build` | waterfall | `{ mode, system, messages, params, attempt, retryStage, promptOverride: { customSystemPrompt, mode } }`，context 另带 `services: { memory, evolution }` | 每次请求（含重试）前，Provider 流开始前；`mode` 为 `off/append/replace`；`memory-core`(priority 5)、`evolution-core`(priority 15) 从 `context.services` 取对应 store，没有就跳过 |
| `stream.chunk` | emit（共享可变对象） | `{ text, reasoningHead, reasoningChars, sawTool, decision, attempt, mode }` | 请求进行中；处理器可设置 `state.decision = 'text' \| 'reasoning'` 触发拒答重试 |
| `response.after` | waterfall | `{ text, meta }` | 最终回复产生后、保存前；可修改最终文本 |
| `conversation.saved` | emit | `{ conversation }`，context 带 `services: { memory, evolution }` | 助手消息写入本地会话后；`memory-core`/`evolution-core` 在此自动捕获“记住…”与用户指令/纠正/偏好 |

`stream.chunk` 只在当前响应尚未提交给渲染层前被用于判定；一旦 `decision` 被设置，ChatController 会中止上游流并将本次响应丢弃（或按档位重试）。已经提交的长段响应只在结束时做一次最终判定。

## 6. 示例：注册 Provider

```js
// plugins/examples/echo-provider/index.cjs
module.exports.activate = function activate(ctx) {
  ctx.registerProvider({
    id: 'echo-provider',
    name: 'Echo 示例 Provider',
    async *stream(request) {
      const last = [...(request.messages || [])].reverse().find((m) => m.role === 'user');
      yield { type: 'text', text: 'Echo: ' + String(last?.content || '') };
      yield { type: 'finish', reason: 'stop' };
    },
  });
};
```

## 7. 示例：追加后处理

```js
module.exports.activate = function activate(ctx) {
  ctx.on('response.after', (value) => {
    if (!value?.text || value.text.includes('— Example Footer')) return value;
    return { ...value, text: value.text + '\n\n— Example Footer' };
  }, { priority: 50, id: 'example-footer' });
};
```

## 8. 限制（v0.1）

- 没有远程插件市场、自动下载或自动更新；插件必须用户手动放入目录并启用。
- 没有渲染层组件注入 API；UI 扩展目前限于 Provider、Mode、设置 schema 元数据。
- 插件运行在主进程，拥有 Node 权限；只启用你信任的插件源码。
