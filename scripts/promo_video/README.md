# Carbene 可复用宣传片模板（1080p）

当软件界面更新或修复 Bug 后，无需重做剪辑，只需修改 `scenes.json` 并重跑一条命令即可重新抓帧生成完整宣传片播放器：

```powershell
# 1. 先构建最新前端产物
& 'C:\Program Files\Adobe\Adobe Photoshop 2026\node.exe' node_modules/vite/bin/vite.js build

# 2. 自动抓帧并生成独立 1080p 播放器（若安装 ffmpeg 会自动合成 MP4）
& 'C:\Program Files\Adobe\Adobe Photoshop 2026\node.exe' scripts/promo_video/render_promo.mjs
```

输出产物：
- `docs/promo/frames/*.png`：各分镜 1920×1080 实时截图
- `docs/promo/promo_player.html`：独立 60fps Canvas 播放器（Ken Burns 运镜 + 包豪斯转场 + 更纱黑体字幕 + 一键导出 `1080p WebM`）
- `docs/promo/carbene_promo_1080p.mp4`：若本机 `PATH` 中有 `ffmpeg` 则自动编码输出
