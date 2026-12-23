# 公益站觀測

每 15 分鐘檢查 AI API 公益站（router）的可用性與模型實測，提供手機優先的面板與 Telegram 警示。單一使用者、無密碼、本機執行。

## 功能

- 面板顯示每個站台的可用模型與回應時間。
- 連續兩次檢查失敗 →「不可用（未確認）」+ Telegram 推送警示（附「確認不可用」按鈕）。
- 按下「確認不可用」後停止通知，狀態改為「不可用（已確認）」，面板仍顯示不可用。
- 先前不可用的站台恢復時，執行指紋測試，只列出通過的模型，並顯示一則「XXX 已於 HH:MM 可用」公告（不需確認），同時推送 Telegram。
- 支援 OpenAI Compatible / OpenAI Responses / Anthropic Messages 三種格式。
- 設定頁可新增站台位址與 API Key（Key 僅寫入，不回顯）。
- 示範資料標示「示範資料」。

## 環境需求

- Node.js 26 以上（本專案使用 ESM 與內建模組，無其他執行環境依賴）。
- npm（用於安裝本機依賴 `lmfpd-sdk`）。

確認版本：

```sh
node --version
```

## 安裝

```sh
cd /Users/user/Desktop/GithubRepositories/free_api_check
npm install
```

`npm install` 會在本機 `node_modules/` 安裝 `lmfpd-sdk`（用於 dubias 深度指紋驗證），不會影響全域環境。首次執行 dubias 時會下載參考快取（約 13 MB）到 `data/lmfpd-cache.bin`。

## 啟動

```sh
npm start
```

或直接：

在目前Mac的 /Users/user/Desktop/GithubRepositories/free_api_check 資料夾的cmd視窗下執行

```sh
node server.js
```

預設監聽 `http://127.0.0.1:3000`，瀏覽器開啟該網址即可使用。

## 環境變數（皆選填）

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | `3000` | HTTP 連接埠 |
| `HOST` | `127.0.0.1` | 綁定位址 |
| `DATA_DIR` | `./data` | 狀態檔與快取目錄 |
| `CHECK_INTERVAL_MINUTES` | `15` | 自動檢查間隔（分鐘） |

範例：

```sh
PORT=8080 CHECK_INTERVAL_MINUTES=10 node server.js
```

## 資料與檔案

- `data/state.json`：站台、設定、狀態（檔案權限 0600）。Token 僅儲存於此，面板不回顯。
- `data/lmfpd-cache.bin`：dubias 參考快取（首次自動下載）。
- `.gitignore` 已忽略 `node_modules/`、`data/state.json`、`data/lmfpd-cache.bin`。

## Telegram Bot 設定

詳細步驟請開啟服務內建的說明頁：`http://127.0.0.1:3000/help`。

簡要：

1. 在 Telegram 搜尋 `@BotFather`，傳送 `/newbot` 建立 Bot，取得 Bot Token。
2. 打開你的 Bot，傳任意訊息，Bot 會回覆你的 Chat ID。
3. 面板右下角「設定」→ 填入 Token 與 Chat ID → 儲存。
4. 站台連續兩次失敗時，Bot 會推送訊息並附「確認不可用」按鈕。

## 停止服務

在執行終端機按 `Ctrl+C`。

## 疑難排解

- **無法啟動 / 連接埠被佔用**：改用其他 `PORT`，或結束佔用 3000 的程序。
- **Bot 沒回應**：確認 Token 完整（含冒號）、網路可連 `api.telegram.org`，並先傳一則訊息給 Bot。
- **收不到警示**：確認 Chat ID 正確、Bot 未被封鎖、站台確實顯示「不可用（未確認）」。
- **dubias 首次執行很慢**：首次需下載參考快取（約 13 MB），之後會快取於 `data/lmfpd-cache.bin`。

## 專案結構

```
server.js          HTTP 伺服器、路由、排程
lib/checker.js     檢查邏輯、狀態機、恢復指紋測試
lib/protocols.js   API 格式、請求組裝、模型探測
lib/dubias.js      dubias 深度驗證包裝
lib/store.js       狀態持久化
lib/demo.js        示範資料
lib/telegram.js    Telegram 長輪詢與推送
public/            前端（index.html、style.css、app.js、help.html）
```