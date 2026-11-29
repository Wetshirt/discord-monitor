## Summary

<!-- 做了什麼、為什麼。有取捨的地方寫清楚。 -->

## 關聯

- Closes #
- 對應的 spec：<!-- 例如 docs/specs/event-log.md；沒有就寫「無」並說明原因 -->

## 檢查清單

- [ ] 有對應的 issue，上面的 `Closes #` 已填
- [ ] 行為有變更的話，**同一個 PR** 已更新 `docs/specs/`（新增 `event_type` 一定要更新 `event-log.md`）
- [ ] 有取捨的重大決策已寫 ADR（`docs/adr/`），或確認不需要
- [ ] 寫 log 一律透過 `logEvent`，沒有記錄訊息文字內容
- [ ] 新行為有測試，`npm test`、`npm run lint` 通過
- [ ] 改了 `Dockerfile`、`cd.yaml` 或環境設定的話，下面寫了部署後怎麼驗證

## Test plan

<!-- 自動化測試的結果，以及部署後要在正式環境驗證的項目（單元測試涵蓋不到的部分特別要列出）。 -->

- [ ]
