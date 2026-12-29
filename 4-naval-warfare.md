# 4-naval-warfare：海军战损与计数器（英译可读化复核）

状态　**已更新为实测口径**。日期 2026-12-01。本文件只记录问题与处理，不重建中文规则原文。

## 原问题（已修正）

原文写的是“海战计数器分格图形不可读、统计面板为空、战损无记录”。逐项复核后：

| 原判断 | 实测 | 处理 |
| --- | --- | --- |
| 计数器分格图形不可读 | 24 个海军计数器都有内容，均可读 | 删除该结论 |
| 统计面板为空 | 面板有分组、搜索骰、空袭按钮等，非空 | 删除该结论 |
| 战损无记录 | **这一条是真的**：19.6 空战损失此前不入账、不显示 | 已实现 |

## 已实现的战损通道

- `game.air_losses[]`：每次空战损失记 `{nation, code:"nas", n, reason, turn}`；`naval_air_loss_add()` 写入；
- CAP 永久损失落到 `opening_tf.ships[].nas_lost`，`naval_carrier_nas()` 按 `cf − nas_lost` 计算；
- 空袭日志逐轮写出空战结果，`naval_air_combat_resolve()` 支持最多 3 轮（19.11）；
- 面板在海战空袭阶段显示「空战损失 轴心 N / 西盟 M」。

## 不做什么

- 不重写中文规则原文，也不把 A3R 的数字搬进 AWAW；规则条号仍指向 `rules/` 与 `info/rules.html`；
- 不为了“看起来修好了”而动计数器渲染：实测渲染正常，改它只会引入回归。

## 验收

`node tools/test-all.js` → **52/52**；`tools/test-awaw-air-losses-critical.js` 与 `tools/test-naval-dom.js` 覆盖账本与面板显示。
