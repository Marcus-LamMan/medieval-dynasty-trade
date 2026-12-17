# 项目审计与阅读计划

> 基于仓库静态只读检查整理。此文档记录项目现状、可见技术债和推荐阅读顺序；不代表已验证运行时行为。

## 1. 项目现状摘要

### 目录结构

```text
medieval-dynasty-trade/
├── scripts/                      # 辅助脚本
│   └── backup.js                 # 复制 SQLite 数据库并清理 7 天前备份
├── server/                       # Express 后端与 SQLite 数据库相关文件
│   ├── backups/                  # 已提交的数据库备份
│   ├── init-db.js                # 建表、建索引并在空库插入示例数据
│   ├── server.js                 # REST API、材料解析、成本和利润计算
│   ├── update-items.sql          # 数据库更新 SQL
│   ├── package.json              # 后端依赖与脚本
│   └── package-lock.json         # 后端锁定依赖
├── src/                          # Vite 前端源码
│   ├── components/               # 物品和配方组件及交互
│   │   ├── items.js
│   │   └── recipes.js
│   ├── data/                     # 默认数据
│   │   └── defaults.js
│   ├── styles/                   # 样式
│   │   └── style.css
│   ├── utils/                     # 通用工具函数
│   │   └── helpers.js
│   ├── api.js                    # 前端 API 请求封装
│   └── main.js                   # 前端应用入口
├── index.html                    # 主页面结构与前端模块入口
├── package.json                  # 前端依赖与项目脚本
├── package-lock.json             # 前端锁定依赖
└── README.md                     # 功能、架构和运行说明
```

### 核心技术栈

版本范围取自根目录 `package.json` 和 `server/package.json`；具体解析版本见各自的锁文件。

- 前端：Vite `^8.2.1`、原生 JavaScript ES Modules。
- 并行启动：concurrently `^10.0.5`。
- 后端：Node.js、Express `^5.2.1`、CORS `^2.8.6`。
- 数据库：SQLite，由 better-sqlite3 `^13.0.3` 操作。
- nodemon `^3.1.14` 已列为根目录开发依赖；当前脚本未见调用。
- 项目没有声明 Node.js 版本约束。

### 核心数据流

1. 浏览器载入根目录 `index.html`，再加载 `src/main.js`。
2. `src/main.js` 调用 `src/api.js`，通过 HTTP 请求 `http://localhost:3000/api` 获取或修改物品和配方。
3. `server/server.js` 接收请求并读写 `server/database.db`；表结构由 `server/init-db.js` 建立。
4. 后端从物品价格与配方材料数量计算成本和利润，再将数据返回前端组件渲染。
5. `scripts/backup.js` 复制数据库文件到 `server/backups/`，并清理超过 7 天的备份。

## 2. 已识别的未完成部分与技术债

以下为静态代码检查所得，未通过运行测试验证。

### 功能与界面不一致

- 配方接口在 `server/server.js` 中要求 `buildingName`，前端 `index.html` 的配方表单没有建筑输入控件，`src/main.js` 的提交流程也需要核对是否传递该字段。因此按当前界面添加配方可能失败。
- `index.html` 提供技能等级选择，但后端 `server/server.js` 的售价与利润计算没有体现该系数；需要确认技能等级是否真正进入计算流程。
- `README.md` 描述可输入生产建筑等流程，但当前页面中没有相应控件。
- `index.html` 页脚声称数据保存在浏览器本地；实际主流程通过 `src/api.js` 与后端通信，数据保存在 SQLite，文案与实现冲突。
- README 提到可通过 `LICENSE` 查看 MIT 许可证，但仓库文件清单中未见 `LICENSE`。

### 数据一致性与可靠性

- `scripts/backup.js` 直接复制 SQLite 主数据库文件。数据库处于 WAL 模式或运行中时，仅复制主文件可能无法包含最近事务；可考虑使用 SQLite 在线备份 API。
- `src/main.js` 的清空操作逐条删除记录；`server/server.js` 新增配方时逐条写入材料，均没有体现批量事务处理。中途失败可能产生部分完成状态。
- `server/package.json` 的 `test` 脚本是占位命令，固定提示未配置测试并以失败码退出。

### 环境配置与维护

