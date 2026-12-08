# 員工 Claim／老闆 Claim／支票 — 設計規格

| 項目 | 內容 |
| --- | --- |
| 產品 | invoice（`inv.greednews.com`）— Alan Li 私人香港簿記 |
| 文件日期 | 2026-12-08 |
| 分支基底 | `cursor/invoice-mvp-a8eb` |
| 狀態 | 已批准（Alan）；本文件僅為設計規格，不含實作 |
| 範圍 | 資料模型、遷移、入數 UI、報告；不含銀行對帳 |

---

## 1. 背景與現況

現有 MVP 為 **Next.js + SQLite**，已支援：

- **公司**（`companies`）與 **支出性質**（`natures`）
- 單一 **`entries`** 表：發票／收據上傳、DeepSeek OCR 擷取、共用 `APP_PASSWORD` 登入
- **支付來源** `payment_source`：`bank`｜`director`
- **已付狀態**：`reimbursement_date` 有值＝已報銷／已付；空＝未付
- 相關欄位：`claim_day`、`claim_status`、`claimed_at`、`counter_account_code`／`counter_account_name`、附件與 `drive_file_id`

目前「銀行出帳」與「董事墊支」共用同一張 `entries` 表，靠 `payment_source` 區分。實際操作上需要三種獨立流程：

1. **員工 claim**（員工報銷）
2. **老闆 claim**（董事／老闆墊支）
3. **支票**（已開出之支票；未開票不建檔）

本規格把三種業務拆成三張獨立表，並把「入數」與「報告」分開。

---

## 2. 已批准決策

以下決策已由 Alan 確認，實作時不得改為其他方案而未再批准：

1. **Approach B**：用**獨立表**，不在 `entries` 上加欄位擴充三種業務。
2. **三張表**：`employee_claims`、`boss_claims`、`cheques`。員工與老闆**不合併**成一張 claim 表。
3. **姓名為每列自由文字**：不設員工／老闆主檔；v1 **不做**多使用者帳號／角色。
4. **先有發票／收據影像**；支票號碼與支票日期只在**支票已開出後**才填。**未開出的支票不建記錄**。
5. **三種類型共用同一套「已付」語意**：單一手動欄位 `paid_at`（意義等同今日的 `reimbursement_date`）。有值＝已付／已對到；空＝未付。
6. **入數（data entry）與報告（report UI）分開**；報告走 `/reports`。
7. **遷移既有 `entries`**：`payment_source = director` → `boss_claims`；`payment_source = bank` → `cheques`（支票號碼／日期留空；`paid_at` 取自 `reimbursement_date`；保留銀行帳戶代碼與名稱）。
8. **銀行月結單匯入／自動對帳／銀行手續費：本版本明確不在範圍**；之後可再調。

---

## 3. 命名衝突說明

現有程式把「報銷狀態」相關邏輯稱作 **claim**：

| 現有名稱 | 含義 |
| --- | --- |
| `claim_day` | 報銷日（計劃／歸屬日，未必等於已付日） |
| `claim_status` | `unclaimed`／`claimed`（由 `reimbursement_date` 派生） |
| `claimed_at` | 標記為已報銷的時間戳 |
| `reimbursement_date` | 已付／已報銷日期（有值＝已付） |

新表名稱 `employee_claims`／`boss_claims` 中的 **claim** 指的是**業務單據類型**（員工報銷單、老闆墊支單），不是舊的 `claim_status` 狀態機。

**新規格偏好：**

- 以 **`paid_at`** 表達已付狀態（取代新表上的 `reimbursement_date`／`claim_status`／`claimed_at` 三件套）。
- 列表與報告以「`paid_at` 是否為空」判斷未付／已付，不再為新表引入 `claim_status` 欄位。
- `claim_day` 可在 `employee_claims`（及需要時的其他表）保留為「報銷歸屬日」；語意與現有 `claim_day` 一致，**不要**與 `paid_at` 混用。
- 程式碼／文件書寫時：舊 `entries` 仍可沿用既有 claim 詞彙；新模組用「員工 claim／老闆 claim／支票」與 `paid_at`，避免把 `claim_status` 搬進新表。

---

## 4. 目標與成功標準

### 4.1 目標

- 三種業務各自入數、各自列表、共用 OCR 上傳流程。
- 報告頁可按月份與公司彙總三種金額、未付／已付筆數，以及按性質、按來源（員工／老闆／支票）拆解。
- 既有 `entries` 可完整遷移，遷移後業務寫入改走新表。

### 4.2 成功標準

