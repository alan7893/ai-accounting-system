export function natureKey(label: string): string {
  return label.trim().toLocaleLowerCase("en-US");
}

export function acceptSubmittedNature(input: {
  submitted: string | null | undefined;
  allowed: string[];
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
  allowed: string[];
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

function canonicalNature(value: string, allowed: string[]): string | null {
  const key = natureKey(value);
  return allowed.find((label) => natureKey(label) === key) ?? null;
}

function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}
