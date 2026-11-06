#!/usr/bin/env bash
set -euo pipefail
# 复用格式自身的本地能力检查，保持缺项和成功的真实退出状态，不自动安装。
task_plugin_root="$(cd "$(dirname "$0")/../.." && pwd)"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' '缺少本地 Node，无法执行办公依赖检查；请从离线介质准备。' >&2
  exit 127
fi
exec node "$task_plugin_root/scripts/check-offline-env.mjs"
