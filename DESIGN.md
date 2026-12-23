---
name: 公益站觀測
description: 公益站（AI API router）可用性與模型實測面板 — 手機優先的通訊錄式清單。
colors:
  ground: "#f5f5f2"
  card: "#ffffff"
  ink: "#17181a"
  sub: "#6b6e72"
  hair: "#e4e4df"
  status-ok: "#1f7a4d"
  status-down: "#c33b2b"
  status-recovering: "#9a5b00"
  status-unknown: "#6f7377"
  selected: "#1f5fbf"
  notice-bg: "#e9f3ed"
  notice-ink: "#175c3a"
typography:
  title:
    fontFamily: "Noto Sans TC, PingFang TC, Heiti TC, Microsoft JhengHei, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.01em"
  site-name:
    fontFamily: "Noto Sans TC, PingFang TC, Heiti TC, Microsoft JhengHei, sans-serif"
    fontSize: "16.5px"
    fontWeight: 500
    lineHeight: 1.25
  body:
    fontFamily: "Noto Sans TC, PingFang TC, Heiti TC, Microsoft JhengHei, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  meta:
    fontFamily: "Noto Sans TC, PingFang TC, Heiti TC, Microsoft JhengHei, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
  label:
    fontFamily: "Noto Sans TC, PingFang TC, Heiti TC, Microsoft JhengHei, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    letterSpacing: "0.08em"
  numeric:
    fontFamily: "\"IBM Plex Mono\", ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12.5px"
    fontWeight: 400
rounded:
  pill: "999px"
  card: "16px"
  control: "12px"
  sheet: "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "16px"
  xl: "20px"
components:
  button-danger:
    backgroundColor: "{colors.status-down}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    height: "46px"
    width: "100%"
    padding: "0 12px"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    height: "46px"
    padding: "0 12px"
  button-add:
    backgroundColor: "{colors.ink}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 16px"
  button-ghost:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "46px"
    padding: "0 12px"
  input-field:
    backgroundColor: "#fbfbf9"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "46px"
    width: "100%"
    padding: "0 12px"
  alert-card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.card}"
    padding: "14px"
  status-coin:
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    width: "46px"
    height: "46px"
---

# Design System: 公益站觀測

## Overview
**Creative North Star: 「通訊錄」**

面板是一本站台的聯絡錄：每個站台是一位聯絡人，字首圓形色幣先講狀態，清單把「需要處理」的站台排到最前，其餘按站台分組。它拒絕 uptime 圖表排成的儀表板，也拒絕行銷頁的裝飾；打開的工程師只要一眼知道哪一站、哪個模型現在能用。

色彩克制在灰白紙底與墨黑文字上，顏色只做狀態的工作：綠＝可用、紅＝不可用、琥珀＝恢復中、灰＝未檢查；藍圈只標記展開中的站台。版面是單欄手機優先，390×844 第一屏就包含警示卡與展開的模型列。

**Key Characteristics:**
- 站台＝聯絡人：字首色幣、站名、一行狀態副行。
- 「需要處理」永遠在「站台」之前，故障只有一枚全寬紅鈕。
- 純白圓角清單卡放在 #f5f5f2 灰白底，沒有陰影與漸層。
- 24 小時制時間與延遲用等寬數字（tabular）。

## Colors
中性色撐起整頁，狀態色只出現在色幣、按鈕、狀態字與通知上。

### Neutral
- **Ground（#f5f5f2）**：頁面底色，卡片的灰白紙面。
- **Card（#ffffff）**：警示卡、清單、底部面板。
- **Ink（#17181a）**：標題、正文、主要按鈕、膠囊。
- **Sub（#6b6e72）**：副行、欄位標籤、輸入框 placeholder、頁尾。
- **Hair（#e4e4df）**：清單分隔線、輸入框邊框。

### Status
- **Ok（#1f7a4d）**：可用色幣、模型的「可用」字、恢復通知標記。
- **Down（#c33b2b）**：不可用色幣、確認不可用按鈕、模型的「不可用」字、表單錯誤。
- **Recovering（#9a5b00）**：恢復中（指紋測試）色幣。
- **Unknown（#6f7377）**：未檢查色幣、輔助值。
- **Selected（#1f5fbf）**：展開中站台的色幣外圈、文字連結按鈕、鍵盤焦點框。
- **Notice（#e9f3ed 底，文字 #175c3a）**：恢復通知卡。

**The One Job Rule.** 顏色只標狀態、選取或連結；不拿來裝飾。

## Typography
**Display / Body Font:** Noto Sans TC（回首頁系統中文字體），繁體中文介面；標題 700、站名與按鈕 500。
**Numeric Font:** IBM Plex Mono，只用於時間、延遲與站台數字。

