# 噗叽捏捏 SoulSqueeze · Windows 本地快速启动
# 用 Python 起一个本地静态服务器再打开浏览器。
# 为什么不直接双击 html：摄像头手势需要 localhost 安全上下文（file:// 摸不到摄像头）。
$ErrorActionPreference = 'Stop'
$port = 8000
$dir  = Join-Path $PSScriptRoot 'soulsqueeze'
$url  = "http://localhost:$port/index.html"

# 找 python（优先 python，其次 py 启动器）
$py = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $py) { $py = (Get-Command py -ErrorAction SilentlyContinue).Source }
if (-not $py) { Write-Host '没找到 Python，请先安装 Python 3（https://www.python.org/）' -ForegroundColor Red; exit 1 }

Write-Host "噗叽捏捏 启动中 → $url   (按 Ctrl+C 停止)" -ForegroundColor Green
Start-Process $url
& $py -m http.server $port --directory $dir --bind 127.0.0.1
