# 当前实现与架构说明

2026-12-22 · [P1-Y02 年度收入归属与科研外交分配](work-packages/P1-Y02-year-inputs-and-allocation.md) 由 `awaw-regions.js` 维护地区控制与收款时点，`awaw-year-events.js` 按回合更新张力和储油，`awaw-year-start.js` 管理分配与按席过滤的历年账单。下一包为 [P1-D01 欧洲宣战、参战资格与小国响应](work-packages/P1-D01-declarations-and-minors.md)。

以下为历史记录，各包当前状态见 [登记册](work-packages/README.md)。

用户反馈修复：[P1-A01 双城容量与基地放置](work-packages/P1-A01-air-capacity-bases.md)。M27 按两城计算；Foundation 回合内可放置库存空军基地。全套36/36通过，新增专项与前端回调联动测试；实机验证未完成。基地回收/疏散及太平洋特例仍待实现。


工作包循环已启用，见 [登记册](work-packages/README.md)。P1-M01 意英1939秋动员经济已实现；P1-T02 运输船跨盒重部署代码完成、待浏览器验收。当前全套 35/35 测试通过；新增 test-awaw-transport-client.js 验证真实前端回调、防重复提交、状态刷新及交接清理（模拟 DOM，非真实浏览器）。浏览器原生阶段确认及控制连接超时阻塞 T02 实机验收，接续时先处理此项。兵力池动员仍未实现。最新范围与证据以工作包为准。


最新增量（2026-11-24）：[欧洲开局运输船](awaw-transport-status.md) 已完成共同池、SW 盒配置、六种初设分配、撤回/存档与权限校验；新增 test-awaw-transports.js，当前全套 **32/32** 通过。真实浏览器 #3 已验证分配、撤回、刷新、初设交接及正常回合入口。完整战舰、运输任务和动员未完成，P1 继续进行。下文旧测试数量保留为历史记录。


核验日期：2026-11-24。最新 AWAW 基础版见 [实现记录](awaw-foundation-status.md)。下文的“旧版 AWAW / Europe”特指兼容模式；新建默认是 AWAW Europe (Foundation)。定位代码优先按符号搜索。

## 1. 文件职责

| 文件 | 职责与注意事项 |
| --- | --- |
| `rules.js` | CommonJS 服务端规则引擎；setup/view/action、状态机、合法性、战斗、补给、建造、重部署 |
| `rulesets.js` | A3R 费用、SR 容量、先手、空海路径算法；不是完整规则插件层 |
| `sr-ledger.js` | 海空 SR 分组报价与记账；以类型、国籍、起点、终点隔离，并记录成员避免重复利用旧批次 |
| `tables.js` | 战斗及相关规则表；修改前核对本地规则出处 |
| `data.js` | 生成的公共数据，服务端 require、客户端脚本加载 |
| `units.js` | 生成的客户端单位数据与素材字段 |
| `unit.csv`、`hex.csv` | 单位与六角格源数据；注意部分文件使用 GBK |
| `tools/gen-data.js` | 生成 data.js/units.js，含 RS08 配置与素材扫描逻辑 |
| `hexside.js` | 河流、海峡和不可通行格边数据；键按小格号与大格号编码 |
| `map.js` | 欧洲地图网格、场景到地图映射、地图盒几何 |
| `play.js` | 场上算子、池、目标高亮、按钮、阶段栏、账户与先手显示 |
| `play.html`、`play.css` | 页面结构及样式；加载外部 RTT common/client.js/css |
| `create.html` | RTT 创建表单片段，当前隐藏 sequence=3、可选 Solo |
| `tools/test-*.js` | 31 个独立 Node 测试脚本；统一入口 node tools/test-all.js |

## 2. 对局入口及兼容开关

`exports.scenarios` 默认 `AWAW Europe (Foundation)`，其次是 `AWAW Economy & Control Test`；再保留 A3R 两入口和旧版 `Europe`。基础版启用国家账户与控制权，新功能不自动迁移旧对局。

`exports.roles` 在 options.solo === true 时返回 Solo，否则为 AX、AW、AS。不要把字符串 `"true"` 的行为想当然地等同布尔值；RTT 表单解析与直接 setup 测试必须分别验证。

