# QA-02 欧洲舰队初设草案

状态：初设草案与校验脚本已交付。

交付一份以 1939 年舰队驻地为参考的原创编组数据。每支 TF 保存默认港口、可调整港口和抽象舰种战力。提供独立导入校验，检查同国编组、总战力、航母护航和港口容量。玩家可先编辑港口或舰队分配，再生成初始化数据。

| 国家 | TF | 默认港口 | 可选位置 | 战力 |
| --- | --- | --- | --- | ---: |
| 德国 | 北海水面舰队 | 威廉港 K28 | 基尔 | 14 |
| 意大利 | 中地中海舰队 | 塔兰托 AA24 | 那不勒斯 | 18 |
| 英国 | 本土舰队 | 斯卡帕湾 B29 | 罗塞斯 | 24 |
| 英国 | 西部航道分舰队 | 普利茅斯 K21 | 罗塞斯、直布罗陀 | 10 |
| 英国 | 地中海舰队 | 亚历山大港 LL29 | 直布罗陀 | 16 |
| 法国 | 大西洋快速舰队 | 布雷斯特 N18 | 洛里昂 | 14 |
| 法国 | 地中海舰队 | 马赛 V19 | 马赛 | 14 |
| 苏联 | 波罗的海舰队 | 列宁格勒 D44 | 列宁格勒 | 10 |
| 苏联 | 黑海舰队 | 塞瓦斯托波尔 V38 | 敖德萨 | 10 |

斯卡帕湾和布雷斯特参考海军档案。塔兰托、亚历山大港及其余驻地作为历史背景下的场景选择。马赛是现有地图里为法国地中海舰队选用的港口。舰种战力为原创抽象配置，需要逐舰名册、艇况及完整剧本约束时另行核验。[帝国战争博物馆](https://memorials.iwm.org.uk/memorial/111033) · [美国海军历史档案](https://www.history.navy.mil/research/library/online-reading-room/title-list-alphabetically/a/account-operations-american-navy-france-during-war-germany.html) · [意大利海军专题](https://www.history.navy.mil/content/history/museums/nmusn/explore/photography/wwii/wwii-europe/italian-campaign/italian-ships.html)

运行 `node tools/prepare-naval-opening.js` 输出带地图格编号的初始化数据。运行 `node tools/prepare-naval-opening.js naval-opening-draft.json overrides.json` 可以应用玩家改港，例如在覆盖文件里写 `{"GB-MED":"Gibraltar","SU-BLACK":"Odessa"}`。程序保留各 TF 的舰种和战力，检查所有改港后同港累计容量；舰种组合草案可另行编辑并重新校验。游戏内载入和驻港调整见 [QA-03](QA-03-fleet-opening-option.md)。

验收入口为 `node tools/test-naval-opening-draft.js`。验证默认部署、合法改港、跨海区拒绝、战力上下限、航母护航、重复 TF 及港口总容量。

统一回归 `node tools/test-all.js` 通过 37/37 个脚本。
