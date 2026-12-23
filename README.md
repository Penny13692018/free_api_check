# 公益站觀測

每 15 分鐘檢查 AI API 公益站（router）的可用性與模型實測，提供手機優先的面板與 Telegram 警示。單一使用者、無密碼、本機執行。

專案位置：<https://github.com/Penny13692018/free_api_check>（private）。

## 功能

- 面板顯示每個站台的可用模型與回應時間。
- 連續兩次檢查失敗 →「不可用（未確認）」+ Telegram 推送警示（附「確認不可用」按鈕）。
- 按下「確認不可用」後停止通知，狀態改為「不可用（已確認）」，面板仍顯示不可用。
- 先前不可用的站台恢復時，執行指紋測試，只列出通過的模型，並顯示一則「XXX 已於 HH:MM 可用」公告（不需確認），同時推送 Telegram。
- 支援 OpenAI Compatible / OpenAI Responses / Anthropic Messages 三種格式。
- 設定頁可新增站台位址與 API Key（Key 僅寫入，不回顯）。
- 每個站台可個別調整深度指紋（dubias）與串流閒置逾時。
- 示範資料標示「示範資料」。

## 環境需求

- Node.js 26 以上（本專案使用 ESM 與內建模組，無其他執行環境依賴）。
- npm（用於安裝本機依賴 `lmfpd-sdk`）。
- Git（用於取得程式碼）。
- 可讀取 GitHub private repository 的帳號權限（GitHub 登入或 Personal Access Token）。

確認版本：

```sh
node --version
git --version
```

## 安裝

在終端機（Terminal）或命令提示字元（cmd）執行：

```sh
git clone https://github.com/Penny13692018/free_api_check.git
cd free_api_check
npm install
```

說明：

- `git clone` 會在你的工作目錄下建立 `free_api_check` 資料夾。資料夾名稱之後可以改，指令裡的 `cd` 請改成你實際使用的名稱。
- 這是 private repository。第一次 clone 時 Git 會要求 GitHub 帳號授權（瀏覽器登入或 Personal Access Token）。若已安裝 GitHub CLI，可先執行 `gh auth login`。
- `npm install` 會在本機 `node_modules/` 安裝 `lmfpd-sdk`（用於 dubias 深度指紋驗證），不會影響全域環境。

## 啟動

在**這個專案資料夾**（也就是放有 `server.js`、`package.json` 的那個資料夾，clone 後通常叫 `free_api_check`）開啟終端機，執行：

```sh
npm start
```

或直接執行：

```sh
node server.js
```

預設監聽 `http://127.0.0.1:3000`，瀏覽器開啟該網址即可使用。

第一次啟動若沒有 `data/state.json`，程式會自動建立一份空狀態（示範資料、無站台）。站台與 API Key 要自己重新加入，或把舊的 `state.json` 放進 `data/`。

## 站台設定

在面板按「新增站台」或站台的「編輯」，可設定以下欄位。

| 欄位 | 說明 |
|---|---|
| 站台名稱 | 顯示用名稱，40 字以內。 |
| Base URL | 站台位址，需以 `http://` 或 `https://` 開頭。程式會自動補上 `/v1`。 |
| API 格式 | OpenAI Compatible、OpenAI Responses、Anthropic Messages。 |
| API Key | 只寫入不回顯。編輯時留空表示不變更。 |
| 模型 | 選填，以逗號分隔。留空時自動讀取站台的 `/models`，最多取 20 個。 |
| 深度指紋（dubias） | 勾選時，站台恢復會加做 dubias 深度指紋。預設勾選。 |
| 串流閒置逾時 | 串流多久沒有新資料就視為結束。單位為秒，預設 15，可設 1–300。 |

### 深度指紋（dubias）

