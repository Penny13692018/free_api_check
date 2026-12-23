---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

# Surface brief: 公益站觀測 — 監控面板

## Scope
First surface: the monitoring panel (single page, `/`). Covers the status board, the model list per site, the alert/acknowledge flow, the recovery announcement, settings for Telegram and the add/edit site form for the three API formats. Out of scope for this surface: a landing page, multi-user accounts, billing.

## Mode
Operate. A working tool the engineer opens while coding, on a phone as often as on a desktop.

## Audience and job
One independent engineer: which AI API router is usable right now, and which models on it answer. He also leaves the desk, so the panel is half monitoring, half alarm clock.

## Outcome and success
- The board answers "is my router OK and which models work" in one look.
- A broken router raises an alert that stays loud until he confirms it; after confirmation it goes quiet but stays visible on the board.
- A recovered router passes a fingerprint test, flips to usable with the list of models that actually answered, and announces itself once with the time.

## States and transitions
- Site: `可用` / `不可用（未確認）` / `不可用（已確認）` / `恢復中（指紋測試）` / `未檢查`
- Model, per site: `可用` / `不可用` / `未知（站不可用）`
- Alert: open (until acknowledged), announced-once recovery, quiet.
- Empty: no sites yet → form teaches the three formats.
- Errors: bad URL, bad key, wrong format, timeout, rate-limited (with reason on the card).

## Constraints
- Traditional Chinese interface, 24-hour clock, 15-minute cadence with jitter.
- Checks look like real coding-client traffic: streaming SSE, client-style headers, a minimal coding prompt, `/models` discovery first.
- No Cloudflare Workers, no Freebuff Sites.
- API keys are write-only in the UI.
- Synthetic demo data must be labelled 示範資料.
- Mobile-first and minimal (user steer, re-roll round 2): phone portrait frame 390×844 is the first viewport; one-hand use, large touch targets, quiet surfaces.

## Open decisions
1. Alert channel: Telegram bot push with inline 「確認不可用」, plus the in-panel alert window.
2. Deployment target: develop locally first; deployment decided later.
3. Whether the panel needs a single password: no.

## Visual direction
Re-roll round 2 (safer register, steer: 簡約、手機方便), seed `seed:347e58fdf4fd2f9f`. User chose 「通訊錄」 (`grounded-contacts`) on the decision page; build path: code-led.

## Direction contract

**THESIS:** 面板是一本站台的通訊錄：每個站台是一位聯絡人，字首色幣先講狀態，清單把需要處理的站台排到最前；拒絕 uptime 圖表式的儀表板。

**OWN-WORLD:** 灰白紙底 #F5F5F2、純白圓角清單卡、墨黑 #17181A 文字；字首圓形色幣（綠 #1F7A4D 可用、紅 #C33B2B 不可用、琥珀 #B26A00 恢復中、灰 #8E9195 未檢查），藍圈 #1F5FBF 標記展開中的站台；Noto Sans TC 正文與 IBM Plex Mono 等寬數字。

**STORY:** 打開先看到「需要處理」的站台卡與唯一紅鈕「確認不可用」；按下後故障轉為安靜的已確認列；站台恢復時跳出一次綠字通知「XXX 已於 HH:MM 可用」；往下是站台清單，點一下展開實測可用的模型列。

**FIRST VIEWPORT:** 390×844：頂列大字「公益站」與黑色膠囊「＋ 新增」；副行「5 個站台 · 14:30 檢查 · 下次 14:45」；「需要處理」分組：紅色色幣站台卡與全寬紅鈕「確認不可用」，下方接已確認列；「站台」分組白色清單卡，選中站台帶藍圈並展開模型列（模型名＋可用／不可用）。

**FORM:** 通訊錄（grounded-contacts，第 2 輪重骰候選清單第 2 位，由使用者選定），seed:347e58fdf4fd2f9f。

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
