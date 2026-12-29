/* ============================================================================
 * AWAW 官方规则表（第 1 步：15 章战斗）
 * ----------------------------------------------------------------------------
 * 本文件只放「从官方规则抄下来的数据」，不含逻辑，便于逐条核对。
 *
 * 数据来源（本地官方规则，见 info/rules_audit.md）：
 *   15.6 / 15.61  Combat Results Table
 *                 tools/rulestext/tables_combatresultstable.txt（官方表页）
 *   15.31–15.35   Defense Multipliers
 *                 tools/rulestext/15.txt
 *   15.52         列限制
 * ==========================================================================*/

/* ---------------------------------------------------------------------------
 * 15.6 战斗结果表（官方 8 列 × 6 行）
 *   列：1:4 1:3 1:2 1:1 2:1 3:1 4:1 5:1
 *   行：d6 = 1..6
 * 结果字母（15.61）：
 *   'A'    攻方损失 = 守方修正后战力（含 DM）
 *   'a'    攻方损失 = 守方修正后战力的**一半**（向上取整，15.62）
 *   'Ex'   战力较小一方全灭；较大方至少损失等量
 *   'Ex-1' 守方全灭；攻方损失按「守方 DM 降 1 级」计算
 *   'Ex-2' 同上，守方 DM 降 2 级
 *   'Ex-3' 同上，守方 DM 降 3 级（仅登陆 / CTL≥3 攻要塞）
 *   'd'    守方损失 = 守方**未修正**战力的一半（忽略 DM，向上取整）
 *   'D'    守方全部单位被消灭
 * 官方表逐字转写如下（已与 rules 表页核对）。
 * -------------------------------------------------------------------------*/
const CRT_COLUMNS = ["1:4", "1:3", "1:2", "1:1", "2:1", "3:1", "4:1", "5:1"]
const CRT_RATIO_VALUE = [1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 5]

/* 行序 = d6 点数 1..6 */
const CRT_RESULTS = [
	/* d6=1 */ ["A", "A", "A", "A", "a", "Ex", "Ex-1", "Ex-2"],
	/* d6=2 */ ["A", "A", "A", "a", "Ex", "Ex-1", "Ex-2", "d"],
	/* d6=3 */ ["A", "A", "a", "Ex", "Ex-1", "Ex-2", "d", "D"],
	/* d6=4 */ ["A", "A", "Ex", "Ex-1", "Ex-2", "d", "D", "D"],
	/* d6=5 */ ["A", "Ex", "Ex", "Ex-2", "d", "D", "D", "D"],
	/* d6=6 */ ["Ex", "Ex", "Ex", "d", "D", "D", "D", "D"],
]

/* 15.52：>5:1 用 5:1 列；<1:4 攻方自动全灭（不掷骰） */
const CRT_MAX_INDEX = CRT_COLUMNS.length - 1

/**
 * 15.51/15.52 选择列。
 * 15.51 规定「小数舍去」——即用真实比值判定，但**不得选择低于实际比值的列**。
 * 因此这里取满足 ratio >= 列值的**最高**列；低于 1:4 返回 -1（自动全灭）。
 */
function crt_column_for(ratio) {
	let best = -1
	for (let i = 0; i < CRT_RATIO_VALUE.length; i++) {
		if (ratio >= CRT_RATIO_VALUE[i] - 1e-9)
			best = i
	}
	if (best > CRT_MAX_INDEX)
		best = CRT_MAX_INDEX
	return best
}

/** 取出 d6 点数（1..6）与列号对应的结果字母。 */
function crt_result(col, die) {
	if (col < 0 || col > CRT_MAX_INDEX)
		return null
	const row = CRT_RESULTS[die - 1]
	return row ? row[col] : null
}

/* ---------------------------------------------------------------------------
 * 15.32 正向 DM / 15.33 负向 DM
 * 15.35：正负累加，但**战前 DM 永不低于 1**；同格不同单位可有不同 DM。
 * -------------------------------------------------------------------------*/

/* 15.32A：所有守方基础 +2 */
const DM_BASIC = 2

/* 15.32D：地形正向 DM（按 hex_landform 代码） */
const DM_LANDFORM = {
	1: 0,   /* 平原 */
	2: 1,   /* 森林 jungle/forest → +1 */
	3: 1,   /* 山地 mountain → +1 */
	4: 1,   /* 沼泽 swamp → +1 */
}
/* 注：官方 15.32D 中「丛林/山地」(jungle/mountain) 为 +2；
 * 本模组 hex.csv 的 landform 编码只有 1=平原 2=森林 3=山地 4=沼泽，
 * 没有单独的「丛林/山地」类别，故 +2 暂不可达（记为待补数据，见 info/rules_audit.md）。 */
const DM_JUNGLE_MOUNTAIN = 2

/* 15.32B/C/E/F/G/H：条件正向 DM */
const DM_INVASION = 1          /* 15.32B 抗登陆 */
const DM_RIVER = 1             /* 15.32C 隔河/跨越箭头 */
const DM_FORTRESS = 2          /* 15.32E 要塞 */
const DM_FORTIFICATION = 1     /* 15.32F 筑垒 */
const DM_BEACH_DEFENSE = 1     /* 15.32G 滩头防御 */
const DM_AIRDROP_INF = 1       /* 15.32H 抗空降：步兵/补充兵/游击队 */
const DM_AIRDROP_ARMOR = 2     /* 15.32H 抗空降：装甲/特化 */

/* 15.33 负向 DM */
const DM_EXPLOITING_ARMOR = -1 /* 15.33A 被 CTL>=2 的 exploiting armor 攻击（步兵/补充兵/游击队） */
const DM_ITALIAN_OUTSIDE_MED = -1 /* 15.33B 意军在地中海战线外 */
const DM_MINOR_OUTSIDE_HOME = -1  /* 15.33B 小国单位在本国之外 */
const DM_CTL_ZERO = -1         /* 15.33C CTL<=0 的步兵/补充兵；游击队恒 -1 */
const DM_ISOLATION = -1        /* 15.33D 孤立 */
const DM_MED_OVERRUN = -1      /* 15.33G 地中海区被装甲 overrun / 被 CTL>=2 装甲攻击 */

/* 15.35：战前 DM 下限 */
const DM_FLOOR = 1

/* 可由负向 DM 豁免的「据点」类型（15.33A/C：首都/目标格/IC/桥头堡/铁轨头） */
const DM_EXEMPT_KINDS = ["capital", "objective", "ic", "bridgehead", "railhead"]

/* ---------------------------------------------------------------------------
 * 15.4 攻击机制
 * -------------------------------------------------------------------------*/
const MAX_ATTACKERS_PER_HEX = 2   /* 15.47：每格最多 2 枚地面单位参战 */

/* 15.52：不得低于 1:1 的限制（法/中；攻要塞；空降；登陆） */
const MIN_ODDS_DEFAULT = 1 / 4
const MIN_ODDS_RESTRICTED = 1     /* 1:1 */

/* ---------------------------------------------------------------------------
 * 13.4 地面移动
 * -------------------------------------------------------------------------*/
const MP_CLEAR = 1              /* 13.4B 进入平原格 1 MP */
const MP_ROUGH_EXTRA = 1        /* 13.4C 森林/丛林/山地/丛林山地/沼泽 +1 */
const MP_ZOC_EUROPE = 2         /* 13.4D 欧洲：离开敌装甲 ZOC 或 ZOC 间移动 +2 */
const MP_ZOC_PACIFIC = 1        /* 13.4D 太平洋：同上 +1 */
const MP_OVERRUN_EXTRA = 1      /* 13.4E 执行 overrun +1 */
const MP_PARTIAL_SUPPLY_MECH_EU = 3  /* 13.4F 半补给装甲/机械化在欧洲 MF=3 */
const MP_PARTIAL_SUPPLY_MECH_PAC = 2 /* 13.4F 太平洋 MF=2 */
const MP_ALWAYS_ONE_HEX = true  /* 13.411 有补给单位总能走至少一格 */

/* 13.4C 例外：日军与 Chindit 进入丛林不额外耗费（本模组数据无独立丛林编码，
 * 故该例外暂无作用点，保留常量以便数据补齐后启用）。 */
const JUNGLE_FREE_NATIONS = ["jp"]

/* 13.5 Overrun（13.52） */
const OVERRUN_MIN_ODDS = 6      /* 6:1 或更高 */
const OVERRUN_MAX_UNITS = 2     /* 不超过两枚装甲/机械化 */

/* 当前实现阶段开关：**纯陆军移动**（13.4）已启用；Overrun（13.5）暂缓。
 * 暂缓原因：13.53 需要防御空军支援与拦截、13.531 需要与战斗阶段联动，
 * 这两者属于「陆军与空军互动」，按当前范围推迟。
 * 代码路径（overrun_check / states.move_destination.overrun 等）已实现并保留，
 * 置 true 即可在 UI 中列出 overrun 动作。 */
const OVERRUN_ENABLED = false

/* 12.22A：移动途中不受堆叠限制（只要不停在超堆格） */
const STACKING_APPLIES_WHILE_MOVING = false

module.exports = {
	CRT_COLUMNS,
	CRT_RATIO_VALUE,
	CRT_RESULTS,
	CRT_MAX_INDEX,
	crt_column_for,
	crt_result,

	DM_BASIC,
	DM_LANDFORM,
	DM_JUNGLE_MOUNTAIN,
	DM_INVASION,
	DM_RIVER,
	DM_FORTRESS,
	DM_FORTIFICATION,
	DM_BEACH_DEFENSE,
	DM_AIRDROP_INF,
	DM_AIRDROP_ARMOR,
	DM_EXPLOITING_ARMOR,
	DM_ITALIAN_OUTSIDE_MED,
	DM_MINOR_OUTSIDE_HOME,
	DM_CTL_ZERO,
	DM_ISOLATION,
	DM_MED_OVERRUN,
	DM_FLOOR,
	DM_EXEMPT_KINDS,

	MAX_ATTACKERS_PER_HEX,
	MIN_ODDS_DEFAULT,
	MIN_ODDS_RESTRICTED,

	MP_CLEAR,
	MP_ROUGH_EXTRA,
	MP_ZOC_EUROPE,
	MP_ZOC_PACIFIC,
	MP_OVERRUN_EXTRA,
	MP_PARTIAL_SUPPLY_MECH_EU,
	MP_PARTIAL_SUPPLY_MECH_PAC,
	MP_ALWAYS_ONE_HEX,
	JUNGLE_FREE_NATIONS,
	OVERRUN_MIN_ODDS,
	OVERRUN_MAX_UNITS,
	STACKING_APPLIES_WHILE_MOVING,
	OVERRUN_ENABLED,
}