| 存档字段 | 当前意义 |
| --- | --- |
| `ruleset` | a3r 或 awaw；旧局缺字段按 awaw 显示 |
| `sequence` | setup options.sequence 为 1/2/3 时启用分阶段流程；旧无选项局保留旧循环 |
| `naval_nr` | sequence 2/3 开启海军重部署 |
| `strategic` | sequence 3 开启 SR 和当前巡逻入口 |
| `allied_phases` | 新 A3R 启用 AW/AS 每阶段轮流；AWAW 尚未启用 |
| `initiative`、`war_entry` | A3R 季初先手快照及参战回合；宣战 UI 未接入 |
| `national_brp` | 新 A3R 六国各 100 的测试预算；缺字段回退阵营预算 |
| `a3r_sr_sequence` | 建造直接进入海军 SR，再陆空 SR，不走 AWAW TR |
| `a3r_naval_sr` | 舰队额度、完整补给目的港、36 战力目的港容量 |
| `a3r_air_sr`、`a3r_air_links` | AAF SR、部分战力和八格跨海基地链 |
| `sr_ledger` | 新局统一海空旅程账本；旧局无字段使用旧分组行为 |
| `a3r_naval_routes` | 新局无距离上限、最多一次战区边界；旧局保留 20 格中继路线 |

新建存档带 schema_version=1；awaw_version=1 单独控制新 AWAW 行为。未知 AWAW 版本明确拒绝。旧模式兼容仍依赖字段存在与布尔开关。不要通过给旧存档补所有新默认值的方式“迁移”，这会改变已开始对局的规则。

## 3. 状态与数据不变量

- `rules.js` 使用模块级 `game`、`view`，公共入口将传入状态设为当前上下文。测试不可假设同一模块的内部函数可并发操作不同对局。
- `active` 是操作席位；Solo 时通过 `phasing` 得到真实行动方。统一使用 `acting_side()`、`set_active_player()`，不要处处自行解析。
- AX/AW/AS 是玩家侧，战斗联盟为 AX/AL；AW 与 AS 共同属于 AL。战争关系仍不完整。
- 地面单位是 `game.units[]` 位打包整数：格号左移 8 位，DEAD=16，STARVED=32；另有步数及 disrupted 位。使用现有访问函数，避免混淆格号 0、池内、死亡。
- `unit_attack` 是当前实现使用的算子面战力，不应未经核对再乘步数。查看 `unit_combat_strength` 的注释。
- 空军、海军、基地使用对象数组；ID 分别为 A/N/B 前缀，序号字段生成稳定 ID。不要依赖数组下标作为永久标识。
- `mp`、`moved`、`attacked`、`overran` 等字段的作用期不同；新增阶段不能通过调用整个 `goto_turn_start()` 来换席，否则会错误刷新行动资格。
- `set_unit_hex()` 与 `invalidate_unit_index()` 维护地面格子索引；直接修改数组后必须考虑索引失效。
- `push_undo()`、`pop_undo()` 管理快照；跨席、跨回合清除撤回。新增记账字段必须参与快照且保持可 JSON 序列化。
- `view()` 应只生成可见信息与 actions，不得在读取界面时消耗资源或改变规则状态。
- `action()` 校验 active，移动状态按 segment_actions 门控；其余动作仍需状态处理器自己校验参数与资格。不能仅信任上次 view.actions。

## 4. 当前阶段结构

旧版 AWAW（Europe）sequence=3：初设 PL/AW 代布 → AX → AW → AS；随后每个玩家侧执行：

`move(air) → move(naval) → move(ground) → combat → move(construction) → redeployment(TR) → naval_redeployment(NR) → strategic_redeployment(SR) → final_tr(有 SR 单位时) → 下一侧`

AX→AW→AS，AS 结束跨季。当前最终季为 Winter 1946，属于固定终止机制，不是正式胜负判定。

A3R 新局：建造后跳过 TR；AW/AS 每个阶段先 AW 后 AS。`allied_stage_handoff()` 保留共同移动/战斗记录，通过 `allied_context` 分席保存 post_combat_supply、relay_ports、redeployed、nr_done、sr_units。双方战斗结束后重新计算补给快照。最终 SR 两席结束后交到下一联盟/季。

修改核心入口：`goto_turn_start`、`goto_move_phase`、`goto_combat_phase`、`next_player_turn`、`end_player_turn`、`allied_stage_handoff`、各 states 的 finish_*。

