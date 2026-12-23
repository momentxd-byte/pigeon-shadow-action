# 鴿影行動 Flock V2.6.0 多人連線版

2～4 人即時對戰：隨機 1 人當貓，其餘當鴿子在 90 秒內收集 10 份麵包屑。
鴿子收集滿 = 鴿子隊勝；鴿子全被抓或時間到未收集滿 = 貓勝。

- 公開遊戲：https://flock-multiplayer.momentxd.workers.dev/
- 架構：Cloudflare Worker（免費方案）+ Durable Objects（SQLite）+ WebSocket，伺服器權威同步
- 好友邀請：建立房間後複製 `?room=代碼` 連結，或分享 6 碼房間代碼
- 操作：WASD／方向鍵；手機虛擬搖桿拖曳（死區＋視覺搖桿＋pointer capture 防捲動）。Android／iPhone／電腦瀏覽器免安裝
- V2.6.0 斷線重連：加入時取得不可猜測 resume token（伺服器只存 SHA-256 雜湊、每次重連輪換）；斷線 30 秒寬限期內自動重連，恢復同一 player id／role／score／alive／位置，不重複佔位。錯誤或過期 token 拒絕，前端改以新玩家加入。房主斷線立即交接給在線玩家，原房主重連不奪回，避免雙房主。主動 leave 才立即釋放席位。
- 保留原版玩法：收集麵包屑、避開貓、90 秒、房間留言（原 PeerJS 雙人版見 flock-v24-base.html）
- 不修改既有 karina-line 服務；本 Worker 為獨立 `flock-multiplayer`

## 協作（ChatGPT／Muse／Antigravity）
- GitHub 為共同來源：分支開發、PR 驗收、commit SHA 回報
- 測試分 PASS／FAIL／NOT RUN；模擬連線不得當真人連線成功
- 免費方案優先，不得擅自開通付費服務

## 部署
`worker.js` 為單檔 Worker（含遊戲頁面）。wrangler.toml 已設定 Durable Object binding `ROOMS` 與 SQLite migration。
