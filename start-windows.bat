@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [拾墨] 未找到 Node.js。请先安装 Node.js 22 或兼容版本：https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo [拾墨] 首次运行，正在安装依赖…
  call npm install
  if errorlevel 1 (
    echo [拾墨] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

echo [拾墨] 正在启动，浏览器将自动打开 http://127.0.0.1:5173
echo [拾墨] 关闭此窗口即可停止本地服务。
call npm run dev -- --host 127.0.0.1 --port 5173 --open
pause
