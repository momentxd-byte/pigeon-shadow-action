# Flock V2.5 測試報告（2026-12-23）

公開網址：https://flock-multiplayer.momentxd.workers.dev/
Worker：flock-multiplayer（獨立，未修改 karina-line），免費方案，Durable Objects SQLite migration v1。

| 項目 | 結果 | 證據 |
|---|---|---|
| worker.js 語法 | PASS | node --check SYNTAX_OK |
| 部署 Worker + DO | PASS | Cloudflare API PUT success，subdomain enabled |
| /health | PASS | {"ok":true,"version":"2.5.0"}（部署後約 1 分鐘傳播期曾回 1042，之後穩定 200） |
| 首頁 | PASS | HTTP 200，6221B |
| WebSocket 雙模擬客戶端加入同一房 | PASS（模擬，非真人） | A host=true、B host=false |
| 房主開始、隨機身分 | PASS（模擬） | A=cat、B=pigeon，breads=10，time=90 |
| 移動同步 | PASS（模擬） | A 120→223、B 340→255 |
| 勝負判定 | PASS（模擬） | 貓抓到鴿子後 phase=ended |
| 3～4 人同時 | NOT RUN | 僅實測 2 模擬客戶端，程式上限 4 |
| 真人雙裝置（Android/iPhone/電腦） | NOT RUN | 需真人開邀請連結實測，不得以模擬代替 |
| 邀請連結 ?room= | PASS（程式+首頁） | 真人開啟流程 NOT RUN |
| 獨立 GitHub Repo 建立 | FAIL（權限） | create_repository 403 Resource not accessible by integration；改放 pigeon-shadow-action 分支 dev/flock-v2.5 |
| 付費服務 | PASS | 未開通任何付費，免費方案 |
| karina-line 未修改 | PASS | 本次僅建立 flock-multiplayer |

## V2.5.1 局中加入 role 修正（2026-12-23 23:31 CST 部署）
- 問題：對局進行中加入的玩家 role=null，能移動但不能收集麵包屑、不會被貓抓、玩家列表無身分標籤。
- 修正：phase=playing 時加入自動 role=pigeon，出生點取 12 個候選中離貓最遠者；welcome 回傳 role/phase；tick 防禦性補 pigeon；lobby/ended 加入顯示「⏳等待下一局」，開局時統一分配身分。
- 本機模擬 PASS：局中加入 role=pigeon、出生距貓 541、可收集（score=1）、會被抓（alive=false）；lobby role=null、開局後 cat/pigeon 齊全。
- 線上模擬 PASS（非真人）：/health version 2.5.1、首頁 200；3 模擬客戶端，C 局中加入 welcome role=pigeon，玩家列表 SimC-midgame:pigeon:alive=true。
- NOT RUN：真人雙裝置、3～4 真人、邀請連結真人開啟、斷線重連、房主交接（下一順序）。
- karina-line 未修改（modified_on 仍 2026-12-19）；未開通付費。

## V2.6.0 斷線重連原身分恢復（2026-12-24 部署）
- 機制：welcome 發 43 字元不可猜測 resume token；伺服器只存 SHA-256 雜湊；token 以 WebSocket 第一則訊息傳送（不在 URL/log）；每次 attach 輪換 token，舊 token 不可重放。斷線保留席位 30 秒（connected=false），寬限期內重連恢復同一 id/role/score/alive/位置；錯誤/過期 token 回 resume_failed 並關閉，前端清 token 後以新玩家加入。房主斷線立即交接在線玩家，原房主重連不奪回，任一時刻恰一位房主（全員斷線時保留旗標待恢復）。主動 leave 立即釋放席位。前端 sessionStorage 保存 token、指數退避自動重連、顯示重連中/已恢復；手機虛擬搖桿視覺、8px 死區、pointer capture、按鈕 min-height 48px、防捲動。
- 部署：僅更新 flock-multiplayer（modified_on 2026-12-23T16:54:53Z），免費方案；karina-line modified_on 仍 2026-12-19T04:16:17Z，未修改。/health 回 {"ok":true,"version":"2.6.0","resumeGraceSeconds":30}，首頁 HTTP 200。
- 回復方式：V2.5.1 備份在 workspace/flock-v25/backups/v2.5.1-20261224/（worker.js SHA256 51f8845ac55d2d82eddf1700a3055177db0bce3115ec158567df1680917b5e77）；重新部署該 worker.js（相同 DO binding ROOMS/Room）即回復。
- 本機重連 harness（寬限期縮短 1.5 秒）：16/16 PASS（模擬）— 鴿/貓恢復、收集分數與位置保留、不重複佔位、重連後移動、舊 token 重放拒絕、錯誤 token 拒絕、房主交接不雙頭、寬限期外席位釋放+token 拒絕+新加入降級、重連後貓抓鴿。證據 tests/reconnect-test-local-2026-12-24.log。
- 線上重連測試：13/13 PASS（模擬）+ 1 NOT RUN（線上 30 秒過期未實測，本機 harness 已驗）。證據 tests/reconnect-test-online-2026-12-24.log。註：部署後首跑曾有第一個連線吃到傳播中舊版（welcome 無 token）導致 FAIL，重跑全 PASS。
- 線上原 21 項回歸：21/21 PASS（模擬）。證據 tests/auto-cross-test-2026-12-24.log。測試腳本修正：主動 leave 語意、在線人數判定、移動同步等待開局狀態、避貓半徑（原測試 flaky，非產品缺陷）。
- NOT RUN：真人雙裝置、3～4 真人、邀請連結真人開啟、瀏覽器渲染/手機觸控真機、90 秒 timeout 判定、線上 30 秒寬限期過期、3D 畫面（本輪未做，避免大改正式版；下一步隔離原型）。
- 作者測試 ≠ 獨立驗收；待 Dot/ChatGPT 依 Issue #4 獨立審查。Antigravity 額度到 2026-12-29 13:18，未重試。
