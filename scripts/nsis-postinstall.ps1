param(
    [Parameter(Mandatory = $true)]
    [string]$InstallDir,
    [ValidateSet('lite', 'standard', 'extended', '')]
    [string]$Edition = '',
    [switch]$AddPath,
    [switch]$Silent
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$TIER1_URL    = 'https://github.com/Moscenk/Carbene/releases/download/kb-tier1-core-v2.0.0/carbene-tier1-core-v2.0.0.zip'
$TIER1_SHA256 = '5768548cb612f60c7005f54ca9760a2ffaa08632f7f1cd877b5c8d98ba5e833f'

$XTB_URL      = 'https://github.com/grimme-lab/xtb/releases/download/v6.8.0/xtb-6.8.0-windows-x86_64-openblas.zip'

$T5_URL       = 'https://github.com/Moscenk/Carbene/releases/download/model-t5-int8-v1/ReactionT5v2-Optimized-INT8.zip'
$T5_SHA256    = '2c18e2909a917eda8b7eb18f3bc3a855d8fcd016ee5c49a4427cb5c39463a4de'

$PY_URL       = 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip'
$GET_PIP_URL  = 'https://bootstrap.pypa.io/get-pip.py'

function Broadcast-EnvChange {
    try {
        Add-Type -Namespace Win32 -Name NativeMethods -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern IntPtr SendMessageTimeout(
    IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam,
    uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
'@ -ErrorAction SilentlyContinue
        $result = [UIntPtr]::Zero
        [Win32.NativeMethods]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, 'Environment', 2, 3000, [ref]$result) | Out-Null
    } catch { }
}

function Add-ToUserPath([string[]]$Dirs) {
    $regPath = 'HKCU:\Environment'
    $cur = (Get-ItemProperty -Path $regPath -Name Path -ErrorAction SilentlyContinue).Path
    $parts = @()
    if ($cur) {
        $parts = $cur -split ';' | Where-Object { $_.Trim() -ne '' }
    }
    $changed = $false
    foreach ($d in $Dirs) {
        $norm = $d.TrimEnd('\')
        if (-not ($parts | Where-Object { $_.TrimEnd('\').Equals($norm, [StringComparison]::OrdinalIgnoreCase) })) {
            $parts += $norm
            $changed = $true
        }
    }
    if ($changed) {
        Set-ItemProperty -Path $regPath -Name Path -Value ($parts -join ';')
        Broadcast-EnvChange
    }
}

function Download-AndVerify([string]$Url, [string]$OutFile, [string]$ExpectedSha256 = '') {
    Invoke-WebRequest -Uri $Url -OutFile $OutFile -UseBasicParsing
    if ($ExpectedSha256) {
        $actual = (Get-FileHash -Path $OutFile -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actual -ne $ExpectedSha256.ToLowerInvariant()) {
            Remove-Item -Force -ErrorAction SilentlyContinue $OutFile
            throw "SHA-256 校验失败 ($Url)：期望 $ExpectedSha256，实际 $actual"
        }
    }
}

function Show-ComponentDialog {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing

    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'Carbene 组件与环境配置'
    $form.Size = New-Object System.Drawing.Size(500, 340)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true

    $title = New-Object System.Windows.Forms.Label
    $title.Text = '请选择 Carbene 安装组件（可随时在应用内「本地计算引擎」中补充）：'
    $title.Location = New-Object System.Drawing.Point(18, 16)
    $title.Size = New-Object System.Drawing.Size(455, 24)
    $form.Controls.Add($title)

    $rbLite = New-Object System.Windows.Forms.RadioButton
    $rbLite.Text = '仅核心 (Lite) — 最小体积，不含完整离线物质库，缺失时优雅降级'
    $rbLite.Location = New-Object System.Drawing.Point(24, 52)
    $rbLite.Size = New-Object System.Drawing.Size(445, 28)
    $form.Controls.Add($rbLite)

    $rbStd = New-Object System.Windows.Forms.RadioButton
    $rbStd.Text = '标准版 (Standard，默认) — 含完整离线知识库 data/kb/carbene_core.sqlite'
    $rbStd.Location = New-Object System.Drawing.Point(24, 88)
    $rbStd.Size = New-Object System.Drawing.Size(445, 28)
    $rbStd.Checked = $true
    $form.Controls.Add($rbStd)

    $rbExt = New-Object System.Windows.Forms.RadioButton
    $rbExt.Text = '扩展版 (Extended) — 标准版 + 安装期下载 GFN2-xTB、ReactionT5v2 INT8 与独立 Python（SHA-256 校验）'
    $rbExt.Location = New-Object System.Drawing.Point(24, 124)
    $rbExt.Size = New-Object System.Drawing.Size(445, 42)
    $form.Controls.Add($rbExt)

    $cbPath = New-Object System.Windows.Forms.CheckBox
    $cbPath.Text = '将 Carbene 与 GFN2-xTB 添加到当前用户 PATH 环境变量（卸载时自动清理）'
    $cbPath.Location = New-Object System.Drawing.Point(24, 186)
    $cbPath.Size = New-Object System.Drawing.Size(445, 32)
    $cbPath.Checked = $false
    $form.Controls.Add($cbPath)

    $note = New-Object System.Windows.Forms.Label
    $note.Text = '提示：扩展版需联网下载约 260 MB 组件，请保持网络畅通。'
    $note.ForeColor = [System.Drawing.Color]::DimGray
    $note.Location = New-Object System.Drawing.Point(24, 224)
    $note.Size = New-Object System.Drawing.Size(445, 24)
    $form.Controls.Add($note)

    $btnOk = New-Object System.Windows.Forms.Button
    $btnOk.Text = '应用并继续'
    $btnOk.Location = New-Object System.Drawing.Point(356, 258)
    $btnOk.Size = New-Object System.Drawing.Size(110, 30)
    $btnOk.DialogResult = [System.Windows.Forms.DialogResult]::OK
    $form.AcceptButton = $btnOk
    $form.Controls.Add($btnOk)

    $null = $form.ShowDialog()
    $chosen = if ($rbLite.Checked) { 'lite' } elseif ($rbExt.Checked) { 'extended' } else { 'standard' }
    return @{ Edition = $chosen; AddPath = [bool]$cbPath.Checked }
}

if (-not $Edition) {
    if ($Silent) {
        $Edition = 'standard'
    } else {
        try {
            $sel = Show-ComponentDialog
            $Edition = $sel.Edition
            if ($sel.AddPath) { $AddPath = $true }
        } catch {
            $Edition = 'standard'
        }
    }
}

$tmpDir = Join-Path $env:TEMP ('carbene-setup-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

try {
    $kbRes = Join-Path $InstallDir 'resources\kb\carbene_core.sqlite'
    $kbDataDir = Join-Path $InstallDir 'data\kb'
    $kbData = Join-Path $kbDataDir 'carbene_core.sqlite'

    if ($Edition -eq 'lite') {
        # Lite 版移除大体积离线库，保持核心零外部依赖优雅降级
        Remove-Item -Force -ErrorAction SilentlyContinue $kbRes
        Remove-Item -Force -ErrorAction SilentlyContinue $kbData
    } else {
        # Standard / Extended 确保 data/kb/carbene_core.sqlite 到位
        New-Item -ItemType Directory -Force -Path $kbDataDir | Out-Null
        if ((Test-Path $kbRes) -and -not (Test-Path $kbData)) {
            Move-Item -Force $kbRes $kbData
        } elseif (-not (Test-Path $kbData)) {
            $kbZip = Join-Path $tmpDir 'carbene-tier1-core.zip'
            Download-AndVerify -Url $TIER1_URL -OutFile $kbZip -ExpectedSha256 $TIER1_SHA256
            Expand-Archive -LiteralPath $kbZip -DestinationPath $kbDataDir -Force
        }
    }

    if ($Edition -eq 'extended') {
        $sidecarDir = Join-Path $InstallDir 'sidecar'
        $xtbDir = Join-Path $sidecarDir 'xtb'
        $modelDir = Join-Path $sidecarDir 'models\ReactionT5v2-forward'
        $pyDir = Join-Path $sidecarDir 'python'
        New-Item -ItemType Directory -Force -Path $xtbDir, $modelDir, $pyDir | Out-Null

        # 1. 下载并解压 GFN2-xTB v6.8.0
        $xtbZip = Join-Path $tmpDir 'xtb.zip'
        Download-AndVerify -Url $XTB_URL -OutFile $xtbZip
        $xtbExtract = Join-Path $tmpDir 'xtb_extract'
        Expand-Archive -LiteralPath $xtbZip -DestinationPath $xtbExtract -Force
        $xtbExe = Get-ChildItem -Path $xtbExtract -Filter 'xtb.exe' -Recurse | Select-Object -First 1
        if ($xtbExe) {
            $xtbRoot = $xtbExe.Directory.Parent.FullName
            Copy-Item -Path (Join-Path $xtbRoot '*') -Destination $xtbDir -Recurse -Force
        }

        # 2. 下载并校验 ReactionT5v2 INT8 ONNX 模型
        $t5Zip = Join-Path $tmpDir 't5-int8.zip'
        Download-AndVerify -Url $T5_URL -OutFile $t5Zip -ExpectedSha256 $T5_SHA256
        Expand-Archive -LiteralPath $t5Zip -DestinationPath $modelDir -Force

        # 3. 部署独立 Windows Embeddable Python 3.11.9 + onnxruntime + tokenizers + numpy
        $pyZip = Join-Path $tmpDir 'python-embed.zip'
        Download-AndVerify -Url $PY_URL -OutFile $pyZip
        Expand-Archive -LiteralPath $pyZip -DestinationPath $pyDir -Force
        Get-ChildItem -Path $pyDir -Filter '*._pth' | ForEach-Object {
            $content = Get-Content $_.FullName -Raw
            $content = $content -replace '#import site', 'import site'
            if ($content -notmatch 'Lib\\site-packages') {
                $content = $content.TrimEnd() + "`r`nLib\site-packages`r`n"
            }
            if ($content -notmatch 'import site') {
                $content = $content.TrimEnd() + "`r`nimport site`r`n"
            }
            Set-Content -Path $_.FullName -Value $content -Encoding ASCII
        }
        $pyExe = Join-Path $pyDir 'python.exe'
        $getPip = Join-Path $tmpDir 'get-pip.py'
        Download-AndVerify -Url $GET_PIP_URL -OutFile $getPip
        & $pyExe $getPip --no-warn-script-location
        & $pyExe -m pip install --no-cache-dir --no-warn-script-location onnxruntime tokenizers numpy
    }

    if ($AddPath) {
        $dirsToAdd = @($InstallDir)
        $xtbBinDir = Join-Path $InstallDir 'sidecar\xtb\bin'
        if (Test-Path $xtbBinDir) {
            $dirsToAdd += $xtbBinDir
        }
        Add-ToUserPath -Dirs $dirsToAdd
    }
} finally {
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $tmpDir
}
