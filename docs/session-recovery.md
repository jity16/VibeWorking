# Backup and recovery · 备份与恢复

## 先备份

在桌面版的「设置」里导出 JSON 备份。文件可能含有任务、提示词、项目路径、执行结果和事件内容。请存放在私密位置，不要附到 GitHub Issue 中。

- 本地数据库位于 `~/Library/Application Support/Vibe Working/vibe-working.sqlite3`。
- 备份不包含钥匙串中的代理密钥。恢复后如需优化提示词，请重新配置密钥。
- 历史记录从各 CLI 自己的文件读取。备份只保留关联信息，不打包原始会话文件、项目代码、终端进程或登录凭据。
- 导入要求目标工作库为空，文件不超过 64 MiB。当前格式为 v5，支持读取 v2 至 v5。只导入来源可信的备份。

## 重启之后

应用启动时将无法重新验证的活动状态标记为未知。恢复备份会清除旧终端绑定，并取消尚未执行的重试。请先在工作台或原始终端中检查任务是否仍在运行，避免重复提交。

如果恢复后的工作区路径已变化，打开项目旁的「工作区」，重新选择本机目录。手动桌面标签不会恢复 macOS 窗口位置。

## English summary

Export JSON in Settings and store it privately. The export may contain private text and paths even though the configured proxy key is excluded. It does not include provider transcript files, credentials, source trees or running processes. Import requires an empty workspace and a trusted v2–v5 file up to 64 MiB. Review the paths, reconnect credentials, and check the original terminal before retrying work.
