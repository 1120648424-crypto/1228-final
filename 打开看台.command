#!/bin/zsh
set -eu
cd "${0:A:h}" || exit 1
for node_bin in "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node /opt/homebrew/opt/node@24/bin/node /Applications/ChatGPT.app/Contents/Resources/node; do
  if [[ -x "$node_bin" ]] && "$node_bin" -p 'Number(process.versions.node.split(".")[0])>=22' | /usr/bin/grep -qx true; then
    exec "$node_bin" start-arena.mjs "$@"
  fi
done
print '请安装 Node.js 22 或更新版本。只在本机看视频，可回到成品根目录打开「看台.html」。'
read -r '?按回车退出'
exit 1
