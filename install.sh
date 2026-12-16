#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/BenThang/antigravity-zh.git"
DEFAULT_DIR="${HOME}/.antigravity-zh"

if [ -f "./package.json" ] && grep -q '"name": "antigravity-zh"' "./package.json"; then
  TARGET_DIR="$(pwd)"
else
  TARGET_DIR="${ANTIGRAVITY_ZH_DIR:-$DEFAULT_DIR}"
  if [ -d "$TARGET_DIR/.git" ]; then
    echo "[antigravity-zh] 正在更新本地仓库: $TARGET_DIR"
    git -C "$TARGET_DIR" pull --ff-only
  else
    echo "[antigravity-zh] 正在克隆仓库到: $TARGET_DIR"
    git clone --depth 1 "$REPO_URL" "$TARGET_DIR"
  fi
  cd "$TARGET_DIR"
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[antigravity-zh] 错误: 未检测到 Node.js / npm，请先安装 Node.js (https://nodejs.org/)。"
  exit 1
fi

echo "[antigravity-zh] 正在安装依赖..."
npm install --no-audit --no-fund

echo "[antigravity-zh] 正在打入汉化补丁并签名..."
npm run patch

echo "[antigravity-zh] 正在安装更新自动监听 (launchd)..."
npm run watch:install

echo ""
echo "[antigravity-zh] 全部安装完成！请重启 Antigravity 客户端 (Cmd + Q 后重新打开) 生效。"
