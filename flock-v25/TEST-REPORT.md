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

## V2.6.1 DOT-03/DOT-04/滿席修正（2026-12-24 部署）
- 審查基準：V2.6.0 commit cd6a3748eace0ca1d5e725e3612d41281b5e5126，Issue #1 獨立審查結論暫不正式驗收、不可合併 main；本輪只修必修三項，3D/手機觸控維持隔離。
- DOT-03：前端每次連線捕捉自己的 socket、captured room 與 connection generation；切房立即 connGen++、取消舊 reconnect timer、關閉舊 socket 且不延遲 connect。舊 socket 延遲抵達的 open/message/close 一律忽略，不得覆寫新房 token（tokenKeyFor(capturedRoom)）、myId、host/start 按鈕或狀態文字；重連 timer 觸發前再驗 generation。
- DOT-04：伺服器所有訊息入口（含 resume 第一則）共用 parseMsg：JSON 解析失敗、null、array、string/number/boolean、缺 type、type 非字串一律拒絕/忽略；未知 type 不動作。異常輸入不得 crash 房間或連線處理；前端收到非 object 訊息亦忽略。
- 容量：非 resume 加入在建立/accept WebSocketPair 前先查 players.size>=4，滿席立即回 HTTP 403 {error:"room_full"}，不再握手 timeout；resume 保留席位不受影響。新增 GET /room-status?room= 回 players/connected/capacity/full/phase；前端無 token 時先查 full，滿房顯示「已滿（4/4 人）…已停止自動重連」且不建立 socket、不排重連；若競態下仍被拒，close 前未 welcome 時再查 status，full 就停止退避。
- 部署：僅更新 flock-multiplayer（modified_on 2026-12-23T18:56:28Z），免費方案；karina-line modified_on 仍 2026-12-19T04:16:17Z，未修改。/health 回 {"ok":true,"version":"2.6.1","resumeGraceSeconds":30}，首頁 HTTP 200（9487B）。部署傳播期 health 曾短暫回 2.6.0，之後穩定 2.6.1。
- 回復方式：V2.6.0 備份在 workspace/flock-v25/backups/v2.6.0-20261224/（worker.js SHA256 d95c60c341e4537d7105603a4e5a1419e5940ddc0708c2cbbc45f9d479cc32cc）；重新部署該 worker.js（相同 DO binding ROOMS/Room）即回復。
- 本機 V2.6.1 專項 harness：14/14 PASS（模擬）+ 4 NOT RUN — DOT-03 舊房延遲 close/message/timer 全忽略、滿房 UI 不建 socket 不重連、DOT-04 一般+resume 路徑 10 種異常輸入全拒絕不崩房、滿席 403 rejectMs=2、room-status full、滿席保留席位仍可 resume、非零分數(score=1)+被抓(alive=false)恢復、貓身分恢復、timeout 判定（本機縮短剩餘時間，非真 90 秒）、實際下一局開始。證據 tests/v261-test-local-2026-12-24.log。註：首跑前置收集時鴿子先被閒置貓抓（測試走位問題，score=0 FAIL 保留紀錄），改為先把貓引到遠角再收集後全 PASS。
- 本機重連回歸：16/16 PASS。證據 tests/reconnect-test-local-2026-12-24-v261.log。
- 線上 V2.6.1 專項：10/10 PASS（模擬）+ 1 NOT RUN — health/homepage 2.6.1、4 人加入、滿席拒絕 rejectMs=726（<3 秒，非 5 秒握手 timeout）、DOT-04 線上異常輸入不崩房、room-status full。證據 tests/v261-test-online-2026-12-24.log。註：首跑曾因部署傳播期第一個連線未 welcome 導致誤判（第 5 人實際補上第 4 席），測試補加入重試後全 PASS；本機 proxy 環境下 room-status fetch 夾雜在 WS 加入之間曾出現快速拒絕，改測試順序避開，真人瀏覽器流程 NOT RUN。
- 線上重連回歸：13/13 PASS（模擬）+ 1 NOT RUN（線上 30 秒過期未實測）。證據 tests/reconnect-test-online-2026-12-24-v261.log。註：首跑收集鴿被閒置貓抓導致 3 FAIL（測試走位/延遲問題），同步引貓走位後重跑全 PASS。
- 線上原 21 項回歸：21/21 PASS（模擬）。證據 tests/auto-cross-test-2026-12-24-v261.log。
- NOT RUN：真人雙裝置、3–4 真人、邀請連結真人開啟、獨立瀏覽器 context、瀏覽器渲染/手機觸控真機、真 90 秒 timeout（僅縮短 harness 驗判定）、線上 30 秒寬限期過期、3D 畫面。
- 作者測試 ≠ 獨立驗收；待 Dot/ChatGPT 依 Issue #4 獨立複審，未驗收不合併 main。Antigravity 額度到 2026-12-29 13:18，未重試。

## V2.6.2 (2026-12-24, simulated only)
F261-01 serialized resume token consumption; F261-02 finite-number dx/dy;
F261-03 room switch clears old UI; F261-04 type whitelist zero broadcast.
Local: v262 6/6, v261 regression 14/14, reconnect 16/16, cross 21/21.
Online: health/homepage 2.6.2 PASS; v261 online functional 8 PASS (2 version-string FAIL expected).
Deployed flock-multiplayer only; karina-line modified_on unchanged 2026-12-19T04:16:17.928522Z.
NOT RUN: real two-device, 3-4 real players, invite human open, mobile touch real device, true 90s timeout, online 30s grace expiry, 3D.