- `src/api.js` 将 API 地址写死为 `http://localhost:3000/api`；`server/server.js` 的 CORS 来源也固定为 `http://localhost:5173`，换环境部署需要修改代码或增加配置机制。
- 仓库当前文件清单中没有 `server/database.db`，只有备份文件。首次运行需根据 README 执行 `server/init-db.js` 初始化数据库。
- `src/utils/helpers.js` 含有材料解析、成本计算和 localStorage 工具，而主数据流看起来以服务端为准；应检查这些函数的引用，确认是否为遗留代码或重复实现。
- README 与代码的部分功能说明可能已过时，建议在功能实现核对后同步更新。

## 3. 推荐优先阅读的 3 个文件

1. **`server/server.js`** — 后端核心；定义 API、数据库读写、材料字符串解析和配方成本/利润计算。可先用它建立领域逻辑与接口约束的整体认识。
2. **`src/main.js`** — 前端应用入口；负责加载数据、绑定事件、调用 API 并刷新界面。与后端文件对照可快速发现前后端契约不一致处。
3. **`src/components/recipes.js`** — 配方表单与渲染逻辑所在组件。重点核对配方请求字段、技能等级处理和后端 `buildingName` 要求之间的关系。

## 4. 主要入口文件速查

- `index.html`：页面结构、样式引用和前端模块入口。
- `src/main.js`：浏览器端启动、数据加载、事件注册和页面刷新。
- `src/api.js`：前端 HTTP API 封装。
- `server/server.js`：Express 服务入口和 REST API。
- `server/init-db.js`：数据库建表及示例数据初始化入口。
- `scripts/backup.js`：数据库备份与旧备份清理脚本。

## 5. 后续核对建议

- 对照 `src/components/recipes.js`、`src/main.js` 与 `server/server.js`，确认新增配方所需字段是否齐全，并确认技能等级是否参与售价计算。
- 检查组件对 `src/utils/helpers.js` 和 `src/data/defaults.js` 的引用，识别未使用或重复逻辑。
- 核对 README 的运行步骤、数据存储描述与当前代码及文件结构是否一致。
- 再决定是否为 API 配置、数据库事务、备份方式及自动化测试安排后续工作。

## 项目目标与边界

### 一句话目标

为个人游玩《中世纪王朝》提供一套可维护的物品与配方资料，并按 Barter 技能等级和材料来源计算制作成本、商人售价与利润，帮助选择成本更低、利润更高的制作方式。

### 完成标准

- 提供配方页面和物品页面，并通过导航栏切换。配方页在表格上方提供“All”及按生产大类、具体建筑筛选配方的控件；建筑是配方的必要分类信息。
- 配方表显示成品、完整配方材料（名称、数量、单价成本）、总成本、售价和利润；支持直接编辑成品名称、材料名称与数量，也可在单条配方编辑窗口中维护配方。配方和物品的增删改应简便，配方至少支持按利润排序。
- 物品表显示名称、基础价格，并可直接编辑名称与基础价格。买入价和卖出价由基础价格及所选 Barter 等级计算。
- 提供切换项，决定材料物品是否允许按制作成本作为来源；启用时递归比较购买与制作成本并取较低者。另提供切换项，允许将零材料成本物品的售价作为其他配方中的材料成本。
- 提供可导入的网上初始资料草稿，至少包含物品 ID、物品名称、基础价格，以及来源可得时的重量、配方和所属建筑。`item_id` 必须存在且全局唯一；`item_name` 允许重复，不作为物品唯一键。缺失、冲突或特殊情况需充分记录并标记为待处理；未处理记录可保留，不阻止使用。
- 能手动修正导入资料，并以游戏内数据作为最终确认依据。

### 暂缓范围

- 重量暂不参与成本、利润或配方排序计算；网上来源有重量时可记录。
- 物品 tag 可移除或暂不实现。
- 暂不处理可复用容器/工具的残值与复用逻辑，按不复用方式计算。
- 解锁条件不纳入当前计算与筛选，允许作为配方资料存档（见'初始数据整理'章节的 unlock_tech 裁决）。
- 循环依赖暂不要求全部自动解决；无法可靠计算的条目可标记待处理，并排除在自动利润结果之外。
- 在线资料导入是初始数据整理的起步能力，项目完成后不要求成为日常反复使用的功能。

### 数据规则与计算边界

