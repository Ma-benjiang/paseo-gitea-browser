# Paseo Gitea Browser

基于 [orca-gitea-browser](https://github.com/Ma-benjiang/orca-gitea-browser) 的功能与配色（布局参考 [Orca](https://github.com/stablyai/orca)），使用 React Native 和 `@getpaseo/plugin` 完整重写的跨平台 Paseo 插件，支持桌面端、Web、iOS 与 Android。

> 非官方插件，与 Gitea 及 Paseo 官方无隶属关系。

## 功能

- **完整任务视图**：Pull requests、Issues、只读 Project boards，支持 `is:pr is:open author:@me review-requested:@me label:... repo:...` 查询语法、筛选弹窗、分页、宽屏表格与窄屏卡片自适应。
- **详情与写操作**：Conversation（Paseo 原生 Markdown 渲染、Review 状态与行内评论路径）与 Checks（外链跳转），支持 Comment、Review、Merge / Auto merge、Close / Reopen、新建 Issue 及编辑 Reviewers / Assignees / Labels。
- **原生启动 Agent**：通过 Paseo SDK 在任意在线宿主机上选择现有工作区或新建 Git Worktree，自动发现可用 Provider/Model，写入 `gitea.*` 元数据并跳转至新启动的 Agent 对话。
- **Paseo 原生集成**：
  - 左侧栏入口、独立 Screen、Workspace / Explorer 面板（最小宽度 360px）与 Settings 页面
  - Composer 附件源（附加 Gitea PR / Issue 快照）
  - 工作区行徽章（`WorkspaceRowBadge`）与输入框上方胶囊（`ComposerPill`）
  - `/gitea [搜索词 | owner/repo#编号]` 斜杠命令
  - 快捷键与命令面板：`Mod+Alt+G` 打开任务页，`Mod+F` 在列表内聚焦搜索
  - 内置主题：`Gitea Light` 与 `Gitea Dark`（Settings → Appearance）

## 安全

- Token 仅从宿主机 `tea` CLI 配置（如 `~/Library/Application Support/tea/config.yml`）或环境变量（`GITEA_TOKEN_<HOST>`、`GITEA_URL` + `GITEA_TOKEN`）只读自动发现，无需手动输入，不另行落盘保存，不返回前端、不写日志。
- 在工作区面板打开时，自动解析当前工作区的 `git remote` 并匹配对应 Gitea 仓库。
- 仅接受 `https://`，严格 TLS 校验并额外信任操作系统证书库，不跟随重定向。
- 头像代理仅允许与 Gitea 服务器同源的地址，且不携带 token。

## 开发与验证

```bash
npm run typecheck
npm test
paseo plugin install github:Ma-benjiang/paseo-gitea-browser
# 或从本地目录安装开发：
paseo plugin install /absolute/path/to/paseo-gitea-browser
paseo plugin reload gitea-browser
paseo plugin ls
paseo plugin logs gitea-browser
```

主题配色与标志来自 [Gitea](https://github.com/go-gitea/gitea)（MIT），图标使用 Lucide（ISC）。许可信息见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
