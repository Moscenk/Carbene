# 启动 Carbene dev server（不残留 cmd.exe 窗口）
#
# 直接以 Node/Electron 运行时执行 vite.js，绕过 node.cmd / vite.cmd 这些批处理包装。
# 批处理包装必须经 cmd.exe 解释执行，会留下控制台窗口；直接调 JS 入口则不会。

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$viteJs = Join-Path $root "node_modules\.pnpm\vite@5.4.21\node_modules\vite\bin\vite.js"

if (-not (Test-Path -LiteralPath $viteJs)) {
    Write-Error "vite.js not found: $viteJs (run pnpm install first)"
    exit 1
}

$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source

if ($node) {
    & $node $viteJs --port 5173 --strictPort
} else {
    $electron = "B:\Program\DSH Pack\app\runtime\win32-x64\DSH Tauri.exe"
    if (-not (Test-Path -LiteralPath $electron)) {
        Write-Error "Neither node.exe nor a usable Electron runtime was found"
        exit 1
    }
    $env:ELECTRON_RUN_AS_NODE = "1"
    $env:NODE_OPTIONS = "--use-system-ca"
    & $electron $viteJs --port 5173 --strictPort
}