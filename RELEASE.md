# Windows 发布

## 第一次发版

1. 把应用工程放到准备发布的 GitHub 仓库。提交 package-lock.json、src-tauri/Cargo.lock、public、maps/manifest.json、maps/tasks.json、maps/raid-minutes.json、各地图 JSON、BIN 和 WebP 文件。不要提交个人进度、游戏日志、开发机临时文件、安装密钥或截图。确认有权再分发地图和图标，保留原作者及许可说明。
2. 在 GitHub Actions Variables 设置 PRODUCT_NAME（可选）和 TAURI_UPDATER_PUBKEY（Tauri 生成的公钥文件内容）。品牌图标源为 public/logo.svg，更新后运行 npm run icons 并提交生成的图标。工作流自动读取当前仓库名称、标签版本、图标和产品名。首次正式发布前确认 src-tauri/tauri.conf.json 的 identifier，发布后保持稳定。
3. 按 [Tauri 更新签名说明](https://v2.tauri.app/plugin/updater/) 保管并备份签名材料。仅在仓库 Actions Secrets 配置 TAURI_SIGNING_PRIVATE_KEY 和 TAURI_SIGNING_PRIVATE_KEY_PASSWORD。不要提交密钥。安装包更新签名与 Windows Authenticode 代码签名是两套机制。
4. 推送 vX.Y.Z 形式的稳定版本标签。Windows 工作流先生成草稿，检查安装包、便携二进制和 latest.json 中 windows-x86_64 的下载地址、版本、签名字段，保留草稿，人工验收后再发布。请使用无需认证即可下载 Release 资产的仓库。发布模板不支持私有仓库令牌。

## 本地与 CI

本机保持占位配置，未配置时不发起网络检查。CI 只改临时 checkout，使用 scripts/release-config.mjs 写入最终发行参数。默认当前用户安装，提供简体中文与英文向导，桌面和开始菜单快捷方式沿用 NSIS 安装上下文。更新与 /NS 安装保留快捷方式偏好。

独立 EXE 要求系统已有 WebView2。安装更新使用 NSIS，会启动安装程序，不保证原地覆盖任意位置的便携副本。latest.json 内签名用于校验下载的安装包，清单文件本身没有独立签名。正式发布前用相邻两个版本验证首次安装、快捷方式、保留用户数据、在线检查、签名校验失败和升级。

## 可选本机数据
桌面端可通过环境变量 NORTHLINE_PROGRESS_FILE 指定只读任务快照，默认读取程序旁 NorthlineData/task_progress_from_logs.json。Web 开发服务器使用 NORTHLINE_LOG_DIRS 指定日志目录，多个目录用分号分隔。请勿将个人进度、日志或截图上传到仓库。