## 5. 功能现状与真实边界

| 模块 | 已有行为 | 关键缺口 |
| --- | --- | --- |
| 初设 | 部分 RS08 At St，四段调整、超堆检查 | 按源数据顺序选筹、首都邻域铺设；正式番号、地域、海军、增援不完整 |
| 陆军移动 | MP、地形、装甲 ZOC、Overrun、停驻堆叠 | 补给/石油/天气联动及国家特例 |
| 陆战 | CRT、部分正负防御修正、损失和推进 | 损耗战、突破扩张、多轮及国家/任务限制 |
| 空军 | 转场、拆合、容量、部分建造 | 任务、空战、反机场、支援、空运空降 |
| 海军 | 换港、简化巡逻和返港、部分建造 | 搜索、拦截、海战、运输、登陆、护送、损伤 |
| 补给 | `trace_land_supply` 完整/有限/无补给可视化，重部署使用快照 | 动态控制、海上补给、完整断补限制和消灭 |
| AWAW 经济 | 基础版独立国家余额、交易与建造限额；旧版仍为共享预算 | 动员、小国特例、完整兵力池与限额修正未完成 |
| AWAW 地面重建 | 基础版按 27.11 每战力收费；旧版保留旧算式 | 小国免费重建、全部生产与石油限制 |
| 船厂 | DD/CA 铺设与延迟下水 | 非完整多回合付款/产能/修理模型 |
| TR/NR/SR | 陆军路径、港口路径、目标城收发计数、追加 TR | 全规则资格、空军与盒子、海运及例外 |
| 石油/天气/科研/外交 | 多数字段或标签占位 | 无完整闭环 |
| 战役结束 | 到固定回合停止 | 正式投降、抵抗、胜负和国家连锁 |

空海费用已有修正，不要沿用旧文档“全部每战力 1”的说法；也不要把某些已修正费用等同完整生产系统。

## 6. A3R 保留成果和限制

A3R 有独立测试预算、先手、共同阶段、国家 SR 基础容量、陆海空额度及海空分组。新海军路径使用 `hex_sea_front`，Suda Bay 的旧值 33 在查询时归一为 3。当前仅 DD/CA 作为舰队测试载体，空军 SR 仅 AAF。

`airSrReachable` 支持连续友方陆地区域及最多八格的跨海基地链；`navalSrReachable` 跟踪边界穿越次数。`sr-ledger` 按类型/国家/起讫地隔离，quote 不改变状态，record 记录已使用成员，支持空军到中继基地后继续 SR。

仍未实现特殊海峡控制、海军护送/拦截、国家基地使用特例、美国特定航线、正式国家经济/初始兵力。路径中的控制权仍是近似。这些限制同样说明不能直接将 A3R 算法复制为正式 AWAW 规则。

## 7. 前端与待复核风险

- `is_selectable`、`on_mouse_unit`、`update_move_targets`、`on_update` 是动作接入关键点；堆叠通常先展开再选择，第一次点击不一定发送规则动作。
- 目标格可能被基地或其他单位覆盖，必须验证目标穿透行为，不能只检查高亮存在。
- 页面引用外部 RTT client。近期修复双重缩放：`mapwrap` 改为 `boardwrap`，移除 on_init 延迟强制 fit，统一由公共客户端处理缩放。修改公共布局前做真实浏览器验证。
- `A3R SR Test` 直接进入 AW 海军 SR，英军舰队 6+3、陆航 3+2、步兵；强制完整补给。它只能验证 SR，不证明补给或正式初设正确。
- 部分旧界面提示仍需继续审计，创建默认项已改 AWAW 基础版；about 已更新。
- 一些测试直接构造中间状态，能覆盖局部规则但不能证明真实开局到达该状态。必须保留完整流程测试。
- 手工测试发现的缩放问题已修复，但缺少自动真实浏览器缩放回归；不要因 DOM stub 全绿忽视它。


本轮继续完成的驻军、地图盒与波兰重建详见 [最新实现记录](awaw-deployment-status.md)。新建基础局启用 awaw_deployment/awaw_construction；已有对局不自动迁移。新增测试 2 个，全套 31/31 通过。已清理获用户授权的旧测试局，实测新 #2 波兰重建、取消、撤回和 AW→AS 交接；删除及重建确认弹窗已关闭，新增 test-local-dialogs.js。
