# Northline 地图分发与恢复

## 构建与验收

全量离线版沿用 `npm run build` 与 `cargo build --manifest-path src-tauri/Cargo.toml --locked --offline --release --features custom-protocol`。瘦版用 `npm run export:cdn`，可在命令末尾追加 `-- <输出目录>`。脚本在独立目录构建 `custom-protocol,slim-maps`，校验内嵌资源、空进度与可执行文件大小。未指定目录时输出到 `.local/cdn`。建议每次导出到新目录，旧文件不会自动从本地输出目录清除。

在导出后运行 `npm run test:cdn`，也可追加 `-- <输出目录>`。测试使用独立缓存和本机随机回环端口，检查截断后真实续传、退避、暂停、全图下载、切换失败保留旧版、导入和清理。`NORTHLINE_SLIM_TARGET` 可指定独立编译目录。`npm test` 覆盖分发、模拟存储桶、回滚与垃圾清理。

## 客户端

- `NORTHLINE_CDN_BASE` 为不带凭据、查询参数或片段的公开 HTTPS 根地址，不附加 packs。支持编译时指定和进程环境覆盖，HTTP 只允许本机回环。无地址不会盲连。设置 `NORTHLINE_OFFLINE=1` 禁止地图联网。不配置 CDN 时，可从设置导入离线包。
- 读取依次使用开发目录 `NORTHLINE_MAPS_DIR`、程序旁 `maps/`、用户缓存 `%LOCALAPPDATA%\Northline\maps`。请提供完整的开发或便携目录，避免混放不同版本的文件。设置页只能删除用户缓存。
- `packs/manifest.json` 使用 schema 2。version 为内容摘要前 20 位，maps 按组记录 keys 和 files，各文件包含 name、bytes、sha256，navigation 为匹配的 NNV1 索引。14 组覆盖 16 个入口。升级不能改变客户端编译时认可的文件名与分组，结构变化需发布新客户端。
- “检查清单更新”仅记录新清单和检查时间。手动更新会复用已通过校验的相同文件。缺图首次下载默认使用客户端配套清单，检查后使用查到的清单。旧包超出保留期时，先检查更新。
- 下载最多同时两路，工作目录中的 `.part` 与 `.part.json` 保留续传位置。断流后按 0.5、1.5、3 秒重试。强 ETag 可用于 If-Range。服务端忽略 Range 或区间失配时重新下载，发布前再校验整组。使用独立目录和原子指针切换，成功后才回收旧文件。暂停或取消保留已有字节，清除断点或清理历史会删除未完成的工作副本。
- “导入本地包”接受单图或全量平铺 ZIP，以及带 manifest.json 的地图目录。直接导入项目的原始 maps 目录时，用内嵌清单验证。拒绝嵌套路径、符号链接、不明成员、缺件和哈希不符的包。导入文件不可执行，清单哈希仅校验一致性，请只使用可信来源。整包导入在所有数据校验后按单图发布。
- 公开恢复页固定在下载站根目录 `/index.html`，设置与便携包说明均有入口。手动清理只涉及地图缓存，不要删除 NorthlineData 或进度目录。

## 发布与回滚

分发脚本本身不会启动桌面应用。通过 GitHub Actions 的 `release-cdn.yml` 推送 v 开头标签或手动触发。手动默认仅预演。设置仓库变量 NORTHLINE_CDN_BASE、R2_ENDPOINT、R2_BUCKET，按需提供 NORTHLINE_RELEASE_NOTES。R2_ACCESS_KEY_ID 与 R2_SECRET_ACCESS_KEY 仅通过 GitHub Secrets 或受控环境注入，不随客户端分发。限制写权限至专用存储桶。不要并发运行本地发布和工作流。

1. `node scripts/r2-sync.mjs sync <输出目录> --dry-run` 预演。未设置 R2_ENDPOINT 时对空桶全离线模拟，已配置时只读比对。
2. 正式上传前先发布 GitHub 镜像。工作流以独立的 `cdn-<release>` 标签发布，避免覆盖签名更新器的最新版本。使用该镜像时，全量组合 ZIP 由 GitHub 提供，R2 仅存逐文件 blob 和单图归档。独立部署且未指定 GitHub Releases 时，组合 ZIP 也上传至 R2。
3. `node scripts/r2-sync.mjs sync <输出目录>` 按内容上传 `packs/blobs/<sha256>` 和 `packs/archives/<sha256>.zip`，保留原始字节，不给已压缩的导航数据加 Content-Encoding。哈希对象与版本目录不可变。根清单、哈希表、静态页和 latest.json 需回源校验。latest.json 最后写入。成功后仅清理已识别且当前与上一版均不引用的对象。
4. `node scripts/r2-sync.mjs rollback --dry-run` 预演，去掉 dry-run 后互换当前和上一版，并重建首页、清单、校验表。单独回收可用 `node scripts/r2-sync.mjs gc --dry-run`。首次发布无上一版。公开指针分多次写入，如途中断线，重跑同一发布即可修复。
