# Flock 3D 單機原型

隔離分支上的輕量 WebGL 原型，不修改 `flock-v25/worker.js`，也不覆蓋線上 V2.6.2。

- 原創低多邊形鴿子：走路起伏、翅膀拍動、啄食
- 公園地面、步道、樹木、麵包與追逐的貓
- 手機：左下虛擬搖桿、右側拖曳轉鏡頭、雙指縮放、飛／啄按鈕
- 電腦：WASD、空白鍵飛行、滑鼠拖曳、滾輪縮放
- 被貓抓到或收集完成後停止移動、啄食與計分，兩種終局不會同時成立
- WebGL 失敗時提示改玩 https://flock-multiplayer.momentxd.workers.dev/

## 本機預覽

這不是公開網址。GitHub Pages 仍由 `main` 提供既有頁面，這次沒有改 `main`、Worker 或 Pages。

在本目錄用任意靜態伺服器打開 `index.html`，例如：

```bash
python3 -m http.server 8765
```

然後開啟 `http://127.0.0.1:8765/`。手機需與這台電腦在可連到的同一網路，且這不是對外 HTTPS 預覽。

作者回歸：

```bash
node flock-3d/regression.mjs
```

這不是多人連線完成版。多人仍以 V2.6.2 Worker 為準。
