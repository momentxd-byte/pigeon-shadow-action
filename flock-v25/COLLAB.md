# Flock V2.6 三方協作分工

共同來源：GitHub（本 repo 分支 dev/flock-v2.6（V2.5.1 基準在 dev/flock-v2.5），flock-v25/ 目錄）。獨立 repo 建立被 GitHub App 權限擋（403），待 owner 建 flock-multiplayer repo 並授權後遷移。

- Muse：部署 Worker/DO、修復、實測回報（PASS/FAIL/NOT RUN 分開，模擬≠真人）
- ChatGPT：獨立驗收（讀 commit、查房間/同步/勝負邏輯、提反例），不沿用作者結論
- Antigravity：程式碼/建置/安全驗證（額度 2026-12-29 13:18 刷新後）
- 使用者：真人雙裝置實測、合併 main 與公開推廣的最終決定

規則：免費方案優先；不改 karina-line；不擅自付費；每次更新附版本、完整 SHA、實際測試。

- V2.6.0（2026-12-24）：斷線重連原身分恢復已部署；作者測試證據在 flock-v25/tests/，待 Dot/ChatGPT 獨立審查（Issue #4）。Antigravity 額度 2026-12-29 13:18 前不重試，依備援機制。3D 畫面下一步先隔離原型，不直接改正式版。
