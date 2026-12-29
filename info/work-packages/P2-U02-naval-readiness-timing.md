# P2-U02 海军解翻面时点与行动资格

状态　核心时点通过验收，43/43 自动回归通过。SW 盒规则边界待修正，实机待复验。日期 2026-11-30。

## 目标

先完成新造、修复及已使用舰艇的翻面生命周期，再让拦截、护航和修舰使用同一套可用性判断。本包从 [P2-U01 验收记录](P2-U01-naval-inversion.md#2026-11-30-验收)接续。原实现只在本方下个回合**入口**解翻面，留港新舰与已换港新舰都晚于规则窗口，本包按 §21.71/§21.72B 把主时点挪到**本方玩家回合结束、重部署之后、交给对手之前**。

## 工作分解

| 步骤 | 实现内容 | 对应规则与本地入口 | 前端验收 |
| --- | --- | --- | --- |
| 1. 回合交接 ✅ | 下水/修复完成即翻面保留。`end_player_turn()` 开头调 `naval_uninvert_own("end")`，在本方重部署后、交棒前结算；`goto_turn_start()` 保留一次 `naval_uninvert_own("start")` 作为补给恢复与旧存档的兜底。建造当回合重部署换基地的舰艇由 `naval_note_redeploy` 把 `uninvert_after` 推到 `slot + 2`，必须随一个对手回合。AW/AS 共享阶段的每一次分段交接（`allied_stage_handoff`）只切分段不结算，整个盟军玩家回合结束时才解。 | [21.34](../../tools/rulestext/21.txt#L324)、[21.71–21.72B/C/E](../../tools/rulestext/21.txt#L1616)、[27.81–27.82B](../../tools/rulestext/27.txt#L777)、[28.82](../../tools/rulestext/28.txt#L463) | 下水两艘舰（一艘留港、一艘 NR 换港）后看三次角标：本方重部署前仍「翻」、对手回合开始留港舰已解、NR 舰仍「翻」、本方下个回合两者都解。对手阶段不出现拦截按钮（拦截未接）。 |
| 2. 补给和例外 ✅ | `naval_fully_supplied()` 用 `trace_land_supply(side)[hex] === 2` 判完整补给（SW/地图板盒视为补给源）；断补的本方舰不解翻面并写日志。§21.73 自动解翻面集中在 `naval_auto_uninvert()`：潜艇（地图 NR 过的除外）、SW 盒中的 ASW/运输船、西盟在 Atlantic/Pacific SW 盒与 U.S. 盒的海军（本回合 NR 进盒的除外）。§21.72D 美国例外在 `naval_note_redeploy()` 里按 `naval_us_theater_at_war()`（大西洋=对德/意开战，太平洋=对日开战）放行。§28.83 的新造 CVE 例外由「NR ⇒ slot+2」自然覆盖。 | [21.72A/D](../../tools/rulestext/21.txt#L1618)、[21.73A–C](../../tools/rulestext/21.txt#L1641)、[28.82–28.83](../../tools/rulestext/28.txt#L463)、[25.362](../../tools/rulestext/25.txt#L183) | 完整补给港、断补港与 SW 盒对照舰的角标/悬停原因；`inverted_note` 直接写「为什么翻面 + 何时能解 / 为何暂不解」。 |
| 3. 已有活动接入 ⚠️ 部分 | 巡逻结束返航现在立即翻面（`end_combat` 里 `naval_invert(n, "patrol")`），本回合末可解；普通港口→港口换基地**不**翻面（§21.224，21.311 的活动清单不含换港）；NR 本身不翻面（§28.82A），翻面舰 NR 后随一个对手回合（§28.82B）。失败换港、跨战区/跨盒换基地与 SW 盒撤出的翻面没接——这些动作本身还没实现（无拦截、无盒间换港、无舰艇撤出 SW 盒的入口）。 | [21.222/21.224](../../tools/rulestext/21.txt#L249)、[21.31–21.33](../../tools/rulestext/21.txt#L298)、[25.372](../../tools/rulestext/25.txt#L183)、[28.82A](../../tools/rulestext/28.txt#L463) | 同一支舰队：普通成功换港后仍是未翻面（还能在 NR 里动），完成巡逻后立刻「翻」并给出 21.32 的原因。 |

## 实现入口与存档

- `rules.js`：`naval_side_slot / naval_side_owns / NAVAL_INVERT_REASONS / naval_invert / naval_mark_inverted / naval_note_redeploy / naval_us_theater_at_war / naval_fully_supplied / naval_auto_uninvert / naval_uninvert_own / naval_uninvert_turn / naval_inversion_note`，挂点 `end_player_turn()`、`goto_turn_start()`、`end_combat()`、`states.naval_redeployment.redeploy`、`place_built_naval`、`shipyard_launch_ship`。
- 存档字段：`inverted / inverted_slot / inverted_reason / built_slot / uninvert_after / redeployed_slot`；旧存档缺这些字段时 `naval_uninvert_own` 按「立即符合条件」处理，读档本身不触发任何解翻面（没有 hook 在 load 上）。撤回靠 `push_undo` 的整份深拷贝回退。
- 前端：`play.js` 的 `apply_face` 用视图里的 `inverted_note` 刷新角标 title（为什么翻面、何时能解），角标与暗化样式沿用 P2-U01。

## 自动测试与交付

- `tools/test-naval-inversion.js`（重写）：下水即翻面与 `uninvert_after = 当前 slot`；留港舰在本方回合末（交棒前）解；NR 舰 `slot + 2` 且对手回合仍翻、本方下个回合解；补给判定与 §21.73 A/B/C 自动解；§21.72D 美国例外；§28.83 新造 CVE NR 进盒仍翻；巡逻返航翻面；旧存档与撤回；AW/AS 分段交替期间不解、盟军回合结束才解。
- `tools/test-naval-move.js`：同一战场港口→港口换基地不翻面（§21.224）。
- `tools/test-patrol.js`：巡逻结束返航翻面、`inverted_reason = patrol`、视图 note 写明原因。
- `tools/test-naval-redeploy.js`：未翻面舰 NR 后仍不翻面（§28.82A）；已翻面舰 NR 后 `uninvert_after = slot + 2`（§28.82B）。
- `tools/test-naval-dom.js`：角标 title 跟随 `inverted_note`（含「何时可解」），重画/解翻面时正确更新与移除。
- 收尾：`node tools/test-all.js` → 43/43。

## 明确留给后续包

- §21.222 失败换港/被拦截、§21.224 跨战区与跨盒换基地、§25.372 从 SW 盒撤出的翻面：动作入口本身未实现（拦截与海战、盒间换港、SW 盒撤出），等 §22 海战包一起接。
- §21.72A 的「完整补给」目前只查港口陆上补给等级 2，未接石油与海运补给判定。
- §21.73A 只排除「本回合在地图上 NR 过的潜艇」，SW 盒内的潜艇使用另有 §22.9 潜艇战的去处。
- 空军翻面（§18.7、§27.82A）仍归后续包。

## 增量验收记录

- 重新运行全部 43 个脚本。下水即翻面、留港新舰在本方回合末解翻面、换基地的新舰跨过紧接的对手回合并在下个本方开始时解翻面，均通过。AW/AS 中间交接不提前结算。已有巡逻返航和 DOM 角标测试通过。
- 用规则层探针检查现有例外实现。ASW 处于美国盒时被判为 §21.73B 自动解翻面；英国 CA 在印度洋 SW 盒返回符合 §21.73C、在太平洋 SW 盒返回不符合；在 SW 盒的潜艇仅因当季存在 NR 标记就被排除。§21.73B 只覆盖 SW 盒，§21.73C 所列 SW 盒是大西洋和太平洋，潜艇例外指地图上的 NR。该探针验证的是分类，实际回合状态还受补给与其他例外影响。见 [§21.73](../../tools/rulestext/21.txt#L1641)。
- 对新造 ASW 构造当季 NR 进大西洋 SW 盒的状态。现有代码把解翻面门槛推到下一本方回合，虽命中自动解翻面条件仍被门槛拦住。应按 §28.83 在该回合末解翻面，CVE 继续适用舰艇规则。见 [§28.83](../../tools/rulestext/28.txt#L471)。
- 浏览器状态检查与本地对局连接均超时，未改动已有对局。以上结果已纳入 [P2-N05 第 1 步](P2-N05-surface-naval-combat.md)。
