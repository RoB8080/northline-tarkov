# Windows 发布

## Code signing policy

[Windows 代码签名政策](README.en.md#code-signing-policy) | [隐私政策](PRIVACY.md)

推送 `vX.Y.Z` 标签只触发纯程序壳签名和草稿流程。未获批时请手动运行无签名预演。以下 CDN 与更新清单流程另行管理。

## 旧版 CDN 发布

1. 把应用工程放到准备发布的 GitHub 仓库。提交 package-lock.json、src-tauri/Cargo.lock、public、maps/manifest.json、maps/tasks.json、maps/raid-minutes.json、各地图 JSON、BIN 和 WebP 文件。不要提交个人进度、游戏日志、开发机临时文件、安装密钥或截图。确认有权再分发地图和图标，保留原作者及许可说明。
2. 核对 src-tauri/tauri.conf.json 内的 identifier、产品名与更新公钥，已分发客户端依赖原公钥验签。用 npm run icons 从 public/logo.svg 更新图标。
3. 按 [Tauri 更新签名说明](https://v2.tauri.app/plugin/updater/) 保管并备份签名材料。仅在仓库 Actions Secrets 配置 TAURI_SIGNING_PRIVATE_KEY 和 TAURI_SIGNING_PRIVATE_KEY_PASSWORD。不要提交密钥。安装包更新签名与 Windows Authenticode 代码签名是两套机制。
4. 配置 R2_ENDPOINT、R2_BUCKET 和对应的 R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY。旧版发布必须在对应标签上手动运行 Legacy CDN release 并勾选 publish，操作会直接公开，严禁复用 SignPath 草稿标签。工作流在临时 checkout 写入标签版本，生成同一份瘦版 NSIS 与签名，发布 GitHub 镜像和稳定版后同步 R2。手动运行默认只预演。

## 本地与 CI

本地设置 TAURI_SIGNING_PRIVATE_KEY_PATH 指向仓外私钥后运行 npm run export:cdn。默认源为 https://dl.imsjj.xyz，安装版启动时检查 /updater/latest.json，GitHub Releases 提供后备清单。根目录 latest.json 仅用于地图分发与回滚。更新清单中签名覆盖安装包和版本。回滚用于阻止继续升级，已升级用户需要手动安装旧版。

独立 EXE 要求系统已有 WebView2。安装版支持一键 NSIS 更新。便携版禁用自动更新，请手动替换或迁移到安装版。latest.json 内签名用于校验下载的安装包，清单文件本身没有独立签名。正式发布前用相邻两个版本验证首次安装、快捷方式、保留用户数据、在线检查、签名校验失败和升级。

## 可选本机数据
桌面端可通过环境变量 NORTHLINE_PROGRESS_FILE 指定只读任务快照，默认读取程序旁 NorthlineData/task_progress_from_logs.json。Web 开发服务器使用 NORTHLINE_LOG_DIRS 指定日志目录，多个目录用分号分隔。请勿将个人进度、日志或截图上传到仓库。
