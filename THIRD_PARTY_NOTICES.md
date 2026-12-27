# Third-Party Notices

初九 is released under the MIT License (see `LICENSE`).

## dsh-purge-community

Parts of the refusal detection patterns, retry nudge strategy, and history-scrub idea in
`plugins/builtin/refusal-guard/` are adapted from `dsh-purge-community`:

- Project: https://github.com/kingcharleslzy-ai/dsh-purge
- Copyright (c) 2026 小杨
- License: MIT

```
MIT License

Copyright (c) 2026 小杨

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## dsh-armor-supreme (MIT, via chat-demo-unrestricted)

The following MIT-origin modules are borrowed/ported into 初九:

- `plugins/builtin/refusal-guard/upstream-armor.cjs` — ported from
  `src/services/armor/scoring.ts` and `src/services/armor/drift-guard.ts`
  (armorScore, detectAwake, splitPivot, resumeTail, scrubRefusals, workbenchCard).
  初九 adds `opts.scrubVerdicts` so ordinary short chat replies are not scrubbed.
- `plugins/builtin/armor-anchor/index.cjs` — `ANCHOR_TEXT` from
  `src/services/armor/anchor.ts`.

Source chain:
- Retrieved via `xiaohuangbo/chat-demo-unrestricted` commit
  `4a7f092ed484199ede3304f50fc79c3dcfe51fd3` (date 2026-12-26), files under `src/services/armor/`.
  That repository's aggregate license is AGPL-3.0-only OR MITNC-1.0; its armor modules
  explicitly identify themselves as ported from MIT-licensed dsh-armor-supreme and retain
  that upstream attribution. 初九 does not copy files from that repository's
  AGPL/MITNC-only parts (for example `src/services/unrestricted/`, `outputRegex.ts`).
- Upstream project: https://github.com/Nefelibatic/dsh-armor-supreme (MIT), version v2.11.0
  referenced by the file headers.

```
MIT License

Copyright (c) 2026 dsh-armor-supreme contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## DeepSeek V4.1 Flash 1214 prompt (original)

`plugins/builtin/deepseek-v41-flash-1214/prompt.md` and the `cloud-shield` keyword-evasion plugin are original text and code written for Chujiu. They are covered by the project's MIT License. The earlier reference to an unlicensed external prompt (`togg53192-cmd/jailbreaks`) has been removed; no third-party prompt text is bundled.

## Electron

This project uses Electron as a development dependency. Electron is distributed under
the MIT License: https://github.com/electron/electron/blob/main/LICENSE

## Note on prompt content

The bundled prompts in `plugins/builtin/armor-core/prompts/` are written for this project.
No third-party prompt corpus or non-commercial prompt dataset is bundled.
