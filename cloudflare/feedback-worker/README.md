# Northline 反馈服务

单文件 Worker 只接收 POST /api/feedback 和预检。客户端没有 GitHub 凭据。**标题、正文、选填联系方式、勾选的上下文和图片均会公开。** 未配置时只提供复制和手动提交。

## 两分钟创建 GitHub App

1. 在 GitHub 的 Developer settings → GitHub Apps 创建 App，填写名称和主页，关闭 Webhook。只授予 Repository permissions → Issues 读写及默认 Metadata 读取。将安装范围限制到自己的账户。
2. 安装到客户端 updater 配置对应的单一仓库。开启 Issues，预建 user-feedback、map-bug、bug、enhancement 标签。记录 App ID 和安装页面 URL 末尾的 Installation ID。
3. 在受控环境生成私钥。若下载的是 PKCS#1，用 OpenSSL 的 pkcs8 -topk8 -nocrypt 转成未加密 PKCS#8 PEM，输出通过管道直接交给密钥管理器。不得写入项目、聊天、前端、日志或普通变量文件。
4. 用 Cloudflare 的加密 Secrets 配置 GITHUB_APP_ID、GITHUB_APP_INSTALLATION_ID、GITHUB_APP_PRIVATE_KEY。每次请求按 [GitHub App JWT 规范](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/obtaining-a-json-web-token-jwt-for-a-github-app) 签发短时 RS256 JWT 并换取限定单仓 Issues 写权限的安装令牌。只有三个 App 参数均未设置时才接受 GITHUB_TOKEN 作为备用，使用限定单仓且有期限的细粒度令牌。

## 部署与保留

- 将 wrangler.toml.example 复制到仓库外，调整 main 为 worker.mjs 的真实路径、GITHUB_REPOSITORY 为 owner/repo，并配置自己的 HTTPS 路由 /api/feedback。使用 Wrangler deploy --config 指定此配置。保留 LIMITS 绑定与 [SQLite Durable Object](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) 迁移。先完成设置再开放路由。
- ALLOWED_ORIGINS 是逗号分隔的精确来源，Windows 客户端使用 http://tauri.localhost。仅开发时按需追加 http://127.0.0.1:5179。CORS 不能鉴别非浏览器调用者。默认每个来源 IP 每滚动小时允许 5 次提交尝试，限流按 Cloudflare 提供的地址摘要分桶，空闲一小时清理。生产可另加边缘请求速率与费用上限。禁用请求体日志。
- 可选截图使用独立 R2 存储桶，启用 SCREENSHOTS 绑定，设置 [vars] 下的 SCREENSHOT_BASE 为该桶只读公开域名的 HTTPS 根地址。在 R2 Settings → Object lifecycle rules 中添加前缀 feedback/，设置 30 天后删除对象，参见 [R2 生命周期](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)。到期后 Issue 图片链接可能失效，第三方缓存或下载副本不会同步删除。无桶时带图请求返回 422，移除图片可继续。
- 配置 NORTHLINE_FEEDBACK_ENDPOINT 为完整 HTTPS 地址，或设置 NORTHLINE_CDN_BASE 以附加 /api/feedback。网页在启动 Vite 或构建时读取，桌面端支持运行时覆盖。显式离线可设 NORTHLINE_OFFLINE=1。不要把凭据拼入 URL。
- 请求 JSON 含 category、title、description、contact、context、空字符串 website 和可选 screenshot。文本对象按 UTF-8 JSON 计不超过 4096 字节，图片为 WebP data URL，解码不超过 500000 字节。成功返回 201 和 number、url。未确认提交时先检查仓库以免重复。

## 本地验证

项目根目录运行 `node --test tests/feedback.mjs`。测试只使用本机回环、临时内存密钥与模拟存储。在隔离的 127.0.0.1 Vite 开发页中，可将 sessionStorage 的 northline.feedback.mock 设为 1 并拦截 /__feedback-test 测试响应。测试结束移除此项。正式包不含此钩子。