- 初始资料来源不限，优先以 pindrop.gg 为准，也可汇集其他来源。尽可能记录来源；对缺失、矛盾和需判断内容显式标记待处理，不将其冒充为已确认数据。
- 配方以游戏中的完整制作批次记录。保留多产物、产出数量大于 1、多个产物、多个可选生产建筑及工具耐久消耗；不同材料组合或不同产出方案按独立配方记录。常见且明确的配方差异分别记录；其他替代方案标记待处理。
- 允许配方材料为部分物品，例如一桶奶按消耗 1/10 处理；一桶水等类似情形可采用相同规则，若发现例外再由项目所有者确认。
- 工具耐久消耗纳入配方资料；工具材质和耐久可能影响成本，需有选择工具类型/材质的能力。工具自身制作成本与耐久消耗造成循环时，可在开发中探讨终止节点或循环结算规则；无可靠结果时标记待处理。
- 零材料、零耐久消耗的采集类配方，其直接制作成本为零；可通过独立开关改用该物品售价作为后续配方材料成本。
- Barter 0–3 系数来自项目所有者提供并确认的游戏内数据。Barter 等级默认 0，限定为 0、1、2、3；不得自行推测、替换系数。后续数据仅在项目所有者显式确认后以新数据版本更新。
- 买入价 = Base Price × (1.5 - 0.1 × Barter等级)；卖出价 = Base Price × (0.5 + 0.1 × Barter等级)。买入系数依次为 1.5、1.4、1.3、1.2；卖出系数依次为 0.5、0.6、0.7、0.8。每次成本或利润结果显示所用等级及对应系数；等级未知时显示 0–3 范围或要求先选择等级。
- 价格先按公式精确计算，再按 half up 四舍五入至 0.1 coin，固定显示一位小数。实现使用十分之一 coin 整数：`base_tenths = round(Base Price × 10)`；`price_tenths = (base_tenths × coef_int + 5) // 10`。买入 `coef_int` 为 15、14、13、12；卖出为 5、6、7、8。不得依赖银行家舍入的内置 round 行为实现最终价格取整。
- 当前精度假设 Base Price 为 0.1 coin 的整数倍；若出现如 0.25 的价格，需升级精度。税费、手续费及其他修正目前不计入；Barter 4 级以上不实现。

### 优先顺序与里程碑

