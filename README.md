# GreedNews 帳簿（invoice.greednews.com）

私人收據／發票記帳系統，供 Alan Li（香港）本機或日後 VPS 使用。  
UI 為繁體中文。目標網域 `invoice.greednews.com`（DNS／正式部署不在本 PR 範圍）。

## 功能（MVP）

- 公司資料：名稱、商業登記號碼（BR）、稅務編號、備註
- 手機友善上傳：拍照／相簿／拖放收據或發票
- 可選自動辨識（OpenAI Vision）：公司、金額、發票日期、貨幣等；**無 API key 時不假裝辨識**，完整手動流程仍可用
- **發票日期**（`document_date`）是單據上印的日期
- **報銷日**（`claim_day`）是相片拍攝當日，以香港時間計算；有 EXIF 就讀取，沒有就手動填。不會用檔案儲存時間，也不會跟發票日期或報銷日期混在一起
- **報銷日期**（`reimbursement_date`）是你提交或完成報銷的日子。填了就是已報銷，留空就是未報銷。列表可依這個日期排序（沒有日期的排在最後）
- **性質**只可從「設定」裡你自己建立的清單選擇，單據表格不能臨時打一個新名稱。自動辨識只會從這份清單配對；對不上就留空，並在畫面上顯示警告和模型想到的名稱，不會把建議寫進性質，也不會自動新增
- 首次寫入報銷日期時，內部仍會記下 `claimed_at`（首次報銷時間）。之後改日期或清空都不會改寫這個時間。畫面上的操作是日期欄，不是「標為已報銷」開關
- 儲存前可核對、修正欄位
- 單據列表可依公司、發票日期、報銷日、金額範圍、報銷狀態（由報銷日期決定）、關鍵字篩選，並可改以報銷日期排序；另可選完全相符或相近（公司名稱／性質，金額 ±10% 且最少相差 $1）
- 上傳檔案持久化並與單據連結（SQLite + 本機 `data/`）
- 簡單私人密碼登入（環境變數，不寫死真實憑證）

## 技術架構

- **Next.js（App Router）+ TypeScript + React**
- **SQLite**（`better-sqlite3`）存放公司與單據
- 上傳檔案存於 `DATA_DIR/uploads/`
- 自動辨識：`OPENAI_API_KEY`（可選）
- 適合之後放在 VPS、前面再掛 Cloudflare

## 快速開始

### 1. 安裝

```bash
npm install
```

### 2. 環境變數

```bash
cp .env.example .env.local
```

編輯 `.env.local`：

| 變數 | 必填 | 說明 |
| --- | --- | --- |
| `APP_PASSWORD` | 是 | 登入密碼（請自訂強密碼） |
| `SESSION_SECRET` | 是 | 簽署 session cookie 的長隨機字串 |
| `OPENAI_API_KEY` | 否 | 有則啟用圖片自動辨識；沒有則僅手動輸入 |
| `OPENAI_VISION_MODEL` | 否 | 預設 `gpt-4o-mini` |
| `DATA_DIR` | 否 | 資料目錄，預設 `./data` |

**切勿**把真實密碼、API key 或財務文件 commit 進 git。`.env*` 與 `data/` 已在 `.gitignore`。

### 3. 本機執行

```bash
npm run dev
```

瀏覽器開啟 [http://localhost:3000](http://localhost:3000)，用 `APP_PASSWORD` 登入。

正式模式：

```bash
npm run build
npm start
```

## 建議操作流程

1. **公司**頁新增公司（至少一間）
2. **新增單據** → 上傳／拍照
3. 若已設定 `OPENAI_API_KEY`，按「自動辨識」；否則手動填寫
4. 到 **設定** 加入會用到的性質
5. 核對公司、發票日期、報銷日、報銷日期、性質與金額後儲存
6. 在 **單據** 列表篩選、填寫或清空報銷日期、依報銷日期排序、查看已連結檔案

## 報銷日期與舊資料

啟動時，仍標記為已報銷、而且有 `claimed_at`、但還沒有報銷日期的單據，會把 `claimed_at` 轉成香港日曆日，寫進 `reimbursement_date`。例如 `2026-02-01T16:30:00Z` 會變成 `2026-02-02`。`claimed_at` 本身保留，不當成畫面上的開關。

這段遷移刻意保守：

- 未報銷的單據維持空白，就算以前切換過、因此留有 `claimed_at`，也不會被填上報銷日期
- 已經有報銷日期的列不會被覆寫
- 使用者清空報銷日期後，狀態變成未報銷；之後再開程式也不會用 `claimed_at` 把日期填回去
- 不會拿報銷日或發票日期來填報銷日期
- 已報銷但 `claimed_at` 缺失或無法解析時，無法還原日子，報銷日期留空，該筆視為未報銷。正常使用不會出現這種列，因為舊版第一次標成已報銷時一定會寫入 `claimed_at`

## 性質清單與自動辨識

「設定」頁可以新增、列出、重新命名和刪除性質。重新命名會一併更新已經使用該名稱的單據。若仍有單據使用，刪除會被拒絕，單據上的舊名稱會保留，並在修改單據時以「不在清單」顯示，直到你改選或在設定裡加回同名項目。

自動辨識（`OPENAI_API_KEY`，模型用 `OPENAI_VISION_MODEL`）只會在回覆完全對上現有清單時填入性質。對不上時，新增單據頁會出現醒目的警告：「自動配對性質失敗，未寫入性質。」若模型有想到名稱，警告會寫出該建議，並說明系統不會自動新增，可到設定考慮加入後再選。建議文字不會存成性質。

## 測試／煙測

不需 OpenAI key 的煙測（建立公司 → 存假收據圖 → 儲存單據並篩選）：

```bash
npm test
npm run test:smoke
```

成功會輸出 `SMOKE_OK`。

手動 HTTP 煙測（先 `npm run dev`，並已設定 `.env.local`）：

```bash
# 登入（把 cookie 存下來）
curl -c /tmp/invoice.jar -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"password":"你的APP_PASSWORD"}'

# 新增公司
curl -b /tmp/invoice.jar -X POST http://localhost:3000/api/companies \
  -H 'content-type: application/json' \
  -d '{"name":"示範公司","br_number":"12345678"}'

# 新增性質（單據只能選已建立的名稱）
curl -b /tmp/invoice.jar -X POST http://localhost:3000/api/natures \
  -H 'content-type: application/json' \
  -d '{"label":"交通"}'

# 新增單據（含檔案）。留空 reimbursement_date 就是未報銷。
curl -b /tmp/invoice.jar -X POST http://localhost:3000/api/entries \
  -F company_id=1 \
  -F amount=88.5 \
  -F currency=HKD \
  -F document_date=2026-03-01 \
  -F claim_day=2026-03-02 \
  -F reimbursement_date=2026-03-04 \
  -F nature=交通 \
  -F file=@./path/to/receipt.jpg

# 列表／篩選，並依報銷日期由新到舊排序
curl -b /tmp/invoice.jar 'http://localhost:3000/api/entries?companyId=1&amountMin=1&sort=reimbursement_date&order=desc'
```

健康檢查（無需登入）：`GET /api/health`

## 安全備註

- 此 MVP 適合個人本機／受信任 VPS，不是多人 SaaS
- 密碼為單一共享存取碼；請使用夠長的 `SESSION_SECRET`
- 生產環境建議 HTTPS（例如 Cloudflare 反向代理）

## 之後部署（本 PR 不做）

日後可在 VPS 上 `npm run build && npm start`（或 process manager），再以 Cloudflare 指到 `invoice.greednews.com`。DNS 與正式上線步驟刻意排除在本次變更之外。
