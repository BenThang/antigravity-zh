# Antigravity 个人抗更新汉化项目 (`antigravity-zh`)

专为 macOS 版 Antigravity 客户端设计的**外置词库 + 运行时 DOM 注入 + 更新自动重挂 + 多版本 Diff 同步**汉化方案。

## 一键安装（macOS & Windows）

### macOS（在终端中运行）

```bash
curl -fsSL https://raw.githubusercontent.com/BenThang/antigravity-zh/main/install.sh | bash
```

### Windows（在 PowerShell 中运行，无需提前装 Git）

```powershell
irm https://raw.githubusercontent.com/BenThang/antigravity-zh/main/install.ps1 | iex
```

### 方式二：克隆后本地安装

```bash
git clone https://github.com/BenThang/antigravity-zh.git
cd antigravity-zh
./install.sh        # macOS
# .\install.ps1     # Windows PowerShell
```

安装完成后，重启 Antigravity 客户端即可生效。

---

## 核心特点

1. **词库与引擎完全外置**：所有翻译词典和脚本都保存在本地项目目录中，客户端自动更新不会丢失词库。
2. **不改二进制主服务**：不修改 `bin/language_server`，仅在 `app.asar` 的 `dist/main.js` 头部注入 1 行极简 Loader，跨版本兼容性极强。
3. **双层汉化**：
   - **Web UI 层**：通过 `MutationObserver` + `TreeWalker` 实时翻译本地 Hub 界面（自动跳过代码块、终端、编辑器和聊天正文，仅作用于本地 `127.0.0.1` / `localhost` 窗口）。
   - **原生菜单层**：Hook `Menu.buildFromTemplate` 与 `Menu.setApplicationMenu`，同步汉化 macOS 顶部菜单栏与右键菜单。
4. **多版本词库与 Diff 同步**：内置 `meta.appVersion` 版本标记与 `dict/versions/<version>/` 归档目录，运行时自动按客户端版本号匹配词库；可通过 `npm run sync` 对比不同版本词库差异并同步。
5. **未翻译词条自动采集**：开启 `collectMissing: true` 后，使用过程中遇到的未翻译文本会自动去重写入 `dict/missing.json`。
6. **更新自动重挂**：通过 macOS `launchd` 监听 `app.asar` 变化，客户端更新后后台自动重新注入 Loader。
7. **macOS 自更新与菜单接管**：由于修改 `app.asar` 并本地 ad-hoc 重签会使官方 Squirrel.Mac 自动更新校验失败，macOS 下已接管菜单栏 `Check for Updates`（检查更新），也可在终端运行 `npm run update`。更新流程会校验官方清单 SHA-512 与 Google LLC Developer ID 签名，替换应用并自动重新打补丁（若 `/Applications/Antigravity.app` 需要权限会弹出原生管理员密码框）。

## 常用维护命令

```bash
# 查看当前检测到的客户端版本、补丁状态与词库统计
npm run status

# 手动重新打补丁（会自动备份原版 app.asar 并重签名）
npm run patch

# macOS：检查并安装官方更新（校验官方签名并自动重新汉化）
npm run update
npm run update -- --check

# 版本识别、Diff 对比与快照同步
npm run sync
npm run sync -- --snapshot

# 卸载更新监听并还原官方原版
./uninstall.sh
```

- **扩展词库**：直接编辑 `dict/ui.json` 或 `dict/menu.json`（修改 `dict/ui.json` 后无需重新运行 `npm run patch`，菜单栏点击 `视图 -> 重新加载` 即生效）。