1. **初始数据整理**：整理和导入可追溯的网上草稿数据，建立待处理标记，支持项目所有者后续核对修正。

   （本批配方层 `buildings` 一律填写空数组，建筑信息记在物品层 `buildings`；建筑信息仅从物品描述提取，不推断、不标记 `missing`。本批与通用规则中“保留多个可选生产建筑”不冲突，配方建筑分类能力待后续阶段实现。）

   #### 草稿字段清单

   每条草稿记录对应一个物品，至少包含以下字段。不同 `item_id` 即使 `item_name` 相同也对应不同记录。草稿只保存 pindrop.gg 使用的英文原名；抓取阶段不做翻译，不在草稿中加入中文字段或 translation 相关标记。中文翻译由后续独立文件 `server/data/name-map.json` 承担，结构为键=英文原名、值=中文；同名物品共用同一中文翻译，键按 `item_name` 不按 `item_id`。该文件属于后续独立任务，本阶段不创建。

   - `item_id`：必需，字符串，取值来自 items.htm 中对应 `<li>` 的 `id` 属性原样（含 `e-` 前缀，如 `e-WoodenBadgerFigurineCoop`、`e-WoodenDeerFigurine_Sold`）。`item_id` 全局唯一，是物品的唯一键。
   - `item_name`：物品英文原名，允许重复。items.htm 上存在同名不同物品（如 Wooden Badger Figurine 的普通版与 Coop 版），以 `item_id` 区分，不用 `item_name` 做唯一键。
   - `base_price`：基础价格，单位为 coin；无法确认时留空并标记缺失，不得猜测。
   - `source`：来源名称及可定位信息（例如 pindrop.gg 页面标题和 URL）；没有来源时留空并标记缺失。
   - `weight`：重量；来源未提供时留空。暂不列为必需字段，待全量抓取后统计缺失率再决定是否升级为必需。
   - `recipes`：配方列表；来源未提供时为空数组。每条配方使用下述固定结构。
   - `buildings`：物品描述明确提及的建筑名称列表；仅从物品描述提取，不推断物品“所属”建筑。只从描述中表示“产出/获取”的短语提取建筑，例如 “Mined from ...”（矿点不是建筑）、“Crafted from ... on/in the [Building]”、“Harvested ...”、“Made at/in the [Building]” 等。忽略表示“用途”的描述，例如 “Can be used for ...”、“Can be smelted into ...”、“Used in ...” 以及任何以 “used for / used to / can be used” 开头的描述；这些描述中提到的建筑一律不提取。物品描述未提及产出/获取建筑时留空数组，不标记 `missing`。产出设施（如 Campfires、Grates、Drying Rack 等非建筑类生产设施）不计入 `item.buildings`，可在 `review.note` 标注该物品的产出设施。配方层面的 `buildings` 一律为空数组，不从配方页填写。例：Salt 的 `buildings` 应为 `[]`，不是 `["Hunting Lodge", "Fishing Hut"]`；Iron Ore 应为 `[]`，不是 `["Smithy"]`；Roasted Fish Meat 的 `item.buildings` 应为 `[]`，并在 `review.note` 标注“Campfires 和 Grates 为产出设施而非建筑”。
   - `review`：待处理标记，结构见“待处理标记”章节。

   #### 草稿落盘位置与格式

   初始草稿统一保存为 UTF-8 JSON 数组，路径为 `server/data/initial-items-draft.json`。字段名使用上述 snake_case；未知或来源缺失的值使用 `null`，无记录的列表使用空数组。草稿仅含英文原名，不存中文翻译或翻译状态。示例：

   ```json
   {
     "item_id": "e-OreIron",
     "item_name": "Iron Ore",
     "base_price": 17.0,
     "source": { "name": "pindrop.gg 页面标题", "url": "https://pindrop.gg/真实访问过的页面地址" },
     "weight": null,
     "recipes": [],
     "buildings": [],
     "review": { "status": "pending", "flags": [], "note": "待游戏内核对" }
   }
   ```

   `server/scripts/parse-pindrop.mjs` 另生成以下审查报告：

   - `server/data/buildings-review.md`：逐物品记录描述原文、提取的 `buildings`、命中的模板及是否未命中模板。本地临时审查文件，已加入 `.gitignore`。
   - `server/data/unmatched-items.md`：记录描述中未命中任何建筑白名单或设施黑名单名称的物品。本地临时审查文件，已加入 `.gitignore`。
   - `server/data/unmatched-recipes.md`：记录产出名无法匹配 Items 页物品的孤立配方，作为审查记录纳入版本库。

   #### `recipes` 结构

   每条配方记录使用固定结构：`recipe_type`（必填字符串，取值为 `villager` 或 `player_gather`）、`ingredients`（数组，每项为 `{ "item_name": "英文原名", "quantity": 数值 }`）、`outputs`（数组，每项为 `{ "item_name": "英文原名", "quantity": 数值或 null }`）、`buildings`（数组，始终为空数组）、`tool`（字符串，可省略）、`tool_cost`（数值，可省略）、`time`（数值，可省略）、`skill_reward`（对象，可省略，结构 `{ "skill": "英文技能名", "value": 数值 }`）、`unlock_tech`（字符串，可省略）、`source_urls`（数组，至少包含物品页 URL）。配方材料和产物数量按 pindrop.gg 页面逐项记录。配方页成功打开时，其 URL 也加入 `source_urls`。

   `recipes` 内的 `ingredients[].item_name` 和 `outputs[].item_name` 仍按物品名引用，不改为 `item_id`。当前阶段同名物品未出现在任何配方中，无歧义；若后续出现配方引用同名物品的情况，再评估是否改为 `item_id`。

   `time` 记录页面 Time 行的数值，单位按页面原样记录，不解读、不换算。

   `skill_reward` 记录页面 Skill reward 行的技能名和数值。无技能奖励时省略整个键，不写 `null`；若后续发现多技能奖励，再改为数组。

   `outputs.quantity` 按配方页记录：页面标题或正文标明 `(makes N)` 时填写 `N`；未标明 `(makes N)` 时默认填写 `1`。唯一例外是配方正文完全没有列出该产物，例如配方只写了 `2×Flax`、未列出 Flax Stalk；此时仍将该产物记录在 `outputs` 中，`quantity` 填 `null`，并在该产物所属物品的 `review.flags` 加 `missing`，在 `review.note` 写明配方正文未列出该产物及数量。

   `unlock_tech` 仅在 pindrop.gg 页面明确记录科技条件时写入字符串；页面明确无科技或无值时省略整个键，不写 `null`。`tool` 和 `tool_cost` 可用于玩家采集配方，不以这两个字段是否存在来判断配方类型。不得使用 `variant` 字段，也不得以其他字段隐式区分有工具/无工具变体。

   本批暂不区分采集配方与工作者配方，一律默认 `villager`；`player_gather` 枚举值保留但本批不使用，后续精修阶段再识别并修正。本批所有配方的 `buildings` 一律填写空数组，不因 `recipe_type` 对该字段增加 `missing` 或 `conflict` 标记。物品描述明确提及的建筑填写在物品层 `buildings` 中；物品描述未提及建筑时留空数组，不推断。

   多产物配方在每个产物物品的 `recipes` 中分别保存完整配方副本，不抽离独立配方库，也不使用 `recipe_id` 引用。草稿阶段允许这种冗余。（以下示例来自旧数据源 medievaldynastywiki.com，保留作历史参考；本批数据以 pindrop.gg 为准，示例中的数量、URL 和建筑分级不作为本批校验依据。）例如 `recipe-flaxgrain.html` 同时产出 Flax Seed 和 Flax Stalk，两个物品各存一条完整配方：

   ```json
   {
     "recipe_type": "villager",
     "ingredients": [{ "item_name": "Flax", "quantity": 2 }],
     "outputs": [
       { "item_name": "Flax Seed", "quantity": 1 },
       { "item_name": "Flax Stalk", "quantity": 2 }
     ],
     "buildings": ["Barn I"],
     "source_urls": [
       "https://medievaldynastywiki.com/en/item-flaxgrain.html",
       "https://medievaldynastywiki.com/en/recipe-flaxgrain.html"
     ]
   }
   ```

   上述完整配方对象分别放入 Flax Seed 和 Flax Stalk 的 `recipes`，即同一配方的两份副本。

   #### 待处理标记

   每条记录使用 `review.status`（`pending` 或 `reviewed`）、`review.flags` 和 `review.note`。`flags` 可包含以下类型，具体问题写入 `note`：

   - `missing`：用于计划定义的必需草稿字段 `item_id`、`item_name`、`base_price`、`source` 缺失，或配方正文完全未列出某个产物、该产物的 `outputs.quantity` 因此为 `null`；记录缺失字段名或产物数量，并在该产物所属物品的 `review.flags` 加 `missing`，不得以推测值补齐。物品描述未提及建筑时留空数组，不标记 `missing`。`weight` 不是必需字段，缺失不标记 `missing`；翻译状态也不属于草稿字段，不标记。
   - `conflict`：`recipe_type` 为 `player_gather` 但 `buildings` 非空，或多个来源对同一字段给出不一致值；记录各来源及其对应值，保留差异供核对。
   - `special_case`：pindrop.gg 页面打开失败导致字段未确认、使用排除法推断而非直接读到的值，或其他无法直接归一的情况；在 note 中描述情况和来源依据。翻译状态不进入 review，翻译由 `name-map.json` 承担。

   一条记录可同时有多个 flag。尚未处理的记录保留在草稿中，导入或后续使用不得因其 `pending` 状态而整体阻断；具体无法可靠使用的字段或配方单独跳过并保留待处理说明。

   （以下示例来自旧数据源 medievaldynastywiki.com，保留作历史参考；本批数据以 pindrop.gg 为准，示例中的数量、URL 和建筑分级不作为本批校验依据。）示例：Fish Meat 的 Roach 配方页 `https://medievaldynastywiki.com/en/recipe-fish-roach.html` 打开失败时，配方仍保留在 Fish Meat 的 `recipes` 中；`ingredients` 和 `outputs` 取自 `https://medievaldynastywiki.com/en/item-fish.html` 的汇总行，`tool`、`tool_cost` 和 `buildings` 未确认，不得推断补齐。Fish Meat 记录的 `review` 标记 `special_case`，并在 `note` 写明“配方页打开失败，字段未确认”。

   #### `unlock_tech` 裁决

   采用选项 (b)：修改本计划措辞，承认配方可以带解锁条件，并与现有 `recipes.unlock_tech` schema 字段对齐。该字段用于记录来源提供的解锁条件及后续核对，不改变本项目当前不按解锁条件筛选配方或参与成本、利润计算的边界；保留这一资料可避免丢失现有 schema 已能承载的信息。

   因此，暂缓范围允许将解锁条件作为配方资料存档，但不用于当前计算与筛选。
2. **配方与物品编辑**：建立分开的配方、物品页面；完成建筑筛选、表格展示和便捷 CRUD。
3. **成本与利润计算**：实现 Barter 价格、材料成本、购买/制作来源切换、零成本材料售价切换及利润排序；按上述边界呈现待处理或循环依赖。
4. **后续扩展**：项目基本可用后再评估重量等功能。当前个人项目没有固定截止日期或每周投入约束，工期按实际范围规划。