- 遷移後：原 `director` 列全部出現在 `boss_claims`；原 `bank` 列全部出現在 `cheques`；`paid_at` 與原 `reimbursement_date` 一致；銀行帳戶代碼／名稱保留。
- 使用者可從三個入口建檔；未開支票無法（亦不應）建立支票列。
- `/reports` 在指定月份＋公司下顯示三種合計與明細，**不含**銀行對帳單比對。
- 本 PR／本階段若只提交本設計文件，則以文件路徑與內容齊全為完成條件；應用程式碼屬後續實作。

---

## 5. 資料模型

### 5.1 共用主檔（沿用）

- **`companies`**：公司主檔，三張新表皆以 `company_id` 外鍵參照。
- **`natures`**：支出性質；新表以文字 `nature`（或對應現有 label）儲存，與現況一致，v1 不強制改為 `nature_id`。

### 5.2 共用單據欄位（三表皆有或可有）

下列欄位語意與現有 `entries` 對齊，方便遷移與 OCR：

| 欄位 | 說明 |
| --- | --- |
| `company_id` | 所屬公司 |
| `amount` | 金額 |
| `currency` | 貨幣（預設 `HKD`） |
| `document_date` | 單據日期 |
| `invoice_number` | 發票／單號 |
| `vendor_name` | 供應商／商戶 |
| `description` | 摘要 |
| `nature` | 支出性質 |
| `paid_at` | 已付日期；空＝未付；有值＝已付／已對到（等同舊 `reimbursement_date`） |
| `file_path` / `file_name` / `mime_type` | 本地附件 |
| `extraction_status` | OCR 狀態（如 `manual`／`extracted`／`unavailable`） |
| `drive_file_id` | Google Drive 備份檔案 ID（若該類型有附件備份） |
| `created_at` / `updated_at` | 時間戳 |
| `legacy_entry_id` | 可選；遷移時保留來源 `entries.id`，便於核對 |

附件欄位統稱 `file_*`；OCR 相關統稱 `extraction_*`（至少包含 `extraction_status`；若日後加 raw JSON 等，屬實作細節，不改變本規格的業務邊界）。

### 5.3 `employee_claims`（員工 claim）

| 欄位 | 必填 | 說明 |
| --- | --- | --- |
| `id` | 是 | 主鍵 |
| `employee_name` | 是 | 員工姓名（自由文字；無員工主檔） |
| `company_id` | 是 | 公司 |
| `amount` / `currency` | 是／是 | 金額與貨幣 |
| `document_date` | 建議 | 單據日期 |
| `invoice_number` / `vendor_name` / `description` / `nature` | 否 | 單據欄位 |
| `claim_day` | 否 | 報銷歸屬日（沿用現有語意） |
| `paid_at` | 否 | 已付日 |
| `file_*` / `extraction_*` / `drive_file_id` | 否 | 附件與 OCR |
| `legacy_entry_id` | 否 | 遷移溯源（本表主要承接新建員工單；舊資料多數不會落入此表） |
| `created_at` / `updated_at` | 是 | 時間戳 |

**業務規則：** 先上傳發票／收據；姓名每列自填。標記已付只寫 `paid_at`（快捷可填今日）。

### 5.4 `boss_claims`（老闆 claim）

| 欄位 | 必填 | 說明 |
| --- | --- | --- |
| `id` | 是 | 主鍵 |
| `boss_name` | 是 | 老闆／董事姓名（自由文字） |
| `company_id` 及共用單據欄位 | 同 §5.2 | 與員工 claim 相同的單據語意 |
| `counter_account_code` / `counter_account_name` | 否（建議有） | Director C/A 等對應科目；遷移自舊 `entries` |
| `paid_at` | 否 | 已付日 |
| 附件與 OCR 欄位 | 否 | 同共用 |
| `legacy_entry_id` | 否 | 遷移溯源 |
| `created_at` / `updated_at` | 是 | 時間戳 |

**遷移對應：** 舊 `payment_source = director` → 本表。`boss_name` 優先取 `counter_account_name`；若空則用 `"Director"`。

### 5.5 `cheques`（支票）

| 欄位 | 必填 | 說明 |
| --- | --- | --- |
| `id` | 是 | 主鍵 |
| `writer_name` | 是 | 開票人姓名（自由文字） |
| `cheque_number` | **可空** | 支票號碼；僅支票已開出後填寫 |
| `cheque_date` | **可空** | 支票日期；僅支票已開出後填寫 |
| `bank_account_code` / `bank_account_name` | 建議有 | 銀行帳戶；對應舊 `counter_account_*`（bank） |
| `company_id` 及共用單據欄位 | 同 §5.2 | 發票／收據側資料 |
| `paid_at` | 否 | 已付／已在銀行見到的日期 |
| 附件與 OCR | 否 | 收據／發票附件；**不要求**必須另存支票影像 |
| `legacy_entry_id` | 否 | 遷移溯源 |
| `created_at` / `updated_at` | 是 | 時間戳 |

