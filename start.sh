#!/usr/bin/env bash
# 噗叽捏捏 SoulSqueeze · macOS/Linux 本地快速启动
# 用 Python 起一个本地静态服务器再打开浏览器。
# 为什么不直接双击 html：摄像头手势需要 localhost 安全上下文（file:// 摸不到摄像头）。
set -e
PORT=8000
DIR="$(cd "$(dirname "$0")/soulsqueeze" && pwd)"
URL="http://localhost:$PORT/index.html"

command -v python3 >/dev/null 2>&1 || { echo "没找到 python3，请先安装 Python 3"; exit 1; }

echo "噗叽捏捏 启动中 → $URL   (按 Ctrl+C 停止)"
# 后台等服务器起来再开浏览器（mac=open / linux=xdg-open）
( sleep 1; (command -v open >/dev/null 2>&1 && open "$URL") || (command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL") ) >/dev/null 2>&1 &
exec python3 -m http.server "$PORT" --directory "$DIR" --bind 127.0.0.1
