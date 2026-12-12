# 启动 Carbene dev server（不残留 cmd.exe 窗口）
#
# 直接以 Electron 运行时执行 vite.js，绕过 node.cmd / vite.cmd 这些批处理包装。
# 批处理包装必须经 cmd.exe 解释执行，会留下控制台窗口；直接调 JS 入口则不会。

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$viteJs = Join-Path $root "node_modules\.pnpm\vite@5.4.21\node_modules\vite\bin\vite.js"

if (-not (Test-Path -LiteralPath $viteJs)) {
    Write-Error "找不到 vite.js：$viteJs（请先执行 pnpm install）"
    exit 1
}

# 找一个没有窗口的 node 运行时：优先系统 node.exe，其次 Electron 的 node 模式
$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source

if ($node) {
    & $node $viteJs --port 5173 --strictPort
} else {
    $electron = "B:\Program\DSH Pack\app\runtime\win32-x64\DSH Tauri.exe"
    if (-not (Test-Path -LiteralPath $electron)) {
        Write-Error "既没有 node.exe 也没有可用的 Electron 运行时"
        exit 1
    }
    $env:ELECTRON_RUN_AS_NODE = "1"
    $env:NODE_OPTIONS = "--use-system-ca"
    & $electron $viteJs --port 5173 --strictPort
}