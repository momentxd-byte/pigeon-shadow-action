# Flock 3D

隔離分支上的輕量 WebGL 版本，不修改 `flock-v25/worker.js`，也不覆蓋線上 V2.6.2。

- 鴿子有身體、胸羽、眼睛、鳥喙、雙段翅膀、尾巴與腳；走路起伏、飛行拍翅、啄食低頭
- 公園加廣場：草地、石板路、噴泉、長椅、路燈、樹木與遠景房子，並有距離霧
- 手機：左下虛擬搖桿、右側拖曳轉鏡頭、雙指縮放、飛／啄按鈕
- 電腦：WASD、空白鍵飛行、滑鼠拖曳、滾輪縮放
- 單機被貓抓到或收集完成後停止移動、啄食與計分，兩種終局不會同時成立
- 多人：開房或輸入房間碼，連到既有 V2.6.2 權威房間。位置與勝負由伺服器決定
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
node flock-3d/net-regression.mjs
```

多人頁會保存 resume token，斷線後嘗試恢復原身分。這不是公開網址。

這不是多人連線完成版。多人仍以 V2.6.2 Worker 為準。
