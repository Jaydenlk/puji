@echo off
chcp 65001 >nul
setlocal
rem 噗叽捏捏 SoulSqueeze - Windows 双击启动
rem 用 Python 起本地静态服务器并自动开浏览器（摄像头手势需 localhost 安全上下文，不能直接双击 html）
set "PORT=8000"
set "DIR=%~dp0soulsqueeze"

set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY ( where py >nul 2>nul && set "PY=py" )
if not defined PY (
  echo [puji] 没找到 Python 3，请先安装： https://www.python.org/
  echo.
  pause
  exit /b 1
)

echo [puji] 噗叽捏捏 启动中...
echo [puji] 地址  http://localhost:%PORT%/index.html
echo [puji] 关闭弹出的 "puji-server" 窗口即可停止服务。
echo.

rem 在独立窗口起服务器（不阻塞），2 秒后自动开浏览器
start "puji-server" %PY% -m http.server %PORT% --directory "%DIR%" --bind 127.0.0.1
timeout /t 2 /nobreak >nul
start "" "http://localhost:%PORT%/index.html"
exit /b 0
