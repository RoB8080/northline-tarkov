# Northline 隐私政策 / Privacy policy

[English](#english)

## 本地数据

Northline 在本机运行，无需注册账号，不做账号追踪、行为遥测或自动崩溃上报。进度、标点、偏好、缓存和用户主动录制的性能跟踪保存在本机。导出文件可能含地图、坐标和设备信息，分享前请检查。

应用仅在你授权的系统访问范围内只读使用游戏明文日志和截图文件名。桌面端会自动查找可访问的游戏目录，也可在设置中指定目录。日志用于判断战局、模式与任务进度。桌面端检测到可用截图目录后默认开启截图定位，可在「视图」中关闭或重新开启，选择仅保存在本机，不随进度码传输。网页端仅在你授权截图目录后自动开启，单次导入不会持续监听。开启后，战局中打开主地图时仅从截图文件名读取坐标和朝向，用文件时间筛选本局截图，不读取截图像素。关闭后停止定位。新坐标不写入战局历史。应用不读取游戏内存，不修改游戏文件。

## 网络与分享

- 已配置更新源的安装版和便携版启动时可自动检查更新，也可手动检查。外置资源版在缺少本地数据时会向项目 CDN（dl.imsjj.xyz）请求签名清单和所需文件，首次使用需要联网。地图和公共图标按需加载。打开任务详情或展开地图指引时会向 Escape from Tarkov Wiki 和其图片服务请求攻略。正文和配图缓存在本机，7 天后重新获取，离线时可回看最近 30 天的缓存。点击资料链接时，桌面端在独立浏览器窗口访问 HTTPS 站点。窗口位置和大小保存在本机。外链可能联系第三方。
- 查看物品或按价值排序时，应用按模式从 json.tarkov.dev 请求公开跳蚤行情和物品表，在本机提取商人最高收购价。应用仅缓存行情、获取时间与上游校验标签。行情请求不发送搜索词、物品清单或存档。
- 这些请求会向服务提供方暴露 IP 地址、请求的资源或查询词等常规网络信息。应用不会随此类请求上传本地日志、截图、本人位置或进度。
- 反馈由你主动提交。启用在线反馈时，标题、正文、选填联系方式、勾选的上下文和附件可经反馈服务发布为公开 GitHub Issue。请勿提交个人信息、密钥或敏感图像。删除本地副本不会删除已公开内容。
- 在设置中可修改路径，在角色页可重置手动进度。移除本机数据前请退出应用、备份需要保留的文件，并检查 NorthlineData、浏览器本地存储及单独导出的文件。原始游戏日志和截图由游戏管理。

## English

Northline runs locally. It has no account requirement, account tracking, usage telemetry or automatic crash reporting. Progress, pins, preferences, caches and manually recorded performance traces stay local. Review exported files for coordinates and device details before sharing.

Within the access you grant on your system, the desktop app automatically discovers readable game folders or uses directories you select. It reads plain-text game logs for raid state, mode and quest progress. Screenshot position starts automatically when a screenshot folder is available on desktop. Toggle it in View. Your choice stays on this device and is excluded from sync codes. The web app starts positioning only after you grant folder access. A one-time import does not watch for changes. When enabled during a raid, the main map reads coordinates and heading from screenshot filenames and checks timestamps without reading pixels. Turning it off stops polling. New positions are not saved in raid history. Northline does not read game memory or modify game files.

Viewing items or sorting by value requests public flea prices and item lists by mode from json.tarkov.dev. The app extracts the best trader offers locally and caches only quotes, retrieval times and server validators. Price requests contain no searches, inventory or save data.

Configured installed and portable editions can check for updates at startup or on request. The external-data edition requests signed manifests and missing files from the project CDN (dl.imsjj.xyz), requiring a connection on first use. Maps and public icons load on demand. Opening task details or expanding a map guide requests the article and illustrations from Escape from Tarkov Wiki and its image host. Local copies are refreshed after seven days and can be used offline for up to 30 days. When you follow a reference link, a separate desktop browser window visits the HTTPS site. Its size and position are saved locally. External links can contact other services. Providers receive normal request information including IP address, requested paths or search terms. These requests do not upload personal logs, screenshots, positions or progress.

Feedback is voluntary. When online feedback is configured, submitted text, optional contact details, selected context and attachments can become public GitHub Issues. Exclude sensitive details. Deleting local files does not remove public posts.

You can change paths in Settings and reset manual progress on the character page. Quit the app and back up wanted files before removing local data. Check NorthlineData, browser storage and separate exports. Original game logs and screenshots remain under the game's control.

## 服务与隐私链接 / Services and privacy links

[GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) |
[Cloudflare](https://www.cloudflare.com/privacypolicy/) |
[Microsoft WebView2](https://privacy.microsoft.com/privacystatement) |
[Fandom](https://www.fandom.com/privacy-policy) |
[tarkov.dev](https://tarkov.dev/) |
[项目反馈 / Project issues](https://github.com/RoB8080/northline-tarkov/issues)
