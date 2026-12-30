# 外置资源池 v1

在 Windows 构建机设置 NORTHLINE_STORE_KEY，指向仓库外单独保管的 Ed25519 PKCS#8 PEM 私钥。程序只编入对应的公钥。安装包继续用既有的 Tauri 更新签名配置，两个信任域分离。保持同一发布公钥，换钥需先升级客户端。

- npm run export:store -- starter 预装数据与 11 图，不含终点站、实验室和迷宫。
- npm run export:store -- full 预装数据与 14 图。
- npm run export:store -- thin 仅带签名索引，首次启动联网下载数据，打开地图再下载相应图包。
- npm run export:store -- feed 仅生成资源，独立更新地图或游戏数据时无需重新构建客户端。

输出目录 .local/store-<preset> 必须为空。前三种均用同一 iso-store 功能构建，预装方案只影响外置文件和封装。便携包请完整解压至可写目录。NSIS 使用 currentUser。旧版客户端仍使用原 export:cdn 和 /packs/ schema 2。新通道需先部署 cdn/data/v1/blobs 下缺失的对象，再发布 cdn/data/v1/manifest.json。托管原始字节，不附加 Content-Encoding。不要把安装目录、签名密钥或用户进度发布到资源通道。

## 数据格式与恢复

清单按 data 与 14 个地图 ID 分组。各组独立签署 UTF-8 payload 原文，signature 为 Ed25519 签名的 Base64。payload 含 schema、id、keys、generation 和 files。generation 为有序文件描述数组的 SHA-256，每个描述包含 name、bytes 和 sha256。JSON 以 gzip 存储，其余文件保留原始格式。哈希与字节数针对传输字节。保留服务端旧版本对象供旧代修复。

安装器只写 NorthlineData/store/seed.json 和 blobs/<sha256>，不会替换用户进度。运行时 state.json 保存已校验的候选清单与独立生效的签名分组。下载阶段保留旧代，允许变更文件及续传片段短时并存。完整验证后原子发布并按全部生效引用回收旧内容。缺失或损坏的数据在启动时修复，地图在进入时修复。NORTHLINE_MAPS_DIR 指向的开发资源优先。用户目录须可写。

设置页检查游戏数据后，点击更新会刷新两个 WebView 的数据缓存。地图单独检查与更新。新通道不接受未签名的旧地图 ZIP。旧通道不受影响。

## 隔离验证

npm run test:store 构建纯程序前端并在 .local 内生成临时测试池和一次性内存测试密钥，使用 127.0.0.1 随机端口调用 Rust 实际传输、签名、读取、发布与回收代码。无需生产密钥或运行桌面应用。