**業務規則：**

- 先有發票／收據影像與金額等資料；**未開出支票不建列**。
- `cheque_number`／`cheque_date` 可為 null（例如遷移自舊 bank 入數、尚未補支票資料）；正式「已開支票」流程應在開票後填入。
- 銀行帳戶代碼／名稱在遷移與入數時都要能保留，方便之後對帳（對帳本身不在 v1）。

### 5.6 已付語意（三種共用）

| `paid_at` | 意義 |
| --- | --- |
| `NULL` 或空字串 | 未付 |
| 有日期（建議 `YYYY-MM-DD`） | 已付／已找到／已報銷 |

UI 快捷：「標記為今日已付」＝寫入香港當日日期至 `paid_at`。清除已付＝將 `paid_at` 置空。不另存 `claim_status`。

### 5.7 與舊 `entries` 的關係

| 舊 `payment_source` | 新表 |
| --- | --- |
| `director` | `boss_claims` |
| `bank` | `cheques` |
| （無對應） | 新建的 `employee_claims` 僅服務新流程；舊表沒有獨立「員工」來源 |

遷移完成並驗證後：`entries` **停止寫入**（改為唯讀封存，或核對無誤後再 drop）。讀取歷史若仍需要，可暫時保留唯讀 API／匯出，但不作為新入數目標。

---

## 6. 遷移計劃

### 6.1 前置

1. **先備份資料庫檔案**（完整檔案複製，含時間戳檔名），確認備份可還原後才跑遷移。
2. 記錄遷移前 `entries` 列數、按 `payment_source` 分組計數、已付／未付計數、金額加總，作為核對基準。

### 6.2 對應規則

**`payment_source = 'director'` → `boss_claims`**

- `boss_name` ← `counter_account_name`；若空 → `"Director"`
- `counter_account_code`／`counter_account_name` ← 原值
- `paid_at` ← `reimbursement_date`
- 其餘單據、附件、OCR、`drive_file_id`、`company_id`、金額等欄位一對一複製
- `legacy_entry_id` ← `entries.id`（或採「保留相同 id」策略：新表 id 與舊 id 對齊；兩者擇一，全庫一致即可。建議至少寫入 `legacy_entry_id`，方便核對與回滾）

**`payment_source = 'bank'` → `cheques`**

- `writer_name` ← 合理預設（例如帳戶名稱、或固定 `"Bank"`／開票人後補）；遷移時以可追溯為先，允許之後人手改正
- `cheque_number`、`cheque_date` ← **空**
- `bank_account_code`／`bank_account_name` ← 原 `counter_account_code`／`counter_account_name`
- `paid_at` ← `reimbursement_date`
- 其餘欄位同上；`legacy_entry_id` ← `entries.id`

**不遷移至 `employee_claims`：** 舊資料沒有獨立員工來源；員工表從新入數開始累積。

### 6.3 驗證

遷移腳本須在同一交易或可重跑策略下完成，並驗證：

- 來源列數＝目標插入列數（director 數＝boss 插入數；bank 數＝cheques 插入數）
- 抽樣比對 `amount`、`company_id`、`paid_at`、帳戶代碼
- 附件路徑仍可讀；`drive_file_id` 未丟失

### 6.4 遷移後

- 應用程式改為只寫入三張新表。
- `entries`：標記為唯讀封存；或驗證通過且備份保留後再 drop。
- 舊列表／舊 API 若暫留，僅供核對，不得再作為正式入數入口。

### 6.5 回滾

以遷移前資料庫備份整檔還原。因採新表寫入，回滾時需一併還原程式版本或關閉新入口，避免寫入幽靈資料。

---

## 7. 入數 UI

### 7.1 三個入口

| 入口 | 目標表 | 主要必填／重點欄位 |
| --- | --- | --- |
| 員工 claim | `employee_claims` | `employee_name`、公司、金額、單據／附件 |
| 老闆 claim | `boss_claims` | `boss_name`、公司、金額、可選 Director C/A |
| 支票 | `cheques` | `writer_name`、公司、金額、銀行帳戶；支票號／日期於開票後填 |

導航與文案使用上述中文標籤；路由可由實作決定（例如 `/employee-claims/new`、`/boss-claims/new`、`/cheques/new`），但必須三入口分離，不得再靠單一表單的 `payment_source` 切換假裝三種業務。