- 只在站台從「不可用」恢復時執行，用來確認閘道真的把請求送到你指定的模型。一般檢查不會跑 dubias。
- 分析最多 3 個通過指紋測試的模型。每個模型最多送出 5 次請求，需要 3 份有效輸出，每個模型約 90 秒內結束。
- 回覆必須含有足夠的整數內容才會被採用（至少 80 個整數，或預期數量的 55%）。無效輸出不算一份。
- 遇到 `HTTP 403` 或 `429` 會**立即停止**，並把該站台設為冷卻 **24 小時**。冷卻期間自動跳過 dubias，其他檢查照常。
- 嚴格閘道（例如只允許帶工具呼叫的編程 Agent 的站台）建議關閉這個選項。
- 首次執行會下載參考快取（約 13 MB）到 `data/lmfpd-cache.bin`，所以第一輪會比較慢。

### 串流閒置逾時

- 有些閘道收到請求後會一直保持 SSE 連線不關閉。程式不會等對方斷線：只要設定的秒數內沒有新資料，就視為串流結束並採用已收到的內容。
- 預設 15 秒。若站台回應很慢、常常被截斷，可調高（例如 30 秒）。
- 這個值只影響「已經開始串流但沒有新資料」的情況。整個請求另外有 45 秒的總逾時。
- 調低可以更快結束檢查，但太短可能截掉還沒送完的回覆。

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
- `.gitignore` 已忽略 `node_modules/`、`data/state.json`、`data/lmfpd-cache.bin`、`data/state_bk.json`。

因為 `data/state.json` 不進版控，換電腦時不會自動帶過去。要保留站台與 Key，請自行複製這個檔案到新環境的 `data/` 底下。

## Telegram Bot 設定

完整步驟（含每一步的畫面提示、失敗排查）請看服務內建的說明頁：`http://127.0.0.1:3000/help`。

摘要：

1. 在 Telegram 搜尋 `@BotFather`，傳送 `/newbot`，依指示建立 Bot，取得 Bot Token（形如 `123456:ABC-DEF…`）。
2. 面板右下角「設定」→ 貼上 Bot Token，Chat ID 先留空 → 儲存。服務要先有 Token 才會開始收訊息。
3. 在 Telegram 打開你的 Bot，傳任意訊息（例如 `hi`）。Bot 會回覆 `Chat ID：123456789`。
4. 回到面板「設定」→ 填入 Chat ID → 儲存。
5. 按「立即檢查全部」測試。站台連續兩次失敗時，Bot 會推送訊息並附「確認不可用」按鈕。

## 停止服務

在執行終端機按 `Ctrl+C`。

## 疑難排解

- **無法啟動 / 連接埠被佔用**：改用其他 `PORT`，或結束佔用 3000 的程序。
- **clone 失敗**：確認已登入可讀取該 private repository 的 GitHub 帳號，或改用 SSH 網址 `git@github.com:Penny13692018/free_api_check.git`。
- **檢查跑很久**：通常是閘道不關閉串流。把該站台的「串流閒置逾時」調低（例如 10 秒），或確認站台沒有回 429 限流。
- **Bot 沒回應**：確認 Token 完整（含冒號）、網路可連 `api.telegram.org`，並先傳一則訊息給 Bot。
- **收不到警示**：確認 Chat ID 正確、Bot 未被封鎖、站台確實顯示「不可用（未確認）」。
- **dubias 首次執行很慢**：首次需下載參考快取（約 13 MB），之後會快取於 `data/lmfpd-cache.bin`。
- **dubias 顯示「已因閘道冷卻」**：該站台在 24 小時內回過 403 或 429，冷卻期間自動跳過 dubias。冷卻時間到會自動解除，沒有手動重設的按鈕。嚴格閘道建議直接關閉 dubias。

## 專案結構

```
server.js          HTTP 伺服器、路由、排程
lib/checker.js     檢查邏輯、狀態機、恢復指紋測試
lib/protocols.js   API 格式、請求組裝、模型探測、逾時控制
lib/dubias.js      dubias 深度驗證包裝
lib/dubias-manual.js  dubias 挑戰流程、403/429 冷卻
lib/store.js       狀態持久化
lib/demo.js        示範資料
lib/telegram.js    Telegram 長輪詢與推送
public/            前端（index.html、style.css、app.js、help.html）
```
