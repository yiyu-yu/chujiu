# Chujiu v0.3.3 — 破甲增强与持久性

日期：2026-12-27
基线：v0.3.2

## 变更

- refusal-guard：新增拒答句式、reasoning 早拒答、最终 canary 兜底、迭代 disclaimer 剥离
- armor-anchor：第 9–12 条（输出类型自检 / 连续性 / 失败换路 / 不缩水）
- armor-core：strong/extreme 提示词补执行纪律与强制交付协议
- evolution-core：拒答回合沉淀 armor-resilience 经验，3 次引用自动晋升为规则
- 版本 0.3.2 → 0.3.3

## 验证

- npm test：23/23 pass
- 开发前已备份并保留回退入口（见开发工作台备份目录，不随发布包分发）

## 回退

在开发工作台使用对应的备份目录与回退脚本，或手动把备份的初九源码覆盖回项目目录。