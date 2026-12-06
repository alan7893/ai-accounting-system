# GreedNews 帳簿（invoice.greednews.com）

私人收據／發票記帳系統，供 Alan Li（香港）本機或日後 VPS 使用。  
UI 為繁體中文。目標網域 `invoice.greednews.com`（DNS／正式部署不在本 PR 範圍）。

## 功能（MVP）

- 公司資料：名稱、商業登記號碼（BR）、稅務編號、備註
- 手機友善上傳：拍照／相簿／拖放收據或發票
- 可選自動辨識（OpenAI Vision）：公司、金額、發票日期、貨幣等；**無 API key 時不假裝辨識**，完整手動流程仍可用
- **發票日期**（`document_date`）是單據上印的日期
- **報銷日**（Claim day，`claim_day`）是相片拍攝當日，以香港時間計算；有 EXIF 就讀取，沒有就手動填。不會用檔案儲存時間，也不會跟發票日期混在一起
- **性質**手動填寫，不會自動分類
- **報銷狀態**為未報銷或已報銷。首次標成已報銷的時間會保留，之後再切換也不改寫
- 儲存前可核對、修正欄位
- 單據列表可依公司、發票日期、報銷日、金額範圍、報銷狀態、關鍵字篩選；另可選完全相符或相近（公司名稱／性質，金額 ±10% 且最少相差 $1）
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
4. 核對公司、發票日期、報銷日、性質與金額後儲存
5. 在 **單據** 列表篩選、切換報銷狀態、查看已連結檔案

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

# 新增單據（含檔案）
curl -b /tmp/invoice.jar -X POST http://localhost:3000/api/entries \
  -F company_id=1 \
  -F amount=88.5 \
  -F currency=HKD \
  -F document_date=2026-03-01 \
  -F claim_day=2026-03-02 \
  -F nature=交通 \
  -F claim_status=unclaimed \
  -F file=@./path/to/receipt.jpg

# 列表／篩選
curl -b /tmp/invoice.jar 'http://localhost:3000/api/entries?companyId=1&amountMin=1'
```

健康檢查（無需登入）：`GET /api/health`

## 安全備註

- 此 MVP 適合個人本機／受信任 VPS，不是多人 SaaS
- 密碼為單一共享存取碼；請使用夠長的 `SESSION_SECRET`
- 生產環境建議 HTTPS（例如 Cloudflare 反向代理）

## 之後部署（本 PR 不做）

日後可在 VPS 上 `npm run build && npm start`（或 process manager），再以 Cloudflare 指到 `invoice.greednews.com`。DNS 與正式上線步驟刻意排除在本次變更之外。
