#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "[antigravity-zh] 正在卸载更新自动监听..."
npm run watch:uninstall || true

echo "[antigravity-zh] 正在还原官方原版 app.asar..."
npm run restore

echo "[antigravity-zh] 已还原完成，请重启 Antigravity 客户端。"