### Hierarchy
- **Title**（700, 30px, line-height 1.1）：頁首「公益站」。
- **Sheet Title**（700, 19px）：「新增站台」「編輯站台」「設定」。
- **Site name**（500, 16.5px／清單內 16px）：站台名稱。
- **Body**（400, 15px, line-height 1.45）：通知文字、表單輸入、空狀態內文。
- **Button**（500, 15px, letter-spacing 0.06em）：確認不可用、儲存。
- **Meta**（400, 12.5px）：站台副行、欄位標籤（12px／500／0.08em）、模型名稱（13.5px）。
- **Status word**（500, 12px）：模型列右側的可用／不可用。
- **Footer**（10.5px, letter-spacing 0.12em）：示範資料標示與設定入口。

## Layout
- 單欄容器：寬 100%，最大 520px 置中；≥720px 時最大 560px，兩側露出 #efefea 底與 1px 邊線。
- 頁面節奏：頁首左右 20px；分組標籤 14px 上、6px 下、左右 20px；卡片與清單左右 16px。
- 警示卡 padding 14px；清單列 padding 12px 14px；模型列縮排 66px（對齊站名）。
- 觸控目標：新增鈕 40px 高、主要按鈕 46px 高、文字連結按鈕 padding 4px 0 加上 18px 間距。
- 底部面板：貼底、寬 min(100%, 520px)、圓角 20px 20px 0 0、最高 88dvh 可捲動。

## Elevation & Depth
沒有陰影；層次靠灰白底與純白卡的明度差，以及 1px hairline 分隔。浮層（dialog）用 34% 墨色遮罩，不用模糊玻璃。

**Shadow Vocabulary**
- 無 box-shadow 常規 token；只有展開中的色幣外圈 `box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--blue)`，作為選取記號。

## Shapes
- 卡片、清單、通知：16px 圓角。
- 按鈕、輸入框、下拉：12px 圓角；頁首膠囊與文字連結：999px。
- 色幣：直徑 46px 的正圓（清單內 40px），字首單字居中。
- 底部面板：上方兩角 20px。

## Components
**Buttons**
- 主要行動（`確認不可用`）：全寬紅底白字、46px 高、12px 圓角、500 字重、0.06em 字距；按下時 0.99 縮放，送出中 opacity 0.6。
- 深色（`儲存`、`新增`、`新增第一個站台`）：墨黑底白字；頁首「新增」是 40px 高膠囊。
- 幽靈（`取消`、`立即檢查全部`、`載入示範資料`）：白底、1px hair 邊框。
- 文字連結：藍色 13px、無底，危險動作為紅字；刪除需要按兩次（「確認刪除？」）。

**Status coin**
- 46px（清單 40px）圓形色幣，白色字首字；狀態由底色＋同一列的狀態字共同表達，不只靠顏色。
- 展開中的站台色幣加藍圈，右側 chevron 旋轉 180 度。

**Alert card**
- 白底 14px 內距；上方為色幣＋站名＋副行（例：`不可用（未確認）· 14:15 起 · 2 次失敗`），下方為全寬紅色「確認不可用」。
- 已確認的站台排在警示卡下方的清單，副行 `不可用（已確認）· HH:MM 確認`，不再有按鈕。

**Site row**
- 整列是 button（aria-expanded），內含色幣、站名（可省略 ellipsis）、副行與 chevron。
- 展開後顯示模型列：模型 ID 左、狀態右（`可用 · 1.24s` 綠／`不可用 · 限流 429` 紅），底下是「編輯」「立即檢查」「刪除」文字按鈕。

**Recovery notice**
- 綠底圓角卡，左側 10px 綠點，文字例：`極光公益站 已於 14:30 可用`；不需要任何按鈕，15 分鐘後自動消失。

**Form fields**
- 標籤 12px 副色在上；輸入框 46px 高、#fbfbf9 底、1px hair 邊框、12px 圓角；focus 時邊框變墨黑。
- API Key 是 password 欄位，編輯時 placeholder 為「已儲存，留空不改」。
- 錯誤訊息紅字 13px 500，放在動作列上方。

## Do's and Don'ts

### Do:
- **Do** 把「需要處理」分組放在「站台」分組之前。
- **Do** 在每個狀態字旁保留文字（可用／不可用／恢復中／未檢查），不要只用顏色。
- **Do** 用 24 小時制 HH:MM 與等寬數字呈現檢查時間與延遲。
- **Do** 以 46px 高、12px 圓角的主要按鈕承載「確認不可用」。
- **Do** 在示範資料開啟時於頁尾標示「示範資料」。

### Don't:
- **Don't** 加入陰影、漸層或玻璃模糊來製造層次。
- **Don't** 在標題上方放 eyebrow／kicker。
- **Don't** 把狀態色用在裝飾或與狀態無關的區塊。
- **Don't** 用文字或數字去重現已儲存的 API Key（只顯示「已儲存，留空不改」）。