### 7.2 共用 OCR 上傳流程

沿用現有「上傳 → DeepSeek 擷取 → 使用者確認欄位 → 儲存」流程：

- 三種入口共用同一套擷取 API／元件行為（公司、金額、日期、單號、商戶、摘要、性質建議）。
- 儲存時寫入對應新表，而非 `entries`。
- 支票入口：上傳的是**發票／收據**；支票號與支票日期為手動欄位，開票後才填。

### 7.3 列表

- **分頁籤（tabs）**：員工 claim｜老闆 claim｜支票（或等價的三列表）。
- **篩選**：未付／已付（依 `paid_at`）、月份、公司；可再加搜尋字串（姓名、商戶、單號等）。
- **標記已付**：寫入 `paid_at`；提供「今日」快捷；可清除已付。
- 列表與入數同屬「入數」產品區；**報告**另見 §8，不混在同一頁當唯一彙總介面。

### 7.4 權限

v1 維持單一 `APP_PASSWORD`；無多使用者、無依員工隔離資料。

---

## 8. 報告 `/reports`

### 8.1 篩選

- **月份**（香港時區語意與現有期間工具一致）
- **公司**（單一公司或「全部」，實作可選；規格要求至少支援按公司過濾）

### 8.2 彙總內容

- 三種業務各自**合計金額**（員工／老闆／支票）
- **未付／已付筆數**（依 `paid_at`）
- **按性質（nature）拆解**
- **按來源拆解**：員工 claim／老闆 claim／支票
- **明細表**：列出符合篩選的列（含類型、姓名、金額、單據日、`paid_at`、公司、性質等）

### 8.3 明確不做

- **不做**銀行月結單比對、CSV／PDF 匯入對帳、自動勾銷。
- 報告只反映系統內已入數資料的加總與明細。

---

## 9. 非目標（本版本）

- 多使用者登入／角色權限
- 員工或老闆主檔（staff directory）
- 銀行月結單 CSV／PDF 匯入與自動對帳
- 銀行手續費專用流程
- 強制保存支票正面／背面影像
- 修改其他 greednews 網站
- 在本設計階段實作應用程式碼、schema migration 腳本或 UI（本文件只定規格）

---

## 10. 開放風險與緩解

| 風險 | 說明 | 緩解 |
| --- | --- | --- |
| 命名混淆 | 舊 `claim_*` 與新 `*_claims` 表易混 | 文件與程式註解標明；新表用 `paid_at`；程式模組分目錄 |
| 遷移身份缺省 | 舊 bank 列無「開票人」；director 列無獨立「老闆姓名」 | 用帳戶名稱或 `"Director"`／可改正預設；保留 `legacy_entry_id` |
| 支票欄位空值 | 遷移後大量 `cheque_number`／`cheque_date` 為空 | 接受為過渡狀態；列表標示「未填支票資料」；禁止為「未開票」新建列 |
| 雙寫或漏寫 | 遷移期間舊新入口並存 | 遷移完成後關閉對 `entries` 的寫入；上線檢查清單驗證 |
| 附件與 Drive | 路徑或 `drive_file_id` 遷移遺失 | 遷移前後計數與抽樣開啟檔案；備份可還原 |
| 報告月份邊界 | `document_date`／`paid_at`／`claim_day` 何者歸月 | 報告預設以單據月（`document_date`）為主篩選，並在 UI 標明；已付統計可另顯示依 `paid_at` 的視圖或欄位說明，避免 silently 混用 |
| 範圍膨脹 | 對帳、手續費、主檔易被夾帶進 v1 | 本文件 §9 為硬邊界；對帳列為後續版本 |

---

## 11. 建議實作順序（供後續 PR，非本文件交付物）

1. 備份 DB → 建立三表 → 遷移腳本＋核對報告  
2. 入數 API／表單三入口＋共用 OCR  
3. 列表分頁籤、篩選、`paid_at` 標記  
4. `/reports` 彙總與明細  
5. 關閉 `entries` 寫入；觀察期後決定封存或 drop  

本文件本身的交付物僅為：

`docs/superpowers/specs/2026-12-08-employee-claims-cheques-design.md`

---

## 12. 摘要

採用 **Approach B**：`employee_claims`、`boss_claims`、`cheques` 三表分離；姓名自由文字；先單據影像、後補支票號／日期；統一以 `paid_at` 表示已付；入數與 `/reports` 分開；舊 `director`→老闆、`bank`→支票並保留銀行帳戶；銀行對帳本版不做。注意舊「claim 狀態」詞彙與新「claim 單據表」的命名碰撞，新規格以 `paid_at` 為準。
