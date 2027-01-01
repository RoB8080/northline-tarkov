# Northline 开源签名申请与发布核对清单

签名范围为 Windows x64 外置资源版应用和 NSIS 安装器。申请通过并实际完成签名前，请勿将下载标为已获基金会签名。Tauri 更新签名与地图公钥各自独立，不能证明 Windows 发布者身份。

## 申请前

- [ ] 对照 [SignPath Foundation 条款](https://signpath.org/terms) 核实维护状态、公开源代码、OSI 许可证、依赖及第三方素材授权。解释外置地图与资源的来源、下载和验证方式，向基金会确认适用范围。签名流程只接收本仓库从源码构建的程序。
- [ ] 确认拟签名形态已有可公开下载的历史版本，提供 EXE 与 NSIS 链接。若旧版形态不同，先向基金会确认。检查下载页的功能、网络访问、安装与卸载说明及[隐私政策](../PRIVACY.md)。
- [ ] 核实[中文](../README.md)与[英文](../README.en.md#code-signing-policy)页面中作者、贡献审查人、手动审批人及基金会致谢。每位成员在 GitHub 和 SignPath 启用 MFA。保护主分支和发布标签，限制工作流修改权限。
- [ ] 经仓库负责人同意后公开经过评审的源码、[构建工作流](../.github/workflows/release-signpath.yml)与政策。准备项目地址、许可证、下载页、构建记录、隐私和签名政策链接，在[申请页](https://signpath.org/apply)提交。提交前确认链接在未登录时也可访问。

## 获批与配置

根据 [GitHub 集成说明](https://docs.signpath.io/trusted-build-systems/github) 授权 SignPath GitHub App 访问指定仓库，绑定可信构建来源。仅允许指定工作流在 GitHub 托管的 Windows runner 上从受审查的分支或标签提交。机器人只能申请，审批人逐件批准。配置两条制品规则，各自只签 GitHub Artifact ZIP 根目录中指定的一个 PE 文件。在 SignPath 端强制产品名为 Northline、同次构建版本一致，禁止签署第三方程序。

在 Settings → Secrets and variables → Actions 中逐项配置，值来自对应的组织与项目。不要把令牌、私钥或真实配置写入代码。

| 类型 | 键名 | 值 |
| --- | --- | --- |
| Secret | `SIGNPATH_API_TOKEN` | 提交请求的 CI 账户令牌 |
| Secret | `SIGNPATH_ORG_ID` | 组织 ID |
| Variable 或同名 Secret | `SIGNPATH_PROJECT_SLUG` | 项目标识 |
| Variable 或同名 Secret | `SIGNPATH_SIGNING_POLICY_SLUG` | 要求手动批准的签名策略标识 |
| Variable | `SIGNPATH_APP_CONFIG_SLUG` | 只允许 `northline.exe` 的制品配置标识 |
| Variable | `SIGNPATH_INSTALLER_CONFIG_SLUG` | 只允许 `Northline-Setup.exe` 的制品配置标识 |
| Variable | `NORTHLINE_STORE_PUBLIC_KEY` | 外置资源清单使用的 32 字节 Ed25519 公钥，经标准 Base64 编码 |

同名 Secret 优先，建议只配置一处。此工作流不需要 Tauri 更新私钥或 CDN 写入权限。

## 验证与草稿

1. 在 Actions 选择 Windows shell / SignPath，指定 main，保持 `sign_with_signpath` 关闭。检查构建日志和未签名制品。缺少资源公钥时仅能预演构建，无法验证外置数据。
2. 配置完成后，在 main 手动勾选签名演练。审批前逐次核验仓库、提交、工作流、构建来源及制品。先审程序，再审包含该签名程序的安装器。每次等待审批上限一小时。主分支运行只保存 Actions 制品。
3. 发布前另行授权。推送新的 `vX.Y.Z` 标签会自动请求签名，也可在该标签手动选择签名。两次验签、产品版本与 SHA-256 校验成功后仅创建 **Draft Release**，已有同名发布或草稿时停止。不得在同一标签运行旧版发布流程。
4. 人工核对 `northline.exe`、`Northline-Setup.exe` 与 `SHA256SUMS.txt`，用 `Get-AuthenticodeSignature` 检查两个 PE 状态为 Valid 且发布者为 SignPath Foundation。检查首次启动、资源加载、卸载及隐私说明后另行决定是否公开。
