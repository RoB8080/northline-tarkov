# Northline 第三方材料与署名

## 八张上游底图，九个地图入口

[Shebuka 和地图贡献者](https://github.com/the-hideout/tarkov-dev-svg-maps) 提供以下 SVG，经 [tarkov.dev](https://tarkov.dev/) 获取。项目对底图做了坐标映射、分层、简化、重着色、三角化和立体挤出。源图与本项目对这些图的改编部分遵循 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)，署名、非商业、相同方式共享。

| 上游文件 | 地图入口 | 范围 |
|---|---|---|
| Customs.svg | 海关 | 地形、基础建筑、锁房分区与原有寻路参考 |
| Woods.svg | 森林 | 基础地图 |
| Lighthouse.svg | 灯塔 | 基础地图 |
| StreetsOfTarkov.svg | 塔科夫街区 | 基础地图 |
| GroundZero.svg | 中心区、中心区 21+ | 共用底图 |
| Interchange.svg | 立交桥 | 基础地图 |
| Shoreline.svg | 海岸线 | 基础地图 |
| Reserve.svg | 储备站 | 地面、建筑轮廓和地下层 |

[上游使用限制](https://github.com/the-hideout/tarkov-dev-svg-maps#license--use-restrictions) 明确禁止将其作品用于游戏内雷达、ESP、作弊工具、自动化脚本及像素机器人，并声明违规立即撤销许可。此处转述作者的要求，不修改 CC 许可正文，也不代表上游认可本项目。分发前应单独核对具体使用场景和授权范围。

## Northline 制图贡献

- `overrides/TheLab.svg`、`overrides/TheLabyrinth.svg` 是依照分层参考图重新整理的矢量表达，不使用上游实验室或迷宫瓦片。
- `overrides/Factory.svg` 是日夜工厂共用的四层矢量结构。`overrides/CustomsBuildings.svg` 仅提供海关十二栋建筑的结构层。海关底图及锁房等上游内容仍按上表归属。
- `overrides/ShorelineBuildings.svg` 与 `overrides/Interchange.svg` 仅提供建筑结构与固定地标。地形底图和原有锁房标记保留上游归属。
- `overrides/GroundZero.svg` 与 `overrides/StreetsBuildings.svg` 提供分层建筑，地表及未替换区域仍沿用上游底图。`overrides/StairDirections.json` 保存独立整理的斜跑与平台几何，几何方向不等于导航验证。
- `overrides/ReserveUpper.svg` 提供八栋建筑的楼层、墙体、楼梯与地标。储备站编译文件还含上表所列上游底图，不能将整个文件视作自有作品。
- Northline 的许可仅涉及独立制图贡献，不主张对游戏场景、布局事实、名称或他人素材享有独占权。

## 数据与图标

- [tarkov.dev](https://tarkov.dev/) 提供 PvE 地图元数据、任务、物资、撤离、坐标和商人头像链接。数据与图像的权利归各自权利人，项目不将其重新许可为自有资产。头像来源见 [资源清单](public/traders/manifest.json)。
- 地图标记资源见 [图标许可](public/tarkov-icons/LICENSE)，保留 Oskar Risberg 的 MIT 声明。B2-2 应用标志与系统图标不属于该图标集。
- Escape from Tarkov、商标和相关游戏美术归 Battlestate Games 及相应权利人所有。Northline 是独立项目。
- 应用依赖以 `package-lock.json` 与 `src-tauri/Cargo.lock` 为版本清单，Tauri、Three.js、React 等依赖仍适用各自许可。
