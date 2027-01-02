# Northline 第三方材料与署名

## Northline 独立底图

14 张主图使用由客户端场景测量、简化和分组生成的 v3 几何与战术空间数据，迷宫的独立矢量图保留作兼容回退。破冰船与码头的钥匙、撤离和散落点沿用离线 tarkov.dev 数据。中心区与 21+ 共用几何，日夜工厂共用几何。保留此前的独立底图用于兼容。游戏场景设计和相关权利归原权利人，项目许可不授予对游戏原始素材的权利。导入清单和单项校验值见 `maps/v3-manifest.json`。新版楼层、足迹和 NNV1 导航叠层来自静态碰撞体及玩家通行条件的离线计算，供估计可达范围使用，未包含实时玩家位置或原始场景文件。导航清单见 `maps/navmesh_manifest.json`。

- Northline 的许可仅涉及独立制图贡献，不主张对游戏场景、布局事实、名称或他人素材享有独占权。

## 数据与图标

- `ui/showcase/` 中的四张 WebP 用于首页和首次引导，取自 Northline 生产前端的隔离演示场景。画面使用上述独立底图、示例进度与定位事件、[tarkov.dev](https://tarkov.dev/) 的任务、物品图标及行情快照。示例价格为拍摄时数据，图中游戏素材权利归原权利人。

- 地图任务浮窗与任务页的目标说明来自 [tarkov.dev 静态数据](https://json.tarkov.dev/)。用 scripts/objective-text.mjs 按目标 ID 合并三模式双语文本，补译部分英文回退条目。
- 首领候选点来自 [tarkov.dev 静态地图数据](https://json.tarkov.dev/)，运行 `node scripts/boss-spawns.mjs <快照目录>` 按模式提取有正概率的记录并合并同位名称。出生点使用下列 MIT 图标中的玩家图形并在运行时按类别调色。

- 终点站与森林的增量数据来自 [tarkov.dev 静态数据](https://json.tarkov.dev/) 的 PvE 快照。用 `node scripts/import-eol.mjs <快照目录> <manifest.json的SHA256>` 校验并提取出生点、撤离、锁门、转移、任务区域与时长，随后运行 `node scripts/sync.ts --pack-only end-of-the-line` 编译终点站。本地赛季文件候选池单独保留。
- 物品库与藏身处的中英文名称、PvE、PvP 与赛季价格及任务交付、建造需求来自 [tarkov.dev 静态数据](https://json.tarkov.dev/)。用 `node scripts/item-index.mjs <快照目录> <manifest.json的SHA256>` 校验输入并重建压缩索引。散落点统计取自当前本地地图数据，地图更新后需重建索引。容器参考仅为类别提示。
- 物品库与赛季文件物品图按需读取自 [tarkov.dev](https://tarkov.dev/) 的 assets.tarkov.dev，版权归原权利人。客户端仅在内存中为透明轮廓添加描边，不随软件分发物品原图。

- [tarkov.dev](https://tarkov.dev/) 的 GraphQL API 与静态数据提供 PvE 地图元数据、任务、物资、撤离、坐标和商人头像链接。数据与图像的权利归各自权利人，项目不将其重新许可为自有资产。头像来源见 [资源清单](public/traders/manifest.json)。
- 地图标记 PNG 来自 [the-hideout/tarkov-dev 的 public/maps/interactive 目录](https://github.com/the-hideout/tarkov-dev/tree/1ad8184dd784a878235ce7be2445e0b1e0c49934/public/maps/interactive)，见 [图标许可](public/tarkov-icons/LICENSE)，保留 Oskar Risberg 的 MIT 声明。B2-2 应用标志与系统图标不属于该图标集。
- Escape from Tarkov、商标和相关游戏美术归 Battlestate Games 及相应权利人所有。Northline 是独立项目。
- HTML 解析使用 parse5 与 entities（MIT）。应用依赖以 `package-lock.json` 与 `src-tauri/Cargo.lock` 为版本清单，Tauri、Three.js、React 等依赖仍适用各自许可。

- [Escape from Tarkov Wiki](https://escapefromtarkov.fandom.com/) 社区指引在打开任务详情或展开地图指引时在线读取并缓存到本机。Guide 与 Walkthrough 章节由社区贡献者提供，应用重排正文、表格和配图，保留来源链接，适用[原许可](https://www.fandom.com/licensing)，详见各任务原文、页面历史与图片说明。安装包不含这些内容。

## EFT Wiki

[Escape from Tarkov Wiki contributors](https://escapefromtarkov.fandom.com/wiki/Category:Loot_Containers), [CC BY-NC-SA](https://www.fandom.com/licensing). The adapted container-to-item index in `ui/loot-tables.json` retains the same license. Each matched record lists its title, page ID, revision ID and timestamp. To view a revision, substitute its revid in `https://escapefromtarkov.fandom.com/index.php?oldid=REVISION`. Each article's history credits its contributors.

Run `node scripts/loot-wiki.mjs` after syncing the map packs to extract template IDs and item IDs from the English MediaWiki API. Repeat with `--offline` to rebuild from the ignored local response cache. The index omits prose, images, probabilities and estimates.

## Polygon clipping

[polygon-clipping](https://github.com/mfogel/polygon-clipping) and [splaytree](https://github.com/w8r/splay-tree) use the MIT license. [robust-predicates](https://github.com/mourner/robust-predicates) is provided under the Unlicense.

The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Copyright (c) 2019 Alexander Milevski <info@w8r.name> (splaytree)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## 沙盘材质

- 黑胡桃木选项使用 Poly Haven 的 [Black Walnut Veneer 01](https://polyhaven.com/a/black_walnut_veneer_01)，作者 Jenelle van Heerden，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。本地保存 1K 贴图，漫反射和粗糙度转为 WebP，OpenGL 法线保留 JPEG。详见 public/textures/walnut/LICENSE.txt。

## TanStack Virtual

[@tanstack/react-virtual and @tanstack/virtual-core](https://github.com/TanStack/virtual)

MIT License

Copyright (c) 2021-present Tanner Linsley

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
