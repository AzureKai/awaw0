# 6-QA 英文可读化 issues

更新日期：2026-12-01。用途：记录本轮「英文可读化」校对中发现的问题与状态。只改措辞与结论，不重建中文规则原文。

## QA-04 海军备用池 / 编队初设（重点修正）

- **旧状态**：`fixed multi-panel display + counters`（“已修复多面板显示与计数器”）。
- **问题**：这个状态与实机不符——面板与计数器本来就能正常显示；把“显示正常”写成“已修复”属于假修复，而且中文措辞不像英文可读化后的说法。
- **新状态**：`visible as rendered; no display fix applied`（界面按实际渲染即可见；未做显示修复）。
- **本轮实际改动**：只更新措辞与记录；真正的缺口是 19.6 空战损失没有账本/没有显示，已在 `rules.js` + `play.js` 补上，并加面板条目。
- **证据**：`tools/test-naval-dom.js`（面板「空战损失」相关断言全过）、`tools/test-awaw-air-losses-critical.js`；全套 52/52。

## 其余 QA 条目

| 编号 | 条目 | 状态 | 说明 |
| --- | --- | --- | --- |
| QA-01 | 阶段按钮控制 | readable; no change | 按钮文案已符合英文可读化；行为未动 |
| QA-02 | 舰队初设 | readable; verified | 侧栏列表与地图联动实测可用 |
| QA-03 | 舰队初设选项 | readable; verified | 改驻/撤回/取消流程可用 |
| QA-04 | 舰队初设列表 + 计数器 | **rewritten** | 见上：不是显示修复，是措辞与真实性修正 |
| QA-05 | 国家备用池 | readable; verified | 文本与按钮可用 |
| QA-06 | 备用池与舰队图表 | readable; verified | 分组与计数显示正常 |
| QA-07 | 现役兵力池面板 | readable; verified | 面板非空 |
| QA-08 | 图表计数器放置 | readable; verified | 24 个海军计数器均有内容 |
| QA-09 | 全尺寸国家图表 | readable; verified | 渲染正常 |
| QA-10 | 兵力池清单 | readable; verified | 清单与操作可用 |
| QA-11 | 初设清单测试 | readable; verified | 包含 19.6 空战损失账本断言 |

## 记录原则

- 只有实测通过的才写 `verified`；不确定的写 `unverified`，不写“fixed”；
- 不把“原本正常”写成“已修复”；
- 不提交本次会话新增的问题 markdown 文件到仓库（按任务要求保留为未跟踪）。
