#!/bin/zsh
set -eu
workshop="${0:A:h}"
export PYTHONDONTWRITEBYTECODE=1
# Preserve the caller's current directory for relative .blend paths.
try_blender_python() {
  local interpreter="$1"
  shift
  if [[ -x "$interpreter" ]] && "$interpreter" -B -c 'import importlib.util, sys; sys.exit(importlib.util.find_spec("bpy") is None)' 2>/dev/null; then
    exec "$interpreter" -B "$workshop/sync.py" "$@"
  fi
}
try_blender_python "$workshop/../.venv/bin/python" "$@"
for app in "$HOME/Applications/Blender.app" /Applications/Blender.app; do
  exe="$app/Contents/MacOS/Blender"
  if [[ -x "$exe" ]]; then
    exec "$exe" --background --factory-startup --disable-autoexec --python-exit-code 1 -P "$workshop/sync.py" -- "$@"
  fi
done
try_blender_python "$workshop/../../../Blender/.venv/bin/python" "$@"
print '请安装 Blender 5.3 或在已安装 bpy 的 Python 环境中运行 blender/sync.py。'
exit 1
