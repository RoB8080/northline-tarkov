<p align="center"><img src="public/logo.svg" width="92" height="92" alt="Northline"></p>
<h1 align="center">Northline</h1>
<p align="center">《逃离塔科夫》Windows 战术地图与任务日志</p>

Northline 将楼层、撤离点、物资和任务目标放在一张地图上。你可以在主窗口规划路线，在独立小地图查看上次截图位置，也可以沿任务树追溯下一个目标的解锁条件。项目仓库名为 `northline-tarkov`。

## 主要功能

- **13 个矢量地图入口**　海关、森林、灯塔、街区、中心区及 21+、日夜工厂、立交桥、海岸线、储备站、实验室与迷宫。八张地图共 210 处连接，134 处采用实测碰撞轮廓，76 处沿用原有几何。共绘制 418 段钢蓝斜跑、200 块水平平台和 10 处未拆分的楼梯井，暗暖灰标识地下层。实验室按 4.10 米层高剖切，迷宫支持墙体避障，日夜工厂共用 B1 至 3F 结构，海关十二栋与储备站八栋建筑按实测层高叠加到地表。几何路线无法判断当局门锁、障碍和通行权限。
- **独立小地图**　支持置顶、点击穿透、跨屏停靠、指北或随朝向旋转。可在设置中启用战局前台自动显隐，主窗口保留自由俯视。
- **战局计时和截图定位**　从本地明文日志识别地图和开局时间。使用游戏内截图键后，从文件名解析自己的坐标与朝向。位置显示距上次更新的时间，下一次截图才会刷新。倒计时缺少精确时间时可手动校准。
- **任务前沿树**　按状态、地图和商人组合筛选，聚焦目标的前置链。角色页支持从已接或已完成的阵营专属任务推断 BEAR 或 USEC，也可手动覆盖。商人等级与 PMC 等级参与门槛提示。任务进度同步依赖本地兼容的进度快照，发行包不附带个人进度。

## 安装与更新

1. 在[Northline 发布页](https://github.com/RoB8080/northline-tarkov/releases) 中选择已发布的 Windows x64 版本。下载以 `x64-setup.exe` 结尾的安装包，选择简体中文或英文，按向导为当前用户安装。独立版 `northline.exe` 需要系统已有 WebView2。
2. 打开「设置」，确认战局日志与截图目录。自动识别失败时可手动选择目录。在「战术地图」右上角开启小地图，默认用 Alt+M 切换显隐，Alt+L 切换锁定。
3. 配置好发布源和公钥的版本会在启动时检查更新。也可以在「设置」的「应用版本与更新」中点击「检查更新」。确认版本后选择「立即更新」，客户端校验下载包签名并启动安装器。未配置发布源时不会自动联网检查。

点击左上角地图名切换区域。按 `?` 查看操作说明，`]` 开关筛选，`[` 开关森林或街区的 BTR 面板，`Esc` 逐层关闭。右键拖拽或按 Q/E 旋转，点击右下角指南针回正。桌面端若已将 Alt+M 绑定至小地图，请用「标记」按钮打开标记面板。

## 只读与非侵入边界

Northline 只读游戏生成的本地明文日志和截图文件名，不读取游戏进程内存，不注入代码，不拦截网络流量，不修改游戏文件，不模拟游戏操作。小地图只显示自己的截图定位和已有地图数据，不探测其他玩家或当局物资。Windows 窗口信息用于识别前台和显示器。应用在自己的目录保存偏好与缓存。

**反作弊免责声明**　Northline 是非官方工具，未经游戏方或反作弊服务认证，无法保证使用时不会触发警告或处罚。请自行核对游戏规则。

## 离线导入独立地图包

需要 Node.js、Python 3 和 Shapely 2.1 以上版本（GEOS 3.10+）。用下列命令校验相邻工作区提供的 ZIP，也可以传入含 manifest.json 的目录。导入器只读取清单中的相对路径，校验长度和 SHA-256，拒绝脚本、链接与越界路径。清单哈希用于完整性校验，不能代替来源认证。

```sh
npm run import:map-pack -- --from ../packs/reserve_standalone_v1.zip
npm run build:reserve-pack
```

通过校验的版本缓存在已忽略的 `.local/map-packs/`。储备站适配器复用仓内的 V2 楼板裁切、楼梯分段、公开点位及高程索引，独立重编译无需提取工具或上游 SVG。扩展包通过 underground JSON 绘制 B1、D2 与南侧地堡，地下 SVG 仅供参考。钢蓝色斜跑匹配两端楼层，其余坡面与楼板同色。次要建筑轮廓与门扇为静态示意。

## 数据与底图致谢

- [tarkov.dev](https://tarkov.dev) 的 GraphQL API 与静态数据提供地图元数据、任务、撤离点、物资与图标来源。感谢项目维护者与社区贡献者。
- 13 个地图入口均采用 Northline 独立底图。8 个室外独立包通过清单和逐文件 SHA-256 校验，灯塔和街区分别使用实测地形与分层街面网格。


## 许可与署名

| 内容 | 权利范围 |
|---|---|
| Northline 自有软件 | [GNU GPL v3.0](LICENSE)（`GPL-3.0-only`） |
| [实验室](overrides/TheLab.svg)、[迷宫](overrides/TheLabyrinth.svg)、[储备站楼层](overrides/ReserveUpper.svg)、[日夜工厂](overrides/Factory.svg)、[海关建筑](overrides/CustomsBuildings.svg)、[海岸线建筑](overrides/ShorelineBuildings.svg)、[ULTRA 与发电站](overrides/Interchange.svg)、[中心区](overrides/GroundZero.svg)、[街区建筑](overrides/StreetsBuildings.svg)、[楼梯分段](overrides/StairDirections.json) 独立制图贡献及 B2-2 标志与应用图标 | CC BY-NC-SA 4.0，署名、非商业、相同方式共享 |
| 数据、头像、地图标记及依赖 | 依各自许可，详见[第三方材料清单](THIRD_PARTY_LICENSES.md) |

Copyright (c) 2026 Northline contributors。游戏名称和商标归各自权利人所有。

## 开发

使用 Node.js 24 或更新版本。先运行 `npm ci`，再运行 `npm run dev -- --port 5179`。Web 预览支持地图和任务界面，原生窗口、全局快捷键和本地目录探测需在 Windows 桌面版验证。

`public/logo.svg` 是品牌图标源文件。运行 `npm run icons` 可重新生成网页与桌面图标。构建与发布配置见 [Windows 发布说明](RELEASE.md)。
