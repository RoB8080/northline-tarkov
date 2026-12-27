# Northline 第三方材料与署名

## Northline 独立底图

12 张主图全部使用 Northline 制图成果。灯塔、街区、海关、森林、海岸线、储备站、立交桥与中心区从独立包编译。中心区与 21+ 共用几何，日夜工厂共用四层结构。实验室和迷宫使用独立矢量图。底图不需要第三方 SVG。

- Northline 的许可仅涉及独立制图贡献，不主张对游戏场景、布局事实、名称或他人素材享有独占权。

## 数据与图标

- 终点站与森林的增量数据来自 [tarkov.dev 静态数据](https://json.tarkov.dev/) 的 PvE 快照。用 `node scripts/import-eol.mjs <快照目录> <manifest.json的SHA256>` 校验并提取出生点、撤离、锁门、转移、任务区域与时长，随后运行 `node scripts/sync.ts --pack-only end-of-the-line` 编译终点站。本地赛季文件候选池单独保留。
- 物品库与藏身处的中英文名称、价格、任务交付与建造需求来自 [tarkov.dev 静态数据](https://json.tarkov.dev/)。用 `node scripts/item-index.mjs <快照目录> <manifest.json的SHA256>` 校验输入并重建压缩索引。散落点统计取自当前本地地图数据，地图更新后需重建索引。容器参考仅为类别提示。
- 物品库与赛季文件物品图按需读取自 [tarkov.dev](https://tarkov.dev/) 的 assets.tarkov.dev，版权归原权利人。客户端仅在内存中为透明轮廓添加描边，不随软件分发物品原图。

- [tarkov.dev](https://tarkov.dev/) 的 GraphQL API 与静态数据提供 PvE 地图元数据、任务、物资、撤离、坐标和商人头像链接。数据与图像的权利归各自权利人，项目不将其重新许可为自有资产。头像来源见 [资源清单](public/traders/manifest.json)。
- 地图标记 PNG 来自 [the-hideout/tarkov-dev 的 public/maps/interactive 目录](https://github.com/the-hideout/tarkov-dev/tree/1ad8184dd784a878235ce7be2445e0b1e0c49934/public/maps/interactive)，见 [图标许可](public/tarkov-icons/LICENSE)，保留 Oskar Risberg 的 MIT 声明。B2-2 应用标志与系统图标不属于该图标集。
- Escape from Tarkov、商标和相关游戏美术归 Battlestate Games 及相应权利人所有。Northline 是独立项目。
- 应用依赖以 `package-lock.json` 与 `src-tauri/Cargo.lock` 为版本清单，Tauri、Three.js、React 等依赖仍适用各自许可。

- [Escape from Tarkov Wiki](https://escapefromtarkov.fandom.com/) 社区指引由用户展开时在线读取。节选、图片及图注保留原来源，详见各任务原文、页面历史与图片说明。安装包不含这些内容。
