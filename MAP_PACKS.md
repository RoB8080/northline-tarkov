# Northline 地图分发

## 两种构建

- 离线单文件沿用 `npm run build` 和 `cargo build --manifest-path src-tauri/Cargo.toml --locked --offline --release --features custom-protocol`。全量版不需要配置地图服务。
- Windows 瘦版使用 `npm run export:cdn`。命令先构建 Vite，再从空目录生成精简资源，启用 `slim-maps`，隔离 Cargo 输出，校验链接进 EXE 的资源，最后写入 `.local/cdn/`。可用 `npm run export:cdn -- <输出目录>` 指向专用目录。不要与正式版程序共用目标目录。

公开下载根地址使用 `NORTHLINE_CDN_BASE`，可在导出时设置，也可在运行时覆盖。只填不含凭据、查询串或片段的公开 HTTPS 根地址，不附加 packs。HTTP 仅限本机回环联调。未配置时不会联网尝试下载。设置 `NORTHLINE_OFFLINE=1` 可强制关闭地图下载，不影响已有本地地图。

## 目录与校验

- `packs/manifest.json` 包含 schema、version、maps。每个地图包的 keys 列出入口，files 列出文件名 name、原始 bytes 与 sha256。工厂日夜、中心区普通与 21+ 分别共用一套包。
- `packs/<version>/<name>` 按原始字节提供。尤其不要把导航 .gz 设置成 HTTP Content-Encoding gzip。按版本目录可长缓存，主清单应禁用缓存。先上传版本目录再发布清单。瘦版固定配套清单，更新地图需要同步发布配套 EXE。清单不匹配时客户端拒绝下载，已校验缓存仍可离线读取。
- `releases/Northline.exe`、`releases/Northline-win64.zip` 和根目录 `SHA256SUMS` 供分发。只同步清单列出的文件和清单本身。脚本不访问云账户，不上传文件。

读取优先级为开发覆盖目录 `NORTHLINE_MAPS_DIR`、程序旁的 `maps`、用户缓存 `%LOCALAPPDATA%\Northline\maps`，兼容旧版 maps-override 与内嵌回退。开发目录可放本地自编数据，便携版将配套版本目录内文件直接放在程序旁的 maps 下。删除按钮仅操作用户缓存。缓存按文件校验和原子替换，取消时保留已经完成的文件，重试仅补缺失或损坏的文件。离线任务索引与空进度模板保留在 EXE。

## 本地验证

在导出后运行 `npm run test:cdn`。测试服务只监听本机随机端口，使用独立临时目录，模拟请求中断、取消、校验失败、切图与复用、下载全部、便携离线和删除重下。通过 `NORTHLINE_SLIM_TARGET` 可指定独立的构建缓存目录。测试不需要真实 CDN、密钥或正在运行的桌面客户端。
