export type NatureChoice = {
  company_id?: number | null;
  account_code?: string | null;
  label: string;
};

export function natureKey(label: string): string {
  return label.trim().toLocaleLowerCase("en-US");
}

export function formatNature(nature: { account_code?: string | null; label: string }): string {
  const label = nature.label.trim();
  const code = nature.account_code?.trim();
  if (!code) return label;
  return `${code} ${label}`;
}

export function cleanAccountCode(
  value: string,
): { ok: true; account_code: string } | { ok: false; reason: string } {
  const account_code = value.trim();
  if (!account_code) return { ok: false, reason: "請輸入科目編號。" };
  if ([...account_code].length > 32) return { ok: false, reason: "科目編號不可超過 32 字。" };
  if (!/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(account_code)) {
    return { ok: false, reason: "科目編號只可使用英數、連字號或句點。" };
  }
  return { ok: true, account_code };
}

export function acceptSubmittedNature(input: {
  submitted: string | null | undefined;
  allowed: Array<string | NatureChoice>;
  existing?: string | null;
}): { ok: true; nature: string | null } | { ok: false; error: string } {
  const submitted = clean(input.submitted);
  if (!submitted) return { ok: true, nature: null };

  const canonical = canonicalNature(submitted, input.allowed);
  if (canonical) return { ok: true, nature: canonical };

  const existing = input.existing ?? null;
  if (existing && natureKey(existing) === natureKey(submitted)) {
    return { ok: true, nature: existing };
  }

  return { ok: false, error: "性質須從設定的清單選擇，不能自行輸入新名稱。" };
}

export function resolveExtractedNature(input: {
  rawNature: string | null;
  rawSuggestion: string | null;
  allowed: Array<string | NatureChoice>;
}): { nature: string | null; suggestion: string | null; mismatch: boolean } {
  const rawNature = clean(input.rawNature);
  const rawSuggestion = clean(input.rawSuggestion);
  const matched = rawNature ? canonicalNature(rawNature, input.allowed) : null;
  if (matched) {
    return { nature: matched, suggestion: null, mismatch: false };
  }

  if (rawSuggestion) {
    const suggestedMatch = canonicalNature(rawSuggestion, input.allowed);
    if (suggestedMatch) {
      return { nature: suggestedMatch, suggestion: null, mismatch: false };
    }
  }

  const suggested = rawSuggestion ?? rawNature;
  if (!suggested) {
    return { nature: null, suggestion: null, mismatch: false };
  }

  return { nature: null, suggestion: suggested, mismatch: true };
}

export function natureMismatchMessage(suggestion: string | null): string {
  const trimmed = suggestion?.trim() ?? "";
  if (!trimmed) {
    return "自動配對性質失敗，未寫入性質。模型沒有選到清單上的性質。";
  }
  return `自動配對性質失敗，未寫入性質。模型建議「${trimmed}」，但此名稱不在性質清單，系統不會自動新增。可到設定考慮加入後再選擇。`;
}

function canonicalNature(value: string, allowed: Array<string | NatureChoice>): string | null {
  const choices = allowed.map(asChoice);
  const key = looseKey(value);
  const byLabel = choices.find((choice) => looseKey(choice.label) === key);
  if (byLabel) return byLabel.label;
  const byDisplay = choices.find((choice) => choice.account_code && looseKey(formatNature(choice)) === key);
  if (byDisplay) return byDisplay.label;
  const byCode = choices.find((choice) => choice.account_code && looseKey(choice.account_code) === key);
  if (byCode) return byCode.label;
  return null;
}

/** The natures one company can use. A company with no list gets an empty list. */
export function naturesForCompany<T extends string | NatureChoice>(
  natures: T[],
  companyId: number | string | null | undefined,
): T[] {
  const id = companyId == null || companyId === "" ? null : Number(companyId);
  if (id == null || Number.isNaN(id)) return [];
  return natures.filter((item) => typeof item !== "string" && item.company_id === id);
}

function asChoice(item: string | NatureChoice): NatureChoice {
  return typeof item === "string" ? { label: item } : item;
}

function looseKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}
