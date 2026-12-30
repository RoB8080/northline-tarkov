<p align="center"><img src="public/logo.svg" width="92" height="92" alt="Northline"></p>
<h1 align="center">Northline</h1>
<p align="center">《逃离塔科夫》Windows 战术地图与任务日志</p>

Northline 将楼层、撤离点、物资和任务目标放在一张地图上。你可以在主窗口规划路线，在独立小地图查看上次截图位置，也可以沿任务树追溯下一个目标的解锁条件。项目仓库名为 `northline-tarkov`。

## 主要功能

- **14 张主图，16 套模式数据**　海关、森林、灯塔、街区、中心区、工厂、立交桥、海岸线、储备站、实验室、迷宫、终点站、破冰船与码头。工厂可切换日夜，中心区可切换常规与 21+。切换时保留机位，按模式刷新撤离点、物资和任务标记。八张地图共 210 处连接，134 处采用实测碰撞轮廓，76 处沿用原有几何。共绘制 418 段钢蓝斜跑、200 块水平平台和 10 处未拆分的楼梯井，暗暖灰标识地下层。实验室按 4.10 米层高剖切，迷宫支持墙体避障，日夜工厂共用 B1 至 3F 结构，海关十二栋与储备站八栋建筑按实测层高叠加到地表。几何路线无法判断当局门锁、障碍和通行权限。
- **进度槽位**　在顶栏切换 PvE、PvP 和赛季。任务、藏身处、角色等级、阵营和商人等级分别保存在本机。升级时已有的分模式记录各自保留，旧版未区分模式的数据归入首次启动时的当前模式。「角色」页可重置当前模式的本地进度，日志确认的完成状态保留。语言、涂装、目录与地图图层设置跨模式共享。
- **物品库与藏身处**　在「物品」页按 `/` 搜索中英文名称或简称，查看项目所需数量和地图候选点。留存统计只累计必交物品与未建等级，不扣仓库库存。寻找与交付配对只算一次，多选池单列。用「全局待筹」筛选仍有任务或建造缺口的物品。在「藏身处」直接选择等级，右侧清单随之更新。跳蚤均价与最近低价按模式从 json.tarkov.dev 获取，使用时每 15 分钟检查更新，可手动刷新。时间显示本机获取时间，上游行情可能延迟。无缓存且离线时显示破折号。商人最高收购价需要额外启用精简行情源。
- **独立小地图**　支持置顶、点击穿透、跨屏停靠、指北或随朝向旋转。可在设置中启用战局前台自动显隐，主窗口保留自由俯视。
- **战局计时和截图定位**　从本地明文日志识别地图和开局时间。使用游戏内截图键后，从文件名解析自己的坐标与朝向。位置显示距上次更新的时间，下一次截图才会刷新。倒计时缺少精确时间时可手动校准。
- **任务前沿树**　按状态、地图和商人组合筛选，聚焦目标的前置链。角色页支持从已接或已完成的阵营专属任务推断 BEAR 或 USEC，也可手动覆盖。商人等级与 PMC 等级参与门槛提示。任务进度同步依赖本地兼容的进度快照，发行包不附带个人进度。

## Code signing policy

[English](README.en.md#code-signing-policy) | [隐私政策](PRIVACY.md)

Northline 正在准备申请。下列致谢仅适用于获批后由基金会签名的版本，当前下载请逐件核对 Windows 数字签名。

> Free code signing provided by SignPath.io, certificate by SignPath Foundation

- 拟定签名团队为仓库所有者 [@RoB8080](https://github.com/RoB8080)，承担作者、外部贡献审查者和签名审批人三个角色。启用前须确认成员与授权，变动时同步更新本页。成员在 GitHub 与 SignPath 均须使用多因素认证。
- 仅接受本仓库公开源码经 [GitHub 托管的 Windows 构建](.github/workflows/release-signpath.yml) 生成的 Northline 程序和安装包。审批人核对变更、工作流、提交和产物来源后，在 [SignPath.io](https://about.signpath.io/) 逐项手动批准。机器人仅提交请求。
- [SignPath Foundation](https://signpath.org/terms) 的证书范围限上述程序和安装包。外置地图、资源清单和应用更新使用独立验证机制。

## 安装与更新

1. 在[Northline 发布页](https://github.com/RoB8080/northline-tarkov/releases) 中选择已发布的 Windows x64 版本。下载 `Northline-Setup.exe` 或以 `x64-setup.exe` 结尾的安装包，选择简体中文或英文，按向导为当前用户安装。独立版 `northline.exe` 需要系统已有 WebView2。
2. 打开「设置」，确认战局日志与截图目录。自动识别失败时可手动选择目录。在「战术地图」右上角开启小地图，默认用 Alt+M 切换显隐，Alt+L 切换锁定。
3. 配置好发布源和公钥的版本会在启动时检查更新。也可以在「设置」的「应用版本与更新」中点击「检查更新」。确认版本后选择「立即更新」，客户端校验下载包签名并启动安装器。未配置发布源时不会自动联网检查。

点击左上角地图名切换区域。按 `?` 查看操作说明，`]` 开关筛选，`[` 开关森林或街区的 BTR 面板，`Esc` 逐层关闭。右键拖拽或按 Q/E 旋转，点击右下角指南针回正。桌面端若已将 Alt+M 绑定至小地图，请用「标记」按钮打开标记面板。

## 只读与非侵入边界

Northline 只读游戏生成的本地明文日志和截图文件名，不读取游戏进程内存，不注入代码，不拦截网络流量，不修改游戏文件，不模拟游戏操作。小地图只显示自己的截图定位和已有地图数据，不探测其他玩家或当局物资。Windows 窗口信息用于识别前台和显示器。应用在自己的目录保存偏好与缓存。

**反作弊免责声明**　Northline 是非官方工具，未经游戏方或反作弊服务认证，无法保证使用时不会触发警告或处罚。请自行核对游戏规则。

右键地图可快速标点、测距或反馈。左下「本图任务」支持搜索未接取及已完成的任务。「临时看」仅显示冰蓝标记，不改变任务进度。切图或换局会清空临时状态，勾选进行中任务的子目标则会同步到任务页。

### 本地 BTR 路线与车辆

使用已获授权的外置数据时，先运行 `node scripts/stage-btr.mjs <btr-v1目录>`，再启动预览或构建。脚本校验两份输入的 SHA-256，将路线和模型放入 Git 忽略的 `public/btr-local/`。请勿提交或擅自分发原始资产。

街区与森林需在站点右键选择「刚到站」或「刚离站」。车辆位置按所选路线、估算速度与停靠时间推算，实际调度可能不同。灯塔只展示预留路线。

## 离线导入独立地图包

需要 Node.js、Python 3 和 Shapely 2.1 以上版本（GEOS 3.10+）。用下列命令校验相邻工作区提供的 ZIP，也可以传入含 manifest.json 的目录。导入器只读取清单中的相对路径，校验长度和 SHA-256，拒绝脚本、链接与越界路径。清单哈希用于完整性校验，不能代替来源认证。

```sh
npm run import:map-pack -- --from ../packs/reserve_standalone_v1.zip
npm run build:reserve-pack
```

通过校验的版本缓存在已忽略的 `.local/map-packs/`。储备站适配器复用仓内的 V2 楼板裁切、楼梯分段、公开点位及高程索引，独立重编译无需提取工具或上游 SVG。扩展包通过 underground JSON 绘制 B1、D2 与南侧地堡，地下 SVG 仅供参考。钢蓝色斜跑匹配两端楼层，其余坡面与楼板同色。次要建筑轮廓与门扇为静态示意。

### 原生 3D 地图

14 张主图均使用 v3。工厂日夜、中心区常规与 21+ 共用各自的几何，切换模式保留机位。右侧筛选面板可分别开关 PMC、Scav、首领候选出生点，以及地雷和狙击区。活动边界始终显示，界外区域压暗。按 `V` 切换有植被数据的地图。出生点仅表示候选位置。

导入时运行 `node scripts/import-v3.mjs <交付目录> <manifest.json的SHA256>`，脚本检查 14 图的 182 项压缩载荷并生成 `maps/*-v3.bin`。导入对应的导航清单后运行 `node scripts/native-entries.mjs`，根据楼层和离线图鉴重建破冰船、码头的元数据，再按原流程更新物品索引。两图仅提供 v3 场景，缺包时提示补装。其余地图缺包时使用旧底图，热更新遇到损坏包时保留当前场景。部署时保留原有 JSON、导航、旧几何与地形文件。

### 地图热更新

开发服务监听仓库根目录的 `maps/`，也可读取 `public/maps/` 下的同名覆盖文件。编译完成后，当前地图的内容发生变化才会触发场景替换。在战术地图按 `Ctrl+Shift+R` 可手动重载，保留相机和仍存在的建筑楼层。普通 `Ctrl+R` 保持浏览器刷新行为。

支持热更新的桌面版按以下顺序逐文件读取地图数据。请只使用可信的本地编译输出，整套复制同一版本的清单、地图、模型、地形和物资数据。

1. 启动进程前设置的 `NORTHLINE_MAPS_DIR` 绝对目录，开发时可指向仓库根目录下的 `maps`。
2. 程序旁的 `NorthlineData/maps-override/`。
3. 程序内嵌的地图资源。

更新或移除覆盖文件后，在地图页按 `Ctrl+Shift+R`。旧版程序需要先更新一次。任务库等启动时加载的全局数据不在场景热载范围内。

桌面版关闭主窗口默认退出程序。在设置中开启「关闭主窗时最小化到托盘」可保留后台监听。左键点击托盘图标恢复窗口，右键菜单可退出。

## 数据与底图致谢

- 容器候选物品表来自 [Escape from Tarkov Wiki 社区贡献者](https://escapefromtarkov.fandom.com/wiki/Category:Loot_Containers)，按 [CC BY-NC-SA](https://www.fandom.com/licensing) 署名并以相同许可提供改编索引。仅提取 Infobox node 与 Loot Table 的物品 ID，不提供概率或权重。未匹配的模板保持空缺。详见 [数据来源与修订记录](THIRD_PARTY_LICENSES.md#eft-wiki)。

- [tarkov.dev](https://tarkov.dev) 的 GraphQL API 与静态数据提供地图元数据、任务、撤离点、物资与图标来源。感谢项目维护者与社区贡献者。
- 14 张主图均采用 Northline 独立底图。8 个室外独立包通过清单和逐文件 SHA-256 校验，灯塔和街区分别使用实测地形与分层街面网格。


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

## 支持 Northline / Support Northline

Northline 永久免费开源，所有功能免费使用。[爱发电支持](https://afdian.com/a/rob8080) 完全自愿，无自动续费，仅用于补贴开发与域名开销。

### 可选商人行情源

上游 `/{mode}/prices` 仅含跳蚤市场。需要商人报价时，将 `scripts/trader-prices.mjs` 作为模块 Worker 挂到 `dl.imsjj.xyz/prices/v1/*`，再设置 `VITE_TRADER_FEED=1` 构建前端。仅服务端读取完整物品表，将每件物品的 `sellToTrader[].priceRUB` 最大正值缓存 15 分钟。客户端只取精简结果。未配置时商人价为空，不影响跳蚤行情。
