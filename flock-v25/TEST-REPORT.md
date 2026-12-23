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
