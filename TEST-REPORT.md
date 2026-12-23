# 鴿影行動雙人版｜測試報告

版本：0.1.0（測試版）
日期：2026-12-23

## PASS
- 本地檔案建立：`index.html` / `README.md` / `COLLAB.md` / 本報告。
- JavaScript 語法檢查（node --check 抽取 script）：見交付回報。
- 本地 HTTP 載入檢查：見交付回報。

## FAIL
- 無已知 FAIL。

## NOT RUN（未實測，不標 PASS）
- GitHub repo 建立與 GitHub Pages 部署：需父代理用瀏覽器建立公開 repo（建議 `momentxd-byte/pigeon-shadow-action`）、勾選 App 授權、啟用 Pages 後推送本目錄。
- 兩個獨立瀏覽器實際連線（WebRTC / PeerJS）：需部署後由兩個瀏覽器實測。
- Android Chrome / iPhone Safari 實機觸控。
- 留言即時互通實測（需雙瀏覽器連線後驗證）。
