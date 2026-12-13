; Carbene Windows NSIS 安装器可选组件脚本（默认不勾选，不增加本体安装包体积）
; 可在 tauri.conf.json -> bundle.windows.nsis.installerHooks 引用，或在安装完成后手动运行 scripts/install-optional-model.ps1

!macro NSIS_HOOK_POSTINSTALL
  ; 默认静默跳过；若用户以 /PREINSTALL_MODEL 参数或勾选可选组件，可在安装目录创建 models 文件夹并调用下载脚本
!macroend
