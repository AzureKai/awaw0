# P2-N19 航空参战、撤离和港内空袭

状态　**部分验收通过**。反空袭去重、撤离迁格与海上 CAP 单轮参战上限已复验。投入战力、双席位交接与港内攻击未通过。复核日期 2026-12-02，开包基线 55/55，本次自动回归 55/55，真实浏览器待验收。

## 独立验收

全套 `node tools/test-all.js` 通过 **55/55**，含反空袭、回合决策、海上空战、港内溢出和 DOM 脚本。真实浏览器连接超时，以下复测使用规则引擎的公开玩家动作，港内溢出取值另用决策状态测试。

| 验收项 | 独立结果 |
| --- | --- |
| 去重扣损通过，投入量仍有偏差 | J30、种子 1，`counterair 473:1` 仍把 D1 的 3 战力全部投入。D1 从 3 降至 1，U1 从 3 降至 2，账本分别记 2、1，射程外 D9 保持 3。上一轮误扣与双记已修，来源和投入量仍需用实际参战名单核对。 [§18.521](../../tools/rulestext/18.txt#L230)、[§19.6](../../tools/rulestext/19.txt#L629) |
| 待决锁定与撤离迁格通过，双席位未交接 | 以 AX 发起后的防守决策存档复测，AW 无继续按钮，提交也无效，AX 仍可点继续。待决时尝试结束空军段，段位保持 `air`。Solo 选择可用基地 472，防守单位从 473 移到 472 并翻面。 [§18.522–18.526](../../tools/rulestext/18.txt#L247) |
| 海上 CAP 原反例通过 | J28、种子 5，4 个中队出击对 1 个 CAP，只有 1 个来袭中队投入空战，并且只掷一轮。 [§19.12A](../../tools/rulestext/19.txt#L20)、[§23.415B](../../tools/rulestext/23.txt#L264) |
| 港内入口和结算未通过 | J30 的公开动作列出 `473:mixed:1`，提交后报「目标必须是港口格」且未保存分配。种子 1、同港有载机航母时，陆基对舰击落舰载机进入记账，抛出 `C is not defined`。全对舰对有陆基防守航空的港口直接进入舰队防空，未见 §23.411C 的航空防御掷骰。 [§23.411–23.413](../../tools/rulestext/23.txt#L219) |
| 港内溢出与轮次未闭环 | 构造防守骰造成来袭机 4 击落、1 驱散，反空袭参战数 2 的状态，现有完成函数未生成应有的 3 个溢出。通用反空袭还会写入只按阵营与格号消费的溢出字段。港内联合空袭的一个入口使用普通多轮反空袭，另一个仍允许多轮自动结算，应按 §19.12B 与 §23.411B 区分。 [§19.12B](../../tools/rulestext/19.txt#L20)、[§23.412B](../../tools/rulestext/23.txt#L231) |

未通过项由 [P2-N20 反空袭双席位与港内空袭联调](P2-N20-air-mission-integration.md) 承接。下文保留实现阶段的自测与记录。

## 当前仍未做的（如实清单）

除独立验收列出的缺项外，实现记录还列出以下近似与包外事项。

1. **NAS 逐枚算子没有独立图标/拖动**：数据、视图与面板文字都已逐枚，但没有图标与拖动交互，也不能点单枚 NAS 单独下令。
2. **搜索/反潜选兵按 23.11 机种表 + 单位级判定**：这正是规则要求的粒度；但「哪几枚去搜索/反潜」不做自动最优挑选（玩家逐个指定，或走 air_search 的合计模式）。
3. **撤离（23.461/23.462/23.462B）的近似**：撤离射程 3 格是近似值（引擎没有 18.52 的转场射程表，`staging` 未建模）；23.462B 追击只允许「本阶段先空袭过其原基地」的同一批陆基航空，且不改变它们已翻面的状态。18.523「被攻击过的基地不能当避难所」与 23.462A「最近的港优先」已做。
4. **包外**：SW 战加值（§24/25 未实现，subs/codebreaking/对潜攻击骰加成都无法接线）、战略轰炸（§26）、雷达/研究修正、19.31 掩护修正。

## 面板显示逐枚 NAS 明细

- `naval_carrier_nas_audit` 的每行已带 `units: [{ id, cf }]`；前端 `update_naval_air_buttons()` 把每枚 NAS 的 `id×cf` 渲染进「载机审计」行，保留的算子后缀「（保留）」，并暴露 `view.naval_combat.air.capWithheld`。`play.js?v=93`。
- 证据：`test-awaw-air-defense.js` 断言视图与审计里 `rows[0].units` 就是被保留的那枚；面板文本渲染由静态代码路径覆盖（现有 DOM 测试沙箱同时存在两份 `view` 对象，无法稳定断言该行文本，未加 DOM 断言）。
- 已补：面板为每枚 NAS 渲染 chip（`id×cf`），可单独下令「搜索 / 掩护 / 合回」（`air_search_unit`、`air_cover_unit`、`air_merge_nas`），DOM 测试断言通过。
- 未做（如实）：没有地图上的逐枚图标/拖动；chip 上没有「拆出 1 中队」按钮（拆/合仍在动作层与 `air_split_nas`）。

## 掩护中队数按逐枚算子计数（23.415C）

- `air_cover(n)` 与 `air_cover_unit(id)` 现在都把**每枚掩护算子的中队数按其 `cf` 记**（AAS/NAS 的 cf 即中队数），记进 `C.air_cover.used = { id: cf }`；`C.air_cover.n` 由逐枚用量求和并封顶 8。
- `air_cover_remove(id)` 同步删除用量并重算总数；`naval_air_strike` 的 `coverSq`（参战掩护中队数、抵减攻击骰与 23.415D 判定）改为优先读 `cover.used` 的逐枚求和，缺失时退回旧 `cover.n`。
- 视图新增 `view.naval_combat.air.airCoverUsed`。
- 这也修掉一个旧偏差：此前一枚 cf 3 的 NAS 算子只算 1 个掩护中队，现在是 3 个（与 CAP/搜索口径一致）。
- 证据：`test-awaw-air-combat.js` 的 cf 3 掩护断言更新为 3 个中队；`test-awaw-air-defense.js` 新增「两枚掩护算子（cf 2 + 1）→ n=3、used 逐枚、视图一致、移除 COV1 后 n=1 且翻面复原」。全套 **55/55**。
- 未做（如实）：掩护哪些算子仍需 `air_cover_unit` 逐个指定（不会自动挑选最优组合）；23.415D 的「掩护参战即失去 CAP +1」按是否有掩护中队判定，不看具体算子。

## 空中掩护损失逐枚化（23.415C）

- 新增 `air_cover_losses_apply(cover, n)`：CAP 没吸收完的击落**落到具体掩护算子**上（扣 `cf`、归零即击落、记 `cap-air-combat-cover` 账本条目、同步 `cover.n`）。
- `naval_air_strike` 的防守方损失改为两段：先 `naval_cap_losses_apply` 给 CAP（跳过保留枚），剩余 `defElim − CAP吸收` 再交给 `air_cover_losses_apply`；日志分别写「23.415C：空中掩护损失 … −n 中队」/「只吸收了 k 个击落」。
- 账本 reason `cap-air-combat-cover` 在 `air_force_reconcile` 里按**陆基列**归类，掩护损失不会被误算成舰载损失。
- 顺手修了隐患：CAP 损失记账的 `hex` 之前引用了不存在的 `x` 变量（会写成 null），改为 `C.hex`。
- 证据：`test-awaw-air-defense.js`——掩护 3 中队扣 2 → 算子 3→1、`cover.n` 同步 1、账本 reason 为 `cap-air-combat-cover`；再扣 3 → 只吸收 1 点、剩 2 点、算子被击落。全套 **55/55**。
- 已修：`coverSq`（抵减攻击骰与 23.415D 判定）现在读 `C.air_cover.used` 的逐枚 cf 求和，不再用 `cover.n`。
- 未做（如实）：掩护哪些算子由 `air_cover_unit` 逐个指定，没有自动挑选最优组合。

## 23.131B：港内对舰的 AAF 拆成 AAS（本轮补齐）

- `naval_air_strike` 在 23.11F 港内对舰路径上，把参与对舰的 AAF 用 `aaf_to_aas` 拆成 AAS（1 AAF = 3 AAS），再用 AAS 的 `cf` 组成攻击池：
  - 原来的 AAF 消失（`dead = true`），损失按 19.6 记到 **AAS** 而不是 AAF；
  - 日志写「23.131B：港内对舰的 AAF 拆为 AAS 参战（N 枚 AAS，合计 M 中队）」。
- 这样 23.131B「用作对舰攻击的 AAF 视作 AAS」就不再只是一句注释；反空袭路径早先已拆 AAS，两条路径现在口径一致。
- 证据：`test-awaw-air-combat.js`——港内对舰空袭后原 AAF 消失、场上多出 3 枚 AAS、账本里出现 AAS 条目且**没有** AAF 条目。全套 **55/55**。
- 后续已补：空中掩护（23.415C）改成逐枚 `air_cover.used`；港内对舰与本条一致。
- 未做（如实）：搜索/反潜选兵仍是单位级判定（一艘/一枚算子整体出动，见下条）。

## 搜索选兵逐枚化（22.4422B）

- 新增 `carrier_search_free_units(side, C)`（跳过被保留的 CAP 与已被派去搜索的算子）、`carrier_search_free_cf(side, C)`、`carrier_search_plan(side, C, n)`。
- `air_search` 不再只记「舰载 n 个中队」这个数：`carrier_search_plan` 把 n 个中队**派到具体 NAS 算子**上（战力低者优先），记进 `C.search_carrier_used[side] = { id: cf }`，`C.search_carrier_ids` 供显示。
- 攻击池（`naval_air_available`）扣减改为**按逐枚用量求和**，有逐枚就用逐枚、没有就退回旧的 `search_carrier` 计数——旧存档与旧测试不受影响。
- 视图新增 `view.naval_combat.air.searchCarrierIds` / `searchCarrierUsed`。
- 证据：`test-awaw-air-defense.js`——航母 cf 3，派 2 个中队搜索后：`search_carrier_used` 正好 1 枚算子被派 2 点、攻击池 `searchCarrier === 2` 且舰载可攻击量 3→1、视图暴露同一枚算子。全套 **55/55**。
- 已补：新增 `air_split_nas(id, n)`（动作 `air_split_nas` 枚举 `id:1..cf-1`）——把一枚 NAS 的若干中队拆成独立算子（继承翻面、记 `from_split`），这样就能只派一部分中队去搜索/掩护，其余留着攻击（22.4422B/23.11）。
- 已补合回：`air_merge_nas(id)`（动作同名，枚举有拆出中队的原算子）——把拆出的中队战力合回原算子，任一方翻面则合回后翻面，超容量部分自动分出新算子。
- 未做（如实）：`air_search` 的合计模式（不指定算子）仍是整枚算子出动。

## 保留 CAP 落到逐枚 NAS（23.415A）

- 新增 `carrier_nas_units_of(units)`：把 TF 里的逐枚 NAS 展平成 `{id, cf, ship}`。
- `cap_withhold(n)` 除了设 `C.cap_limit`，还把「保留不参战」落到**具体 NAS 算子**上：按战力升序取前 n 枚记进 `C.cap_withheld_ids`（战力低的先留）。
- `naval_cap_losses_apply(units, elim, { skipIds })` 与 `carrier_nas_lose(sh, n, { skipIds })` 支持跳过保留的算子——**保留的 CAP 不会替别人挨打**（23.415A 的实质）。
- 视图 `view.naval_combat.air.capWithheld` 暴露保留清单；`naval_carrier_nas_audit` 的每行加 `units: [{id, cf}]` 明细。
- 证据：`test-awaw-air-defense.js` 三条——保留后损失落不下来、不跳过时正常扣；`cap_withhold(1)` 后状态/视图/审计三处一致。全套 **55/55**。
- 已修：保留与搜索都改成逐枚 NAS（`cap_withheld_ids`、`search_carrier_used`），不再按航母总量计数。
- 已补：面板逐枚 NAS chip 会显示 `id×cf` 并标注「（保留）」，可单独下命令。
- 未做（如实）：没有地图上的逐枚图标。

## 舰载 NAS 的逐枚表示（23.154：双读兼容 + 自动展开）

- `naval_combat_begin` 现在先对双方的 TF 调 `carrier_nas_materialize`，所以**进入海战的航母自然带上逐枚 NAS 算子**，不需要玩家或调用方额外操作（幂等，重复进入不会重复展开）。
- 证据：`test-awaw-air-defense.js`——用真实的 `naval_combat_begin` 开战，断言航母已带 `nas_units`、可用 3；随后连打 4 次空袭，`naval_carrier_nas_audit` 一致且 `air_force_reconcile` 平衡。全套 **55/55**。
- 已修：逐枚 NAS 已参与 CAP 保留（23.415A）与搜索选兵（22.4422B）。
- 未做（如实）：新造下水与打捞入列的航母要到第一次进入海战时才展开（`naval_combat_begin` 里 `carrier_nas_materialize`）。

## 舰载 NAS 的逐枚表示（23.154 第一步：双读兼容）

- 每艘航母可带 `s.nas_units = [{ id, cf }]`（逐枚算子）。新增三个助手：
  - `carrier_nas_available_of(sh)`：有逐枚算子就读它，否则退回旧口径 `cf − nas_lost`；
  - `carrier_nas_materialize(units)`：把可用 NAS 展开成逐枚算子（幂等）；
  - `carrier_nas_lose(sh, n)`：从逐枚算子扣损失，并把 `nas_lost` 作为**派生量**同步，旧代码与审计都不受影响。
- `naval_carrier_nas` 与 `naval_cap_losses_apply` 改成「优先逐枚、缺失退回派生」，所以 12 处调用点一处都不用改就兼容了；有算子的场景损失真正落到具体 NAS 上。
- 证据：`test-awaw-air-defense.js`——展开后可用仍 3、扣 2 点后可用 1 且 `nas_lost === 2`；另一场景把逐枚算子接进真实空袭，损失继续扣到算子且 `naval_carrier_nas_audit` 仍然一致、`nas_lost` 与账本同步。全套 **55/55**。
- 已修：`naval_combat_begin` 已对双方调用 `carrier_nas_materialize`（进入海战即自动展开）；CAP 保留也已逐枚。
- 未做（如实）：进海战之前（例如港内审计面板）仍可能看到未展开的旧数据。

## 勾稽结果上屏（玩家可见）

- 顶层视图新增 `view.air_audit`（= `game.air_audit_last`，即上回合末自动对账的结果）。
- `play.html` 加常驻行 `#air_audit_line`，`update_air_audit_line()` 在 `on_update` 里渲染：平衡显示「空军勾稽（第 N 回合末）：平衡」；不平衡显示「⚠ 空军勾稽不平衡（第 N 回合末）：de 陆基差 1／舰载差 −1」。`play.js?v=92`。
- 证据：`test-naval-dom.js` 断言不平衡时该行有 ⚠ 文案与逐国差额。全套 **55/55**。
- 未做（如实）：只在海军空袭面板附近显示一行文字，没有做可展开的明细表。

## 回合末自动勾稽（把对账放进流程，而不是只靠测试）

- `end_player_turn` 现在先调 `air_force_audit_turn_end()`，再拍新快照：拿上一张 `turn-end` 快照与本回合末对比——平衡且账本有变动就写「空军勾稽平衡（第 a→b 回合，账本 n 条）」；不平衡就写「⚠ 空军勾稽不平衡 …（逐国 陆基差/舰载差）」，并把结果留在 `game.air_audit_last`。
- 这条是**流程内的自我检查**：以后任何新规则改动只要漏记损失，玩家回合末的日志里就会自己冒出来，不必等到有人写测试。
- 证据：`test-awaw-air-combat.js`（正常记账 → 日志「空军勾稽平衡」；故意漏记 1 点 → 日志出现「⚠ 空军勾稽不平衡…陆基差 1」，且 `air_audit_last.balanced === false`）。全套 **55/55**。
- 未做（如实）：只在玩家回合末触发，回合中途不检查；也没有把 `air_audit_last` 做成 UI 面板。

## 勾稽升级为按列对账（陆基 / 舰载分开）

- 之前 `air_force_reconcile` 只比**总量**，所以「陆基损失错记到舰载」这种串账会被总量抵消掉、看不出来。现在账本按来源分成两列：`cap-air-combat`（记在舰名/航母 `nas_lost` 上）算舰载列，其余都算陆基列；两列各自与兵力差对比，任一行非零即判不平衡。
- 这一步立刻抓到了真实的分类问题：反空袭的账本条目 `air_loss_record` 会带 `unit = 算子 id`，早期按「有 unit 就是舰载」分类，导致整场反空袭被判成串账（de 陆基差 +5 / 舰载差 −5）。改成按 `reason` 分类后归零。
- 前端不平衡提示也改成「陆基差 x/舰载差 y」。`play.js?v=90`。
- 证据：`test-awaw-air-combat.js` 新增反例——同一条损失正常记则平衡，手动改成 `cap-air-combat` 后立即判不平衡，且 `land.diff === 2`、`carrier.diff === -2`。全套 **55/55**。
- 未做（如实）：仍是按国籍/按列的总量对账，不核对具体算子编号。

## 全兵力勾稽（19.6/23.154 的「跨阶段对账」）

- 以前只有**单次任务内**的对账（算完这次空袭，看看账本对不对）。现在补上跨阶段的全量勾稽：
  - `air_force_totals()`：按国籍汇总「陆基战力 + 舰载可用 NAS」；
  - `air_force_snapshot(label)`：拍快照（兵力 + 账本游标），`end_player_turn` 自动拍一张 `turn-end`；
  - `air_force_reconcile(label)`：把「快照 → 现在」的兵力差与这段账本按国籍对比，给出 `balanced` 与逐国 `diff`。
- 视图新增 `view.naval_combat.air_reconcile`，前端显示「兵力勾稽（turn-end）：平衡 / 不平衡 ⚠ …」。`play.js?v=89`。
- 证据：三条集成测试——
  1. 反空袭全流程后勾稽平衡（按种子扫描出「确有损失」的局面）；
  2. 海上空袭（含 CAP 与舰载损失）后勾稽平衡；
  3. **反例**：故意漏记 1 点损失，勾稽立即判为不平衡且 `diff === 1`。
  全套 **55/55**。
- 未做（如实）：勾稽只统计陆基战力与舰载可用 NAS 的**总量**，不核对具体算子编号；也没有把 `air_force_history` 做成玩家可见的完整战报。

## 舰载机损失的逐舰审计（23.154）

- 舰载 NAS 仍没有独立算子，但「损失记在航母 `nas_lost` 上」这件事以前**无法核对**。新增 `naval_carrier_nas_audit(units)`：逐舰列出 `cf` / `lost` / `available` 与账本里记在该舰名下的 `cap-air-combat` 合计，并给出 `consistent`（两者是否相等）。
- 视图里新增 `view.naval_combat.carrierAudit.{AX,AW}`；前端在空袭面板顶部渲染「载机审计：AW HMS Ark 2/3（账本 1）」这样的行，不一致时带 ⚠。`play.js?v=88`。
- 证据：`test-awaw-air-defense.js` 连打 8 次空袭，**每次**都断言 `audit.consistent`、审计合计 == `naval_carrier_nas`、逐舰可用/损失在范围内；`test-naval-dom.js` 断言审计行渲染。全套 **55/55**。
- 已升级：`before_after` 已按逐枚算子（`nas_units`）记账，CAP 保留、搜索选兵与损失都落到具体算子。
- 已补：逐枚记录现在同时是面板 chip 的数据源，可点单枚算子下命令。
- 未做（如实）：没有地图图标/拖动。

## 第一段补齐（拆分/合并的两条派生限制，23.131A/23.131B）

- **已出击不能再拆**：本方 `air_used > 0` 或有出击记录时，`air_split_aaf` 被拒（提示层也不再下发该动作）——编成重组必须发生在派出飞机之前。
- **已执行任务的 AAS 不能合并回去**：`air_merge_aas` 排除本轮已派去搜索（`search_air_ids`）或被指派掩护（`air_cover.ids`）的 AAS，只合并空闲的那部分；部分合并时日志写明哪些已被派出去执行任务。
- 证据：`test-awaw-air-combat.js`（出击后拆分被拒且状态不动；拆 3 枚 → aass 去搜索 → 只合并回 2 战力 AAF，搜索中的 AAS 保留且未被合并）。全套 **55/55**。
- 未做：港内攻击（23.11F）仍按规则**直接放开全部陆基机种**（AAF 可原样对舰，不需要先拆），所以那里没有强制拆分路径；这是规则本身如此，不是缺口。

## 第一段补齐（陆基对舰的 AAS 拆分路径，23.131A/23.11E/23.152D）

- 新增两个空袭阶段动作：`air_split_aaf(id)`——把本方射程内的 AAF 现场拆成 3 枚 AAS；`air_merge_aas(key)`——把某组已拆开的 AAS 合并回 AAF 并翻面（`aas_recombine`）。
- 为什么这样做而不是在 `naval_air_strike` 内部偷偷拆：查询函数（`naval_air_available`）必须无副作用；把拆分做成玩家动作，既保持纯度，也让 23.131B 的「先拆再按型分配任务」有了真实入口。
- 效果：拆之前海上对舰池为空（**23.11E** 只允许 NAS 与攻击 AAS）；拆之后池里只出现 `aasa`（`aass` 只能搜索、`aasc` 只能掩护，由 23.11 表挡掉）。
- 前端新增「拆 <id>」「合 <key>」按钮，`play.js?v=87`。
- 证据：`test-awaw-air-combat.js`（拆前池空 → 拆出 3 枚 → 池里只有 aasa → 合并回翻面 AAF、无残留）、`test-naval-dom.js`（两个按钮）。全套 **55/55**。
- 未做：港内攻击（23.11F）仍放开全部陆基机种，没有强制「先拆再选攻击 AAS」；23.131B 的其余派生限制（例如某型 AAS 已被分配后不能再拆合）未做。

## 校验（CAP 空战的一轮制，19.12A）

- 规则上 CAP 与来袭机的空战**只结算一轮**（19.11 的多轮规则只用于反空袭）。引擎本来就是 `maxRounds = 1`，但日志没写、也没有测试锁定，容易被后来的改动破坏。
- 现在日志明写「19.12A：CAP 与来袭机的空战只结算 1 轮（19.11 的多轮规则只用于反空袭）」，并由 `test-awaw-air-defense.js` 以 **8 对 8** 的大军力场景断言「有第 1 轮、绝不出现第 2 轮」。
- 同时更正了上一轮的错误记录：CAP 侧不需要脱离宣告，因为根本没有第二轮。

## 第四段补齐（港内反空袭的脱离权，19.12B）

- 新增 `port_counterair_limit(n)`：防守方在结算前宣告「本次港内反空袭只打 n 轮后脱离」（n=1–7）。`port_counterair` 把 `P.counterairLimit` 当轮数上限传给空战；若停在因上限、且双方都还有中队，日志写「19.12B：… 防守方在 N 轮后脱离，空战结束（双方仍有中队）」。
- 为什么用「宣告轮数」而不是「每轮暂停问一次」：本引擎的动作是整段结算，没有轮间中断点；宣告轮数在规则效果上等价（19.12B 的实质就是防守方单方面决定不再打下去）。
- 前端新增「脱离 N」按钮，`play.js?v=86`。
- 证据：`test-awaw-air-combat.js`（上限 1 时 40 颗种子**一律只打 1 轮**；存在「双方仍有中队、按宣告脱离」的日志；对照不设上限时存在多轮局面）、`test-naval-dom.js`（按钮）。全套 **55/55**。
- **更正**：CAP 空战按 **19.12A 只打一轮**，本来就不需要脱离宣告；已在日志里明写「19.12A：CAP 与来袭机的空战只结算 1 轮」，并由测试锁定（8 vs 8 大军力下也不会出现第 2 轮）。上一轮把这条记成缺口是错的。

## 第四段补齐（港内反空袭改为多轮空战，23.412/19.12）

- `port_counterair` 之前只掷**一轮**空战（`naval_air_combat_round`），把多轮空战压成了单轮。现在改为 `naval_air_combat_resolve(..., 8)`，按 19.12 一直打到一方没有中队或到上限，日志写「空战 N 轮」。
- 损失的分配与 `air_loss_record` 记账不变，所以账本仍然对得上。
- 证据：`test-awaw-air-combat.js` 用**种子扫描**找到能打出 ≥2 轮的种子，断言「空战 N 轮」出现且「战力减少 == port-counterair 账本合计」。全套 **55/55**。
- 已补：19.12B 的防守方脱离以上一条的「宣告轮数」形式实现（`port_counterair_limit`）。

## 第一段补齐（航路沿途发现 + 掩护单枚移除）

- **22.451A 航路沿途**：`naval_spot_air(side, hex)` 现在接受单个格或格数组并按单位 **去重** 计数；`interception_resolve` 传入「拦截格 + 申报航路各格」，所以射程只够到航路某一段的搜索机也算——这才是规则原文「拦截格或航路沿途任意格」的语义。
- **23.415C 单枚移除**：新增 `air_cover_remove(id)`，从编组里删掉一枚并复原它的翻面；提示层为编组里每个 id 下发移除动作，`air_cover_clear` 仍保留整体清空。
- 证据：`test-awaw-air-combat.js`（航路数组去重计数、射程外为 0；掩护移除后编组与翻面状态正确）。全套 **55/55**。

## 第一段补齐（空中掩护逐枚指定）

- 新增 `air_cover_unit(id)`：逐个把单位加入掩护编组（可累加、上限 8、加入即翻面 18.42）；`air_cover_clear`：清空并把**由本动作翻面的**单位复原为未翻面。
- 提示层为每个可选单位下发一个 `air_cover_unit(id)` 动作——**避免组合爆炸**（不必为每个子集生成动作），旧的 `air_cover(n)` 仍可用（按序取前 n 枚）。
- 前端新增「掩护 <id>」按钮与「取消掩护」按钮，`play.js?v=85`。
- 证据：`test-awaw-air-combat.js`（逐枚下发、逐个加入、翻面、累加、清空复原）、`test-naval-dom.js`（按钮）。全套 **55/55**。
- 已补：`air_cover_remove(id)` 支持单枚移除并复原翻面。

## 第一段补齐（AAF→AAS 真正接入反空袭，23.131A/23.152A/23.152D/23.153）

- `counterair_strike` 不再用「AAF 战力代表 AAS 合计」的近似：选中的 AAF 调 `aaf_to_aas` **真的拆成三型 AAS 算子**，`K.attUnits` 换成 AAS 的 id，日志写「23.131A：AAF 已拆为 AAS 参战 …；23.153：每枚 AAS 计 1 个中队」。
- 空战按 AAS 枚数计中队（1 枚 = 1 中队），损失逐枚落在 AAS 上。
- 结束（`counterair_finish`）时调新增的 `aas_recombine(ids)`：按 `from_aaf` 分组，**剩余战力**合并成 AAF 并翻面（23.152D）；战损不足 3 枚时日志明写「不足 3 枚按剩余战力」。
- 证据：`test-awaw-counterair.js`（用固定骰种观察拆分状态：三型都有、合计即中队数、原 AAF 下场；结束后只剩一枚翻面 AAF 且战力不超过交战合计、不残留 AAS）。全套 **55/55**。
- 未做：`aas_to_aaf` 的严格三枚合并用于**手工**拆合，反空袭结束走的是「按剩余战力」的 `aas_recombine`；23.131B 的「拆开后各型限制」在**非反空袭**任务里仍按机种表（23.11）判定，未做逐枚 AAS 的任务分配。

## 第 19.6 段补齐（攻击方舰载机损失也落账）

- 海上空袭里攻击方剩余的击落（陆基打光后的部分）以前只在日志里说「由舰载机群承担」，实际没有扣任何载机。现在用 `naval_cap_losses_apply(本方 TF, left)` 落到本方航母的 `nas_lost`，并记 `cap-air-combat` 账本条目（`unit` = 舰名）；落不下的部分明写「仍有 N 个中队的损失无处落账」。
- 顺带验证了防守方侧本来就自洽：`nas_lost` == `cap-air-combat` 账本合计 == `naval_carrier_nas` 的减少量。
- 证据：`test-awaw-air-defense.js` 两条——「载机损失与账本对账」（防守方）与「攻击方舰载机 nas_lost == 账本」（攻击方）。全套 **55/55**。
- 未做：舰载 NAS 没有独立算子，损失只体现在航母的 `nas_lost` 上；23.154 的「逐枚 AAS 损失」在舰载侧仍是数量记账。

## 第一段补齐（搜索机协助拦截 22.451A/23.11A）

- 新增 `naval_spot_air(side, hex)`：射程内、**未翻面**、属于本方的搜索 AAS/NAS 数量（攻击/掩护 AAS 不算）。
- `interception_resolve` 里把 `ctx.air` 从写死的 0 改为 `naval_spot_air(side, hex)`，于是 `intercept_dice_count` 的「空中侦察」因子接上了 22.451A：每枚 +1 骰、**最多 +3**；被用来搜索的航空**不翻面**（23.11A）。
- 证据：`test-awaw-air-combat.js`（2 枚 → +2 骰、5 枚 → +3 骰封顶、搜索AAS/NAS 计数、攻击AAS 与翻面单位不计、非本方为 0）。全套 **55/55**。
- 已补：22.451A 的航路沿途发现（`naval_spot_air` 接受格数组并去重）。仍未做：潜艇协助（`subs`）与密码（`codebreaking`）恒为 0。

## 第一段补齐（掩护与搜索互斥 22.4422A）

- `air_cover` 的候选池排除 `C.search_air_ids[本方]` 里的单位；`air_search` 的候选池排除 `C.air_cover.ids`。两边的提示枚举也按同一规则过滤——所以互斥是**在动作枚举层就生效**，不是点了才报错。
- 证据：`test-awaw-air-combat.js`：AX 先用 NAS 搜索 → AX 作为防守方时 `view.actions.air_cover` 为空；先被指派掩护 → `view.actions.air_search` 为空。全套 **55/55**。
- 已补：掩护单位逐枚指定（`air_cover_unit(id)` / `air_cover_remove(id)` / `air_cover_clear`），旧的数量版保留。

## 第一段补齐（舰载 NAS 搜索 22.4422/23.11B）

- `air_search(n)` 的候选池从「仅陆基」扩为「陆基搜索AAS/NAS + 舰载 NAS」：超过陆基数量的部分记在 `C.search_carrier[side]`，日志分别写出陆基与舰载各几个中队。
- `naval_air_available` 用 `search_carrier` 扣减 `carrier`/`carrierLeft`/`total`（22.4422B：搜索过的舰载 NAS 本轮不能攻击），并新增视图字段 `searchCarrier`。
- 提示 `air_search` 的上限改为 `min(3, 陆基搜索池 + 可用舰载 NAS)`；前端新增「搜索 n」按钮，`play.js?v=84`。
- 证据：`test-awaw-air-combat.js`（航母 6 点 NAS → 搜索 2 → 只剩 4 点可攻击、总数同步减少）、`test-naval-dom.js`（搜索按钮）。全套 **55/55**。
- 已补：22.4422A 的掩护/搜索互斥（池与提示双层过滤）。仍未做：搜索对潜艇攻击骰的加成（23.11B 后半句），因为引擎没有 SW 战结算流程。

## 第 18.526 段补齐（驱散让陆基算子翻面）

- 海上空袭里攻击方的**驱散（abort）**以前只从出动数里扣掉，算子不翻面。现在 CAP 驱散（`capTotal.attAbort`）+ 防空驱散（`ad.abort`）合为 `attAbort`，按 DRM 顺序把未翻面的参战陆基 NAS/AAS 翻面，日志「18.526/23.416B：攻击方被驱散的陆基单位翻面 …」；不足部分明写由舰载机群或已翻面单位承担。
- 证据：`test-awaw-air-defense.js` 用**固定骰种** `g.seed` 搜索能产生驱散的种子，断言「日志说翻面 → 算子 `inverted === 1`」，并断言必然找到这样的种子（不靠随机运气）。全套 **55/55**。
- 未做：驱散对**舰载 NAS** 的表示（仍按航母侧）；翻面后的 `air_uninvert_own` 衔接已有（18.71 回合末/初解翻面 + 18.72C/D 延迟）。

## 第 23.154 段补齐 3（海上空袭的攻击方损失落到算子）

- `naval_air_strike` 之前只把攻击方击落记在 `air_used` 的出动数上，**具体算子战力不减**。现在：CAP 空战击落（`capTotal.attElim`）+ 防空骰击落（`ad.kill`）合为 `attElim`，按 19.6「最低 DRM 国籍先受损」落到 `avail.landUnits` 里的具体陆基 NAS/AAS，扣战力并 `air_loss_record(..., "naval-air-strike", C.hex)`。
- 陆基不够的部分仍由舰载机群承担，日志明确写「另有 N 个中队的损失由舰载机群承担」——不假装已经逐枚处理舰载机。
- 证据：`test-awaw-air-defense.js` 新增「算子战力减少 == `naval-air-strike` 账本合计」（反复空袭直到陆地 NAS 被打光）。全套 **55/55**。
- 已补：驱散对陆基算子的翻面（18.526A），海上空袭与反空袭两侧都接。仍未做：舰载 NAS 的逐枚损失（仍由航母侧表示）。

## 第 23.154 段补齐 2（港内反空袭与 CAP 损失同样去双记）

- 同一类错账在 `port_counterair`（港内反空袭部分）也有：先扣战力再调 `naval_air_loss_add` → 改成 `air_loss_record`（只记账）。
- `naval_air_strike` / `land_port_strike` 的 **CAP 永久损失** 更严重：损失已经落在舰上 NAS（`naval_cap_losses_apply`），却又调 `naval_air_loss_add` 去扣同国籍陆基 NAS 战力——等于凭空多扣一次陆基航空。改成 `air_loss_record_plain({ nation, code:"nas", n, reason:"cap-air-combat", unit: 舰名 })`，只记账。
- 证据：`test-awaw-air-defense.js` 新增「CAP 损失不牵连陆基 NAS」——反复空袭后同格陆基 NAS 战力保持不变，CAP 条目带国籍与数量。全套 **55/55**。
- **新发现（未修，记录在案）**：海上空袭中**攻击方陆基 NAS 的击落/驱散只记在 `air_used` 的出动数上，没有落到具体算子的战力**——这是比双记更深的建模缺口，改动面大（要引入逐枚参战名单），留待后续。

## 第 23.154 段补齐（反空袭损失记账去双记）

- **发现真实 bug**：`counterair_next_round` 对攻守双方的击落**既扣了算子战力，又调用 `naval_air_loss_add`**——后者会再按国籍扣一次同格 NAS 战力，于是「战力减少量」是账本的 2 倍，账本对不上。
- 修法：新增 `air_loss_record(a, n, reason, hex)`，**只记账不扣战力**（战力由调用点扣），记 `nation/code/type/unit/turn/hex`；攻守两条路径都改用它。
- 证据：`tools/test-awaw-counterair.js` 新增「三方对账」——反空袭前后**算子战力减少量 == 账本合计**，且每条损失都能追到具体算子。全套 **55/55**。

## 第一段补齐（搜索单位不得再攻击 22.4422B）

- `naval_air_available` 把 `C.search_air_ids[side]` 里的单位从攻击可用池中剔除，并给出 `searchCommitted` 计数——搜索占用的战力不再计入 `total`/`land`。
- 因为 `naval_air_strike` 的 `pool` 来自 `avail.total`，22.4422B 在普通空袭与惊喜空袭两条路径上同时生效（惊喜只取 `carrierLeft`，本来就是舰载，不受陆基搜索影响）。
- 证据：`test-awaw-air-combat.js`（2 个搜索中队占用 4 点战力、攻击池只剩 AT3、搜索单位不在 landUnits 里）。全套 **55/55**。
- 未做：**舰载 NAS** 分配去搜索后同样不许攻击，但本版搜索池只取陆基（`naval_land_nas`），舰载搜索未接入。

## 第一段补齐（海上对舰机种 23.11E + 空中搜索骰 22.4422）

- **23.11E**：海上对舰的陆基名单收窄为 `["nas","aasa"]`（攻击AAS + NAS）；搜索/掩护 AAS 不能对海。港内仍按 23.11F 放开。
- **22.4422 空中搜索**：动作 `air_search(n)` 从 `air_role_allows("search", ...)`（搜索AAS + NAS）里分配 n 个中队，`C.search_air[side]` 计入 `naval_search_dice`——**每中队 +1 骰，最多 +3**（22.4422C）；搜索**不翻面**（23.11B），并记 `C.search_air_ids` 供「本轮不再攻击」使用。
- 视图 `naval_combat.air.searchAir`。
- 证据：`test-awaw-air-combat.js`（攻击AAS 可对海、搜索/掩护不可对海；搜索 +2 骰、上限 +3、不翻面、只用搜索AAS）。全套 **55/55**。
- 未做：`C.search_air_ids` 的「本轮不得再攻击」尚未强制；22.4422B 的攻击禁用需要接到 `naval_air_strike` 的可用池里。

## 第一段补齐（23.11 分型活动限制表）

- `AIR_ROLE_TABLE` + `air_role_allows(activity, code, opts)`：逐条转写 23.11 A–F——
  - `spot`/`search`：搜索AAS + NAS；`cap`：舰载 NAS（`carrierBased:false` 时拒绝）；
  - `cover`：掩护AAS + NAS；`strike_at_sea`：攻击AAS + NAS + kamikaze；
  - `strike_in_port`：AAF + 三型 AAS + NAS + kamikaze（23.11F）。
- **接入点**：`air_cover` 的可用名单与提示现在都过 `air_role_allows("cover", ...)`——**AAF 不能直接提供空中掩护，必须先拆成掩护 AAS**（23.11D）。这改正了上一轮「AAF 当掩护」的做法。
- `naval_land_nas(..., {includeAAF:true})` 的陆基航空码表扩展为 `nas/aaf/aasa/aass/aasc`，拆分后的 AAS 才算“陆基航空”。
- 证据：`tools/test-awaw-air-combat.js`（表逐条断言 + 空中掩护只允许 aasc/NAS）。全套 **55/55**。
- 未做：`strike_at_sea` 还没接入海上对舰的选兵（海上空袭目前仍只用 NAS）；`spot`/`search` 的骰数加成未接入。

## 第一段补齐（AAF ↔ AAS 转换本体，23.131–23.134/23.144）

- 数据层确认：`data.js` 的 `air_types` 里已有 `aasa`（攻击AAS）/ `aass`（搜索AAS）/ `aasc`（掩护AAS），带图像与 `speed 4`，所以三型算子是可落地的，不需要新数据。
- `aaf_to_aas(aaf)`：按 23.132 拆成一枚攻击 + 一枚搜索 + 一枚掩护 AAS；**翻面与 `uninvert_after` 继承**（23.144）。
- `aas_to_aaf(ids)`：要求恰好 3 枚、三型各一、同国籍同格、都未阵亡；合并后战力合计，**任一 AAS 翻面则 AAF 翻面**（23.144）。
- 战力分配的近似（如实写在代码注释与本节）：引擎的 AAF 可在 1..5 战力（合并/拆分造成），所以先每种类型 `floor(cf/3)`，余数按 攻击 > 搜索 > 掩护 分配；对 3 战力 AAF 是精确实现，对其他战力是约定近似。
- 证据：`tools/test-awaw-counterair.js`（三型各一、每枚 1 战力、翻面继承、合并战力与翻面、非法组合被拒）。全套 **55/55**。
- 已补：转换已接入反空袭（拆分参战 + 胜败后按剩余战力合并）。仍未做：对舰流程的逐枚 AAS 分配。

## 第二段补齐（翻面调动的延迟解翻面，18.72D）

- `air_note_redeploy(a)`：已翻面的航空单位调动后，把 `uninvert_after` 推到 `本方 slot + 2`（下一个对手玩家回合仍翻面），并记 `game.air_redeployed`、日志「18.72D：… 下一个对手玩家回合仍保持翻面」。
- 已接到现有空军调动路径 `air_move`（移动阶段的机场转移）上；未翻面的单位调动不受影响。
- 证据：`tools/test-awaw-counterair-rounds2.js`（翻面单位调动后本回合末不解、下回合到点解、未翻面单位不设延迟）。全套 **55/55**。
- **未做（如实，归口 18.x 空权重部署/重部署包，不属 P2-N19）**：AWAW 的 TR/SR 分段与「前线」概念引擎里没有（只有 `hex_sea_front`），所以 28.81A 的「SR 到不同前线则翻面」无法建模；本版只做 18.72D 的延迟语义，挂在现有空军调动上。

## 第三段补齐（空中掩护与 CAP 区分，23.415C/23.415D）

- 动作 `air_cover(n)`：防守方用**射程内未翻面的陆基航空**为港外舰队提供空中掩护，存 `C.air_cover = {n, ids, nations}`；出动即翻面（18.42）。
- 空袭结算：`defFightSq = min(8, CAP + air cover)`，两者合成**一次**空战（23.415C）；防守方参战数上限仍是 8、攻击方参战数 ≤ 防守方（23.415B）。
- **23.415D**：air cover 参战时 CAP 的 +1 不再适用（`capDrm` 只在 `coverSq === 0` 且惊喜 <1 时给出），日志「23.415D：air cover 参战，CAP 的 +1 不再适用」。
- 视图 `naval_combat.air.airCover`；前端「空中掩护 n」按钮，`play.js?v=83`。
- 证据：`test-awaw-air-combat.js`（动作下发、记录、翻面、视图、23.415C/D 日志）、`test-naval-dom.js`（按钮）。全套 **55/55**。
- 已修：掩护中队可逐枚指定（`air_cover_unit`/`air_cover_remove`），掩护损失也逐枚落到具体算子（`air_cover_losses_apply`，23.415C）。
- 未做（如实）：没有自动挑选最优掩护组合。

## 逐算子账本对账

- `land_port_attacker_losses` 之前把账本条目的 `nation` 写成 `null`（对账断链），现在逐条记 `nation/code/unit/turn/hex`。
- 新增 `air_losses_total(filter)`、`air_losses_summary()`（按国籍 + 原因汇总）、`air_losses_unattributed()`（无国籍条目索引）。
- 证据：`tools/test-awaw-air-combat.js`——空袭前后「算子战力减少量 == `land-port-ad` 账本合计」、无未记国籍条目、按国籍汇总与总量一致。全套 **55/55**。
- 未做（如实）：这只是**单次空袭内部**的对账；跨阶段（同一回合多次任务）的总账仍靠 `game.air_losses` 累加，没有与初始兵力表做全量勾稽。

## 第四段补齐（23.52 陆基港内组合攻击）

- `land_port_split(side, hex, counterair|mixed:N|naval)`：宣告本次陆基港内攻击的分配，存 `game.land_port_attack = {hex, mode, n, counterairDone, navalDone, counterairUsed, navalUsed, navalHits}`。
- `land_port_counterair(side, hex, n)`：反空袭部分走 18.51 的反空袭流程（`counterair_strike`），结算完在 `counterair_finish` 里累计 `counterairUsed`；宣告「全部反空袭」时自动把 `navalDone` 置真。
- `land_port_strike` 现在读宣告：**全部反空袭 → 拒绝对舰（23.411A）**、**对舰已结算 → 拒绝重复（23.411C）**、**mixed:N 保留中队扣减对舰可用数（23.411B）**。检查放在“有没有可用机”之前，否则机数用完时会报错原因不对。
- 动作 `land_port_split(hex:分配)` 与 `land_port_counterair(hex:n)` 在空军段逐格下发。
- 证据：`tools/test-awaw-air-combat.js`（naval 宣告后可结算且不可重复、counterair 宣告后拒绝对舰并写 23.411A、mixed:2 保留日志）。全套 **55/55**。

## 第四段补齐（23.51–23.53 陆基港内空袭）

- `land_port_targets(side)`：列出「港口格 + 敌方舰队在场 + 射程内有未翻面陆基航空」的目标，每格给出可派中队数。
- `land_port_strike(side, hex, n)`：按 23.53 **每枚 AAF/陆基 NAS 算一个中队**（不是战力数）；上限 8 个中队（23.73）。
  1. **CAP**：港内航母 NAS 起飞，单轮空战，攻击方参战数 ≤ CAP（23.415），击落永久记到载机；
  2. **防空**：港内等级（含港口 +2）掷两骰，损失按**航空战力**扣（`land_port_attacker_losses`，写 `air_losses` 账本）；
  3. **对舰**：Naval Attack Table 行 = 突防中队数，DRM = 空军国籍 DRM − 海军 DRM（23.441），命中按 23.44 落到具名舰/轻舰；
  4. **18.42**：参战陆基航空翻面；`game.land_port_last` 记账。
- 动作 `land_port_strike(hex:n)` 在空军段逐格逐数下发；前端新增 `#air_mission_buttons`（港内空袭 / 反空袭空机场按钮），`play.js?v=82`。
- 证据：`test-awaw-air-combat.js`（目标发现、23.51/23.42/23.53 流程、翻面、记账）、`test-naval-dom.js`（两个按钮）。全套 **55/55**。
- 23.52/23.411B 组合攻击：宣告 `mixed:N` 后先 `land_port_counterair` 再 `land_port_strike`，反空袭部分只吃「总中队数 − N」的份额（NAS 按 cf、AAF 按 3 中队），其余留给对舰；两段各自记账 `counterairDone`/`navalDone`。修了两个真 bug：`counterair_strike` 在一轮内结束时返回 null 被误判为失败、`land_port_strike` 在反空袭已结算后仍重复扣减 `reserved`。
- 说明：23.51 明文禁止陆基与舰载合打同一基地，所以本版不提供该路径是正确的，不是缺口。

## 第二段补齐（新造航空的延迟解翻面，18.72C/27.82A）

- `air_mark_built(a)`：新造航空立即 `inverted = 1`，并记 `uninvert_after = 当前 slot + 2`（即下个本方回合末才允许解翻面）。
- 生产落位处（`game.air.push(c)` 之前）已调用该助手，18.72C 的延迟从此有真实来源，不再是「只有测试造的字段」。
- 证据：`tools/test-awaw-counterair-rounds2.js`（新造即翻面、本回合末不解、下回合到点解）。全套 **55/55**。
- **未做（如实，归口 18.x 空权重部署包，不属 P2-N19）**：18.72D 的**空权重部署**——引擎目前的重部署（`redeployment`/`final_tr`）只处理陆军/海军单位，空军还没有 TR 流程，所以这一条只在新造与海军路径上有对应实现。

## 第四段补齐（港内对舰允许陆基 AAF，23.11F）

- `naval_air_available` 增加 `inPort` / `allowAaf` / `landUnits`：当目标格是港口且本轮已宣告 23.41 港内攻击（`C.port_attack` 存在）时，`naval_land_nas(..., {includeAAF:true})` 把陆基 AAF 纳入对舰空袭兵力。
- 空袭日志加「23.11F：港内对舰空袭，陆基 AAF 可参与（可用 N 枚陆基单位）」。
- 证据：`tools/test-awaw-air-combat.js`（allowAaf、AAF 计入 landUnits、日志、port_attack 记账）。全套 **55/55**。
- **已知近似（如实）**：23.131E 要求 AAF 先拆成三型 AAS、只有**攻击型 AAS** 能打舰；本版没有逐枚 AAS，所以港内攻击按 AAF 全战力计入。普通港内单次空袭（未宣告 23.41）仍只按 NAS 计——因为放开会让 4 个既有套件的兵力口径变化，已在文档写明。

## 第三段补齐（参战机数上限与驱散无效 23.415B/23.416A/23.416B）

- **23.415B 上限**：CAP 空战的掷骰行改用 `engaging = min(出击机数, CAP 中队数)`，超额攻击机不参与掷骰、只在损失里被扣；日志「23.415B：攻击方共 N 机，实际只派 M 机参战（不得多于防守 K）」。
- **23.416A 分账**：攻击方总损失 = 击落 + 驱散，先落参战机、超额部分再落未参战机；总数上与「全部出击机一起扣」等价（本版按总量记账，无法区分具体哪几枚）。
- **23.416B 驱散无效**：防守方被驱散的中队不再产生任何效果（只把**击落**永久记到载机），并加日志「23.416B：防守方被驱散 X 中队在本轮不产生效果」。
- 证据：`tools/test-awaw-air-combat.js`（10 机请求被压到防守规模、掷骰行显示参战机数）。全套 **55/55**。

## 第一段补齐（AAS 三型与合并翻面 23.152B/23.152D/23.153）

- **23.152B "不得保留 AAS"**：`counterair_select` 一旦选中 AAF，就把同射程内所有 AAF 一并投入（不能只拆一部分）。
- **23.152D 合并翻面**：`counterair_finish` 里把参战 AAF 的 id（`K.aas`）重新合并为 AAF 并**翻面**——即使它没被击落/驱散，日志写「23.152D：参战 AAF 的 AAS 重新合并为 AAF 并翻面」。
- **23.153 同等效力**：三型 AAS 空战效力相同，因此 AAF 战力按 factor 直接计入空战（日志里已说明「以 AAF 战力代表其 AAS 合计」）。
- 证据：`tools/test-awaw-counterair.js`（同射程 AAF 全投入、AAF 战后翻面）。全套 **55/55**。
- 未做：AAS 的**搜索/掩护/攻击分型限制表**（23.11 各活动只能由指定类型执行）——本版没有逐枚 AAS 算子，只以 AAF 代表其 AAS 合计。

## 第一段补齐（运输机优先级 18.521B/19.641）

- `counterair_defender_strength(units)`：防守战力**不含**空运单位（`atr`）；只有运输机时退化为按运输机计，避免 0 战力。
- `counterair_defender_order(units)`：损失/翻面顺序为「非运输（按 DRM 低→高）→ 运输机」，即 19.641 的「运输机最后受影响」。
- 反空袭轮与港内反空袭部分都改用这两个助手（战力、击落、驱散都按此顺序）。
- 证据：`tools/test-awaw-counterair.js`（运输机不计战力、排在最后、仅运输机时的退化）。全套 **55/55**。
- 未做：运输机被击落后的**装载单位处置**（19.641 后续）、运输机与 AAS 三型的交互。

## 第一段补齐（空机场反空袭与同阶段受袭记录，18.521D/18.523）

- 动作 `counterair_deny(hex)`：对**敌方控制、有航空容量、无敌方航空单位**的空机场反空袭（拒绝庇护），日志「18.521D 反空袭空机场 …」；非机场、友方机场、有敌机、同阶段重复 → 各自拒绝并说明。
- `game.counterair_denied = [{hex, side, phase}]`，`counterair_phase_key()` 按「状态:回合:方」分期；`counterair_denied_hexes(side)` 查询。
- **18.523 联动**：撤离候选基地现在排除「本阶段被反空袭过」的格。
- 视图/动作：空军段按合法目标逐个下发 `counterair_deny(hex)`。
- 证据：`tools/test-awaw-counterair-rounds2.js`（空机场可打、按阶段记录、重复拒绝、撤离候选排除）。全套 **55/55**。
- 未做（如实，归口 18.x 空权重部署包，不属 P2-N19）：18.521B 的**运输机不计战力、最后受影响（19.641）**尚未接入；空机场反空袭目前不消耗出击机数/不产生任务记录。

## 第二段补齐（撤离基地容量，18.523/18.11–18.13）

- `counterair_base_has_room(x, ptsByNation)`：按航空点数核算（`air_points_in_hex` + 幸存单位点数 ≤ `hex_air_capacity`），逐国籍检查。
- `counterair_disengage_bases/base` 现在都要求容量足够，容量不足的格不进撤离候选；调用方把「存活防守单位的航空点数」传进去。
- 证据：`tools/test-awaw-counterair-rounds2.js`（空基地有容量、点数超过容量即不可用）。全套 **55/55**。

## 第二段补齐（解翻面 18.71–18.73）

- `air_uninvert_own(when)`：本方回合**末**（重部署之后）与本方回合**初**各解一次；只解本方、`inverted` 的单位。
- **18.72A 补给**：所在格必须有完整补给（`trace_land_supply[hex] === 2`）才解；无补给不解。
- **18.72C/D 延迟**：带 `uninvert_after` 且未到期的单位不解。
- **18.73 例外**：SW 盒/US 盒（`box` 字段含 box/sw）的单位无条件解翻面。
- 记录 `game.air_uninverted_last = {side, when, count, ids}`，日志「18.71：第 N 回合末解翻面 X 个陆基航空单位」。
- 证据：`tools/test-awaw-counterair-rounds2.js`（只解本方/到期/有补给、SW 盒例外、敌方与延迟单位不解）。全套 **55/55**。
- **未做（如实，归口 18.x 空权重部署/重部署包，不属 P2-N19）**：空军建造与重部署目前**没有写** `uninvert_after`，所以 18.72C/D 的延迟只对已有该字段的单位生效；补给网缺失国家的例外同前。

## 第二段补齐（决策席位与刷新续打）

- `view.counterair` 增加 `decider`（AX/AW）、`deciderLabel`（轴心/盟军）、`canDecide`（当前席位能否操作，Solo 恒真）。
- 面板顶部状态行：「反空袭待决：格 473 第 2 轮（攻击方剩 3，防守方剩 4），等待 盟军 决定」（`play.js?v=81`）。
- **刷新续打**：`game.counterair` 是纯数据，JSON 往返后 `R.view()` 仍恢复轮次、决策方、决策动作，且阶段推进仍被锁——已用「序列化再读回」测试覆盖。
- 证据：`tools/test-awaw-counterair-rounds2.js`（决策方标签、canDecide、存档往返后动作与锁）、`test-naval-dom.js`（状态行）。全套 **55/55**。

## 第三段补齐（参战机种选择 23.415B）

- 动作 `cap_engage(carrier|land|mixed)`：攻击方在 CAP 空战前选择参战机种，存 `C.cap_engage`；空战 DRM 取所选机种国籍（`carrierNations` / 陆基 NAS+AAF 国籍 / 全部）。
- 日志写「23.415B：攻击方选择以 舰载机/陆基航空/混编 参与 CAP 空战」，空袭时再写「按攻击方选择，空战以 … 参战」。
- 视图 `naval_combat.air.capEngage`；前端「参战：舰载机/陆基航空/混编」按钮（`play.js?v=80`）。
- 证据：`test-awaw-air-combat.js`（下发、记录、视图、日志、非法值不变）、`test-naval-dom.js`（按钮）。全套 **55/55**。

## 第一段部分已实现（补给校验 18.52/30.523 + AAF→AAS 23.131A/23.152B）

- **补给校验**：`naval_land_nas()` 现在要求参战单位所在格有完整补给（`trace_land_supply(...)[hex] === 2`），逐国缓存结果；无补给的单位不进入可选名单，按 ID 强选也会被拒（「所选参战单位不在射程内、已翻面或不属于本方」）。
- **已知近似**：某国在本剧本完全没有补给网（未参战/无该补给网络）时不据此排除——否则测试与未参战剧本会静默丢单位；这条写在文档里，不是规则原文。
- 证据：`tools/test-awaw-counterair.js`（德国 473/474 在名单内、意大利 472 无补给被排除、强选无补给单位被拒）。全套 **55/55**。

## AAF→AAS 参战（23.131A/23.152B，上一轮）

- `naval_land_nas(side, hex, {includeAAF})`：反空袭时把 AAF 也纳入可选来源（对舰空袭仍只用 NAS，23.73 的陆基上限不受影响）。
- 发起时日志写明「23.131A：A1 为 AAF，先拆为 3 AAS（搜索/掩护/攻击各一）再参与反空袭；本版以 AAF 战力代表其 AAS 合计」，状态里记 `counterair.aas`。
- **23.152B**：目标格必须含至少 1 个 NAS，否则拒绝并写「该格没有 NAS，AAF 不能对其反空袭」。
- 证据：`tools/test-awaw-counterair.js`（AAF 可选、拆分日志、参与空战；无 NAS 目标被拒）。全套 **55/55**。
- 未做：**AAS 三型区分**（搜索/掩护/攻击各自的用途限制）、AAS→AAF 合并与 23.144 翻面继承、运输机优先级。

## 第四段部分已实现（港内攻击三分配宣告，23.411）

- 动作 `port_split(counterair|mixed|naval)`：只在海战空袭阶段可用，记录 `game.naval_combat.port_split`，日志写明「全部反空袭 / 部分反空袭部分对舰 / 全部对舰」。
- 宣告 `counterair` 后，`naval_air_strike()` 拒绝并写「23.411A：本次港内攻击已宣告全部反空袭，不再对舰空袭」。
- 视图 `naval_combat.air.portSplit` 暴露当前分配，刷新可恢复。
- 证据：`tools/test-awaw-air-combat.js`（三种分配下发、记录、视图、全反空袭拒绝对舰、非法值不变）。全套 **55/55**。
- **部分反空袭的实际拆分**：`port_split(mixed:N)` 记录保留机数（`port_split_n`），`naval_air_strike()` 用它扣减对舰可用机数，日志写「23.411B：保留 N 个中队用于反空袭，其余对舰」；保留数用尽则「本次不对舰」。视图暴露 `portSplitN`。
- 证据：`test-awaw-air-combat.js`（mixed:2 记录、视图、日志保留 2、突防机数 ≤2）。全套 **55/55**。
- **同一次攻击的反空袭部分**：`C.port_attack = {hex, mode, n, counterairDone, navalDone, counterairUsed}`；动作 `port_counterair` 用保留的陆基航空（含 AAF→AAS）打**单轮**，损失逐单位记到攻击方与防守方，再标记 `counterairDone`；`counterair` 分配下同时标记 `navalDone` 并写「23.411A：跳过防空（23.42）与对舰结算」。
- 前端：海战空袭面板出「港内：全反空袭 / 港内：部分反空袭 N / 港内：全对舰」与「结算反空袭部分」按钮（`play.js?v=79`）。
- 证据：`test-awaw-air-combat.js`（记账对象建立、视图暴露、结算日志、不可重复、全反空袭跳过防空）、`test-naval-dom.js`（按钮）。全套 **55/55**。
- 未做：**防空（23.42）与对舰阶段的同一攻击上下文绑定**（目前对舰走 `naval_air_strike`，其防空仍在内部结算）、23.51–23.53 陆基港内空袭、对舰部分的用途记账。

## 第二段部分已实现（撤离原子迁格，18.523）

- `counterair_relocate(K, base)`：把战斗格全部**存活**防守单位一起迁到基地格并翻面，阵亡单位不动；迁完再迁返回空数组（不会误拖其他格）。
- `counterair_finish("defender-disengage")`：先找合法基地（18.523 检查），找到就迁移并翻面，找不到则原地翻面并在日志写明。
- 证据：`tools/test-awaw-counterair-rounds2.js`（只迁存活、迁后 hex/inverted、阵亡不动、重复迁移返回空）。全套 **55/55**。
- **撤离目标由玩家选择**：`counterair_withdraw(hex)` 接受基地格号，校验它在本方合法列表（受控/有机场/航程内/未被反空袭）内，非法拒绝并说明；不传则取列表第一个。视图按合法基地逐个下发选项。
- 未做：机场**容量逐点核算**、本阶段受袭记录排除、两席位各看各的按钮。

## 第三段部分已实现（CAP 参战上限选择，23.415A/B）

- 海战空袭阶段新增动作 `cap_withhold(n)`：防守方在攻击方选机前宣告保留的 CAP 数，`0..min(8, 舰载 NAS)`；`game.naval_combat.cap_limit` 保存，`naval_air_strike()` 用它封顶 CAP 参战数（不超过 8）。
- 视图下发 `cap_withhold` 全部合法取值（0..上限）；前端海战空袭面板出「CAP 参战 n」按钮（`play.js?v=78`）。
- 视图 `view.naval_combat.air.capLimit` 暴露保留值（未设置为 null），刷新后能恢复面板。
- 证据：`tools/test-awaw-air-combat.js`（下发 2、设置上限 2、空战只用 2 个中队、视图 capLimit 3/null）、`test-naval-dom.js`（按钮渲染）。全套 **55/55**。
- **19.31C 适用范围**：CAP 参战为 0（含防守方保留全部 CAP）时不加「防守 +1/攻击 −1」，日志明确写「本格没有 CAP 参战…不加修正」，与「CAP 参战时加修正」区分开。
- 未做：攻击方超额时的**参战机种选择**（23.415D）、CAP 与**空中掩护**（区别于 CAP）对骰修正的区分——本版没有空中掩护来源，只有 CAP。

## 第一段已实现（上一轮）

- **待决期间锁住阶段推进**：`game.counterair` 存在时 `finish_air`（以及 `finish_naval`）拒绝并写日志「反空袭还在待决，先完成继续/脱离再推进阶段」，阶段与状态都保留（18.522）。
- **决策视图**：`view.counterair = {hex, round, stage, attLeft, defLeft, took}`，刷新后可直接恢复当前决策方（`took: "defender"/"attacker"`）与双方剩余战力。
- 证据：`tools/test-awaw-counterair-rounds2.js` 新增 4 条断言（finish_air 被拒、段位不变、视图决策方、剩余战力）。全套 **55/55**。
- 未做：第 1 步（补给校验、AAF/AAS 换算、运输机优先级、空基地规则）、第 2 步的**撤离迁格与容量/受袭记录**、刷新续打的完整恢复、第 3 步的参战/保留选择与溢出战果分配、第 4 步港内联合空袭三种分配。

## 交付目标

完成 [P2-N18 独立验收](P2-N18-counterair-and-cap-acceptance.md#独立验收) 中的返修，让普通反空袭在 Solo 与双方席位都能完整结算。把港内空袭的航空防守接入同一次港内攻击的流程，并复验海上 CAP 的参战限制。

## 实现与逐步验收

| 步骤 | 实现 | 规则定位 | 可立即在前端验收与对应脚本 |
| --- | --- | --- | --- |
| 1. 确定参战来源与战果归属 | 让玩家选目标基地、起飞单位与投入战力，服务端按基地、航程、阵营、完整补给和已接入的行动资格核对。保存参战 ID、起飞格及投入战力，初始参战和增援共用校验。只对受影响战力扣损一次，账本记录实际算子与数量。按机种与国籍分配击落和驱散，在涉及 NAS 时正确处理 AAF/AAS 换算及运输机优先级。空基地和此前被反空袭目标按条文处理。 | [§18.45、§18.51–18.52 航程与基地资格](../../tools/rulestext/18.txt#L145)、[§18.521A–D 参战规则](../../tools/rulestext/18.txt#L230)、[§19.51、§19.61–19.65 战力及损失分配](../../tools/rulestext/19.txt#L625)、[§30.523 空军补给](../../tools/rulestext/30.txt#L430) | 空军面板显示可选来源、投入量、不可用原因和逐算子战损。扩展 `tools/test-awaw-counterair.js`，覆盖 J30 种子 1、投入 1 且来源算子有 3 战力、远端与同格未参战算子、部分/无补给、混编和账本逐项对账。DOM 测试验证点击后实际发送来源 ID 和战力。 |
| 2. 完成双方决策、撤离与翻面 | 保留行动方与决策席位，防守方先决定，再交回攻击方；Solo 显示当前代操作方。反空袭待决期间锁住阶段推进，刷新后恢复正确的决策面板。防守方按单位航程、剩余容量和本阶段受袭记录选择受控基地或合规地图盒，原子地移动全部幸存单位。攻击方按规则返航；以最后一轮结果结算防守方驱散，表示部分战力翻面，并按供给、阵营回合与重部署状态判定解翻面。 | [§18.11–18.13 驻留容量](../../tools/rulestext/18.txt#L38)、[§18.46 返航](../../tools/rulestext/18.txt#L147)、[§18.522–18.526 决策与撤离](../../tools/rulestext/18.txt#L247)、[§18.71–18.73 解翻面](../../tools/rulestext/18.txt#L507) | 两个席位分别看到各自的按钮，撤离后算子进入所选基地，地图展示实际翻面战力。扩展 `tools/test-awaw-counterair-rounds2.js` 与 `tools/test-naval-dom.js`，覆盖错误席位、待决时推进、合法撤离迁格、容量不足和同阶段受袭限制、刷新续打、部分翻面与到期解翻。 |
| 3. 修正单轮海上 CAP 的参战与战果 | 结算前保存防守方参战及保留选择（防守上限 8），攻击方等量或不足时全投，攻击方超过时可选参战机种。先向参战攻击机分配战果，再处理剩余攻击机。支持区分 CAP 与空中掩护对骰修正的影响；尚无可用掩护来源的场景只提供实际存在的 CAP。 | [§19.12A 单轮](../../tools/rulestext/19.txt#L20)、[§19.31C 骰值](../../tools/rulestext/19.txt#L613)、[§23.415A–E、§23.416 参战与战果](../../tools/rulestext/23.txt#L251)、[§23.7413 惊喜](../../tools/rulestext/23.txt#L1577) | 海战面板分别显示出击、CAP 参战与突防战力，日志展示实际骰修正。扩展 `tools/test-awaw-air-combat.js`、`tools/test-awaw-surprise-strike.js` 与 DOM 测试，覆盖 J28 种子 5 的 4 对 1、保留全部 CAP、溢出战果、惊喜取消修正和单轮后进入防空。 |
| 4. 港内联合空袭 | 在已有港内对舰入口中保存同次攻击的用途分配、阶段和目标。支持全反空袭、部分反空袭、全部对舰三种分配。部分或全部对舰时，使用防守方对攻击机掷出的击落与驱散，按条文扣到同次攻击的对舰机群；按用途保存实际损失，直到该次攻击收尾。明确区分普通陆基反空袭、海上对舰与港内攻击的上下文。 | [§19.12B 港内相关空战轮数](../../tools/rulestext/19.txt#L20)、[§23.411–23.414 港内三种分配与航空防守](../../tools/rulestext/23.txt#L219)、[§23.42 防空骰](../../tools/rulestext/23.txt#L313)、[§23.51–23.53 陆基港内空袭](../../tools/rulestext/23.txt#L1459) | 港内空袭面板可选三种分配并看到「航空防守 → 防空 → 对舰」。扩展 `tools/test-awaw-412b.js`，从公开动作开始测试双方骰结果不等、溢出 0/部分/全部、纯反空袭跳过防空与对舰、海上相同格号或另一轮不会消费这次结果，以及重载不重复扣损。 |

## 收尾验收

- 先运行定向脚本与 DOM 测试，再运行 `node tools/test-all.js`。从正常动作入口复跑 P2-N18 记录的反例，核对战力、地图位置、席位、日志与账本。
- 在本地站点分别用 Solo 和双方席位跑完反空袭、海上 CAP 与港内联合空袭。刷新测试对局，核查待决阶段、参战来源与骰结果能正确恢复。
- 航母 NAS 独立算子、海战中的舰载反空袭和战略轰炸分别由 [§17.312](../../tools/rulestext/17.txt#L90)、[§22.43](../../tools/rulestext/22.txt#L640) 和 [§26](../../tools/rulestext/26.txt) 承接。
