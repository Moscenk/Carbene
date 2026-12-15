; Carbene Windows NSIS 安装与卸载钩子
; 1. 安装后弹出组件勾选页（Lite / Standard 默认 / Extended 安装期下载+SHA256校验 + 可选用户 PATH）
;    静默安装（/S）自动走 Standard 默认且不阻塞。
; 2. 卸载时干净移除曾写入当前用户 PATH 的 Carbene 与 GFN2-xTB 目录并广播 WM_SETTINGCHANGE。

!macro NSIS_HOOK_POSTINSTALL
  IfFileExists "$INSTDIR\_up_\scripts\nsis-postinstall.ps1" 0 +5
    IfSilent 0 +3
      nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\_up_\scripts\nsis-postinstall.ps1" -InstallDir "$INSTDIR" -Edition standard -Silent'
      Goto _cb_postinstall_done
    nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\_up_\scripts\nsis-postinstall.ps1" -InstallDir "$INSTDIR"'
    Goto _cb_postinstall_done

  IfFileExists "$INSTDIR\scripts\nsis-postinstall.ps1" 0 _cb_postinstall_done
    IfSilent 0 +3
      nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\scripts\nsis-postinstall.ps1" -InstallDir "$INSTDIR" -Edition standard -Silent'
      Goto _cb_postinstall_done
    nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\scripts\nsis-postinstall.ps1" -InstallDir "$INSTDIR"'

  _cb_postinstall_done:
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; 从当前用户 PATH 中移除安装目录及 sidecar\xtb\bin 并广播环境变量变更
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$inst = ''$INSTDIR''.TrimEnd(''\''); $xtb = Join-Path $inst ''sidecar\xtb\bin''; $reg = ''HKCU:\Environment''; $cur = (Get-ItemProperty -Path $reg -Name Path -ErrorAction SilentlyContinue).Path; if ($cur) { $kept = ($cur -split '';'') | Where-Object { $p = $_.Trim().TrimEnd(''\''); $p -ne '''' -and -not $p.Equals($inst, ''OrdinalIgnoreCase'') -and -not $p.Equals($xtb, ''OrdinalIgnoreCase'') }; Set-ItemProperty -Path $reg -Name Path -Value ($kept -join '';''); }"'
  SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=3000
!macroend
