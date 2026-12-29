# 运行、测试与验收手册

2026-12-22 复验。运行 `node tools/test-all.js`，63/63 通过。用 `node tools/check-naval-browser.js` 验证 [N27](work-packages/P2-N27-naval-air-engagement.md) 两轮海战，加 `--year` 验证 [P1-Y02 年度收入归属与科研外交分配](work-packages/P1-Y02-year-inputs-and-allocation.md)。Solo 和 AX/AW/AS 均连续通过两个冬季，使用指定的华沙易手节点。另用 `node tools/test-awaw-year-inputs.js` 验证巴黎进城与撤回、地区归属、储油与张力。浏览器脚本使用独立内存对局，需要 Playwright、本机 Edge 与相邻服务工程。

以下为历史记录，各包当前状态见 [登记册](work-packages/README.md)。

[QA-01 页面内阶段确认](work-packages/QA-01-phase-controls.md) 已接入。结束战斗与结束重部署可在页面内确认或取消。全套回归 36/36 通过，浏览器连接超时，实机验收待完成。


用户反馈修复：[P1-A01 双城容量与基地放置](work-packages/P1-A01-air-capacity-bases.md)。M27 按两城计算；Foundation 回合内可放置库存空军基地。全套36/36通过，新增专项与前端回调联动测试；实机验证未完成。基地回收/疏散及太平洋特例仍待实现。


工作包循环已启用，见 [登记册](work-packages/README.md)。P1-M01 意英1939秋动员经济已实现；P1-T02 运输船跨盒重部署代码完成、待浏览器验收。当前全套 35/35 测试通过；新增 test-awaw-transport-client.js 验证真实前端回调、防重复提交、状态刷新及交接清理（模拟 DOM，非真实浏览器）。浏览器原生阶段确认及控制连接超时阻塞 T02 实机验收，接续时先处理此项。兵力池动员仍未实现。最新范围与证据以工作包为准。


最新增量（2026-11-24）：[欧洲开局运输船](awaw-transport-status.md) 已完成共同池、SW 盒配置、六种初设分配、撤回/存档与权限校验；新增 test-awaw-transports.js，当前全套 **32/32** 通过。真实浏览器 #3 已验证分配、撤回、刷新、初设交接及正常回合入口。完整战舰、运输任务和动员未完成，P1 继续进行。下文旧测试数量保留为历史记录。


核验日期：2026-11-24。命令示例使用 PowerShell，工作目录默认 `D:\works\awaw0`。

## 1. 本地组成

- Node：本次核验 v24.15.0，可执行路径历史为 `D:\node.js\node.exe`；接手时用 `Get-Command node` 检查。
- RTT 服务：`D:\works\server\server.js`，与游戏仓库分离。
- 已确认目录联接：`D:\works\server\public\awaw` → `D:\works\awaw0`。
- 服务默认绑定 localhost:8080，数据库默认相对于服务工作目录的 `./db`（文件名没有 .db 后缀）。环境变量可覆盖，查看 server.js。
- 默认通知功能关闭；不需要接入外部账号、邮件或发布网站来开发游戏。
- 启动服务会写入数据库并清理过期登录/token。服务目录在本会话可写根之外，可能需要工具权限提升；游戏规则测试不需要修改该数据库。

## 2. 启动和访问

先检查是否已经监听，避免重复服务：

```powershell
Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
```

无服务时，在单独终端启动：

```powershell
Set-Location D:\works\server
node server.js
```

正常输出包含 `Loading rules for awaw` 和 `Listening to HTTP on localhost:8080`。然后访问：

- 项目页：`http://localhost:8080/awaw`
- 创建页：`http://localhost:8080/create/awaw`
- 新版 AWAW：选择 **AWAW Europe (Foundation)**，勾选 Solo；小场景选 **AWAW Economy & Control Test**。
- **Europe** 仅作旧版 AWAW 兼容回归。
- SR 基础交互验收：选择 **A3R SR Test**，勾选 Solo。

浏览器现存 admin 会话仅是本机开发状态，不应把它当作其他环境的账号配置。不要记录或提交凭据。不要为测试覆盖旧对局；创建单独、明确命名的私有测试局。

若出现 `attempt to write a readonly database`，检查服务目录写权限和工具执行权限，不要通过新建空数据库或删除旧库绕过。之前遇到的同类问题通过授权运行已有服务解决。不要重复初始化 schema。

规则模块重载应从服务日志确认。静态脚本更新后注意 play.html 查询版本和浏览器缓存；真实运行结果与本地 require 的测试结果可能因缓存不同。

## 3. 基线测试

本轮最终统一运行 `node tools/test-all.js`：31/31 通过。新增测试、#4 浏览器已验证操作及连接超时边界详见 [实现记录](awaw-foundation-status.md)。以下原 25 个脚本记录继续作为旧版/A3R 基线。

```powershell
Set-Location D:\works\awaw0
node --check rules.js
node --check play.js
foreach ($test in (Get-ChildItem tools/test-*.js | Sort-Object Name)) {
    node $test.FullName
    if ($LASTEXITCODE -ne 0) { throw "测试失败：$($test.Name)" }
}
```

本次重新核验 25 个脚本通过。未运行真实完整 AWAW 战役，不宣称正式规则覆盖率。现有测试依赖 Node 内建 assert/vm，通常无需在游戏目录安装 npm 依赖。

### 测试导航

| 脚本（均位于 tools/） | 主要覆盖 |
| --- | --- |
| test-m1.js | 初设、兵力池、生成数据、空军建造/部署等历史集成检查 |
| test-move.js | 陆军移动力、地形、ZOC、Overrun 等基础行为 |
| test-combat.js | 战斗表、修正、损失、推进相关断言 |
| test-air-move.js | 转场路径、范围、容量、重复行动和撤回 |
| test-naval-move.js | 换港路径、容量、取消和撤回 |
| test-construction.js | 费用、预算、拒付、船厂及取消退款兼容 |
| test-supply.js | 陆路连通、包围/解围、有限源和阶段快照 |
| test-turn-flow.js | 旧循环交接、权限、跨季和最终回合 |
| test-solo.js | 真实初设调位及三人/Solo 同步动作比较 |
| test-redeploy.js | 建造阶段隔离、TR、路径和一次性标记 |
| test-naval-redeploy.js | 旧 NR 港口中继、路径、敌邻接和容量 |
| test-strategic-redeploy.js | AWAW 目标城收发计数、SR、追加 TR、撤回 |
| test-patrol.js | 当前巡逻费用、目标、母港及返航 |
| test-mapboxes-dom.js | 地图盒与回合标记的模拟 DOM 检查 |
| test-naval-dom.js | 实际 play.js 在 DOM stub 下的池、费用、可选性及文本 |
| test-a3r.js | 模式隔离、基础费用、国家 SR、非目标城与旧存档 |
| test-a3r-economy.js | 国家扣费隔离、陆空重建、退款及合计 |
| test-a3r-initiative.js | 先手、负余额、参战计入、双动和旧顺序兼容 |
| test-a3r-allied-phases.js | 共享阶段、权限、记录保存、双动与终局 |
| test-a3r-naval-sr.js | 9 战力合组、陆海共享额度、补给与容量 |
| test-a3r-air-sr.js | 部分战力、连续 SR、预算、读档和撤回 |
| test-a3r-air-links.js | 生产路径算法的八格边界、基地链及敌岸 |
| test-a3r-naval-routes.js | 生产路径算法的距离、战区边界及阻断 |
| test-sr-ledger.js | 分组账本、成员重复、旅程隔离和只读报价 |
| test-a3r-sr-scenario.js | 从场景 setup 开始的海空合组、陆军扣费及双席跨季 |

测试分层：算术/路径算法 → 服务端合法动作与状态 → 全阶段链 → 模拟 DOM → 真实浏览器。任一层通过不能替代下一层。`_diag*.js`、`_probe_zoc.js` 等临时诊断文件不属于标准回归集。

## 4. 数据生成

```powershell
Set-Location D:\works\awaw0
$env:NODE_PATH = 'D:\works\server\node_modules'
node tools/gen-data.js
```

`iconv-lite` 用于 GBK 回退解码，先确认当前依赖存在。生成器会重写 data.js、units.js，并可能处理素材，执行前查看 diff，执行后核对数量、ID、文件名及测试结果。不要手改生成结果作为长期修复，不要仅为“更新一下”而无目的重生成。

规则文件来源：`rules/` 的本地 PDF、`tools/rulestext/` 的提取文本、`tools/pdftext/`。提取文本可能丢失表格布局，关键数字须回到原表验证。A3R 源 PDF 位于 `D:\EdgeDownload\A3R_rewrite_v3 (1)`，提取文本在 `tmp/pdfs/a3r`；这不是 AWAW 权威规则来源。

## 5. 前端验收流程

### 已有 SR 测试场景

1. 创建 A3R SR Test + Solo，记录新对局 ID。
2. 点 Scapa Flow 舰队：堆叠可能需要先展开，再选具体单位。
3. 点高亮港口，确认出现撤回；撤回后选舰提示中的额度恢复。
4. 两次完成海军阶段，依次由 AW、AS 操作，回到 AW 陆空 SR。
5. 点 London 的陆航，再点高亮基地，确认英国 SR 减少。
6. 验证取消、再次选择、连续移动、合组及额度不足时拒绝。
7. AW、AS 分别完成 SR，确认下一季/下一联盟阶段正确。

场景强制完整补给；不能据此声称海上补给、正式开局、初始舰队配置正确。

### AWAW 后续每模块必须增加

- 一个小而明确的场景，注明初始状态、期望动作、期望数值和非法动作。
- 从真实创建入口验证，不仅手工修改测试中的 game.state。
- 检查地图缩放、目标被算子覆盖、堆叠选择、屏幕较窄时操作可达性。
- 检查浏览器错误日志、按钮禁用、提示和实际服务端结果一致。
- 写出真实执行过的操作及结果；未做浏览器检查就明确写未做。

## 6. 常见陷阱

- 修改 ruleset 默认值会改变旧棋谱回放，先设计版本分支。
- 对局仍在旧阶段时，新增 finish_* 按钮不一定出现，先确认 options/flags。
- view 只展示双方共享资源合计，不代表可跨国花费。
- JSON 往返后 Set/Map 会丢失结构；持久状态使用数组/普通对象。
- 目标亮但点不动，检查堆叠、覆盖层、事件穿透和共享客户端缩放，不要直接归因于规则。
- 全量测试输出有历史措辞；阅读断言本身，不把输出标题当作完整覆盖承诺。


本轮继续完成的驻军、地图盒与波兰重建详见 [最新实现记录](awaw-deployment-status.md)。新建基础局启用 awaw_deployment/awaw_construction；已有对局不自动迁移。新增测试 2 个，全套 31/31 通过。已清理获用户授权的旧测试局，实测新 #2 波兰重建、取消、撤回和 AW→AS 交接；删除及重建确认弹窗已关闭，新增 test-local-dialogs.js。
