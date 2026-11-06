#!/usr/bin/env bash
set -euo pipefail
task_plugin_root="$(cd "$(dirname "$0")/../../.." && pwd)"
exec node "$task_plugin_root/scripts/check-offline-env.mjs"
