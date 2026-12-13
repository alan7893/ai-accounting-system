/** Static staff guide shown in 設定: which tab to use, and how the TB comes out balanced. */

type Case = {
  when: string;
  tab: string;
  entry: string;
  note: string;
  tone: "bank" | "cr" | "dr" | "boss" | "staff" | "cheque";
};

const CASES: Case[] = [
  {
    when: "公司銀行直接俾錢（扣賬卡、FPS／轉帳俾商戶、銀行收費、員工薪金）",
    tab: "銀行支出",
    entry: "Dr 費用科目 ／ Cr 銀行",
    note: "揀返付款嗰個銀行帳戶。有收據就影相，冇收據（例如銀行收費）照入，備註寫清楚。",
    tone: "bank",
  },
  {
    when: "董事用自己錢買公司嘢，公司唔即時還",
    tab: "Director C/A · Cr 董事代付",
    entry: "Dr 費用科目 ／ Cr Director C/A",
    note: "公司欠董事多咗。呢啲先係真正嘅費用，一定要有收據同揀啱性質。",
    tone: "cr",
  },
  {
    when: "董事過數入公司銀行（借錢俾公司、補返銀行結餘）",
    tab: "Director C/A · Cr 董事入錢",
    entry: "Dr 銀行 ／ Cr Director C/A",
    note: "唔係費用，亦唔係收入。揀收款嗰個銀行帳戶，性質會自動跟銀行。冇收據都得，用月結單做證明。",
    tone: "cr",
  },
  {
    when: "公司銀行過數俾董事（還錢、預支、每月「salary」過數）",
    tab: "Director C/A · Dr 公司付董事",
    entry: "Dr Director C/A ／ Cr 銀行",
    note: "唔係費用，只係減少公司欠董事。冇收據都得，用月結單做證明。",
    tone: "dr",
  },
  {
    when: "董事墊支，之後公司逐張用銀行還返俾董事",
    tab: "老闆 claim",
    entry: "Dr 費用科目 ／ Cr 銀行（還款嗰日填已付日期）",
    note: "未還就留空已付日期。如果其實係一筆過過數、唔係逐張還，就應該入 Director C/A。",
    tone: "boss",
  },
  {
    when: "員工自己墊錢，等公司報銷",
    tab: "員工 claim",
    entry: "Dr 費用科目 ／ Cr 應付員工 claim",
    note: "公司俾返錢之後填已付日期。",
    tone: "staff",
  },
  {
    when: "公司開支票俾人",
    tab: "支票",
    entry: "Dr 費用科目 ／ Cr 銀行",
    note: "開咗支票再填支票號碼同日期。",
    tone: "cheque",
  },
];

const FLOW: Array<{ title: string; body: string }> = [
  { title: "1. 收到單據／月結單", body: "影相或者上載 PDF；舊檔案喺「N 個檔案未對應」。" },
  { title: "2. AI 讀單", body: "讀到金額、日期、商戶、性質；太耐可以撳「停止辨識，手動輸入」。" },
  { title: "3. 揀邊個分頁", body: "睇下面「邊個俾錢」表：銀行支出／Director C/A（Cr 或 Dr）／老闆 claim／員工 claim／支票。" },
  { title: "4. 揀性質＝科目", body: "每張都要揀性質；冇揀就會喺 TB 變「未分類」。" },
  { title: "5. 對月結單", body: "「月結單」上載銀行月結單，每一行都要配到單據；冇單據嘅支出（例如過數俾董事）就新增一張。" },
  { title: "6. 年結調整", body: "董事酬金、核數費、折舊等年結分錄要入（見下面）。" },
  { title: "7. 睇 TB", body: "「TB」頁合計要係 0，冇未分類；銀行期末要等於月結單結餘。" },
];

const CHECKS: string[] = [
  "TB 最底合計係 0（每張單據都係一 Dr 一 Cr，期初本身平衡）。",
  "冇「未分類」行：撳入去睇明細，逐張補返性質。",
  "冇「冇發票日期」嘅警告：每張單據都要有日期。",
  "銀行期末＝月結單最後結餘。唔夾通常係：漏咗入數（收入）、漏咗過數俾董事（Dr）、或者入錯分頁。",
  "Director C/A 期末＝董事確認嘅數。每年年結要入董事酬金（見下面），唔係就會高估董事欠公司。",
  "期初結餘：每間公司要喺上一個年結日設定一次（而家 SA 用舊 Google Sheet 2025.11.30）。",
];

export function BookkeepingGuide() {
  return (
    <section className="panel rise card-pad guide">
      <details open>
        <summary className="guide-summary">
          <span className="page-title" style={{ fontSize: "1.2rem" }}>記帳指引</span>
          <span className="field-note">點樣入單、揀分頁，同點樣做到 TB 平衡</span>
        </summary>

        <h3 className="guide-h">流程</h3>
        <ol className="guide-flow">
          {FLOW.map((step, index) => (
            <li key={step.title} className="guide-step">
              <strong>{step.title}</strong>
              <span>{step.body}</span>
              {index < FLOW.length - 1 ? <span className="guide-arrow" aria-hidden="true">↓</span> : null}
            </li>
          ))}
        </ol>

        <h3 className="guide-h">邊個俾錢？入邊個分頁</h3>
        <div className="guide-cases">
          {CASES.map((item) => (
            <article key={item.tab} className={`guide-case tone-${item.tone}`}>
              <p className="guide-when">{item.when}</p>
              <p className="guide-tab">→ {item.tab}</p>
              <p className="guide-entry">{item.entry}</p>
              <p className="guide-note">{item.note}</p>
            </article>
          ))}
        </div>

        <h3 className="guide-h">董事出糧點入？</h3>
        <div className="guide-text">
          <p>
            每月「salary」過數俾董事：入 <strong>Director C/A · Dr</strong>（公司付董事）。呢個時候公司只係俾咗錢，未有費用。
          </p>
          <p>
            年結嗰日要再入一張 <strong>Director C/A · Cr</strong>：性質揀 <strong>Director&apos;s remuneration</strong>，金額＝全年董事酬金（同 IR56B 一樣）。
            即係 Dr 董事酬金／Cr Director C/A，用嚟抵銷成年嘅過數。
          </p>
          <p>
            <strong>未入呢張之前，Director C/A 會高估「董事欠公司」</strong>（全年過數都計咗做董事欠錢）。舊帳 23-24、24-25 都係咁做；25-26 仲未入。
          </p>
          <p>如果係經公司糧單、有強積金、直接出糧，就入「銀行支出」，性質揀 Director&apos;s remuneration，唔使經 Director C/A。</p>
        </div>

        <h3 className="guide-h">點樣做到 TB 平衡</h3>
        <ul className="guide-checks">
          {CHECKS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <p className="field-note">
          注意：網站暫時未有「收入／客戶入數」入口，所以收入科目只得期初，銀行期末會偏低，要另外處理。
        </p>
      </details>
    </section>
  );
}
