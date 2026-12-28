@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1 || (
  echo 请安装 Node.js 22 或更新版本。只在本机看视频，可回到成品根目录打开「看台.html」。
  pause
  exit /b 1
)
node.exe start-arena.mjs %*
if errorlevel 1 pause
popd
endlocal
