export type SearchableEntry = {
  company_name?: string | null;
  nature?: string | null;
  vendor_name?: string | null;
  invoice_number?: string | null;
  description?: string | null;
  amount: number;
};

export type TextAmountQuery = {
  mode: "exact" | "similar";
  wording?: string | null;
  amount?: number | null;
};

const EXACT_FIELDS = [
  "company_name",
  "nature",
  "vendor_name",
  "invoice_number",
  "description",
] as const;

export function similarAmountTolerance(queryAmount: number): number {
  const magnitude = Number.isFinite(queryAmount) ? Math.abs(queryAmount) : 0;
  const tolerance = Math.max(magnitude * 0.1, 1);
  return Math.round(tolerance * 100) / 100;
}

export function matchesTextAndAmount(entry: SearchableEntry, query: TextAmountQuery): boolean {
  const wording = query.wording?.trim() ?? "";
  const hasWording = wording.length > 0;
  const hasAmount =
    query.amount !== undefined && query.amount !== null && Number.isFinite(query.amount);

  if (query.mode === "exact") {
    if (hasWording && !exactWording(entry, wording)) return false;
    if (hasAmount && !exactAmount(entry.amount, query.amount as number)) return false;
    return true;
  }

  if (hasWording && !similarWording(entry, wording)) return false;
  if (hasAmount && !similarAmount(entry.amount, query.amount as number)) return false;
  return true;
}

function exactWording(entry: SearchableEntry, wording: string): boolean {
  const expected = exactKey(wording);
  if (!expected) return true;
  return EXACT_FIELDS.some((field) => exactKey(entry[field] ?? "") === expected);
}

function similarWording(entry: SearchableEntry, wording: string): boolean {
  return isSimilarText(wording, entry.company_name) || isSimilarText(wording, entry.nature);
}

function exactAmount(entryAmount: number, queryAmount: number): boolean {
  return toCents(entryAmount) === toCents(queryAmount);
}

function similarAmount(entryAmount: number, queryAmount: number): boolean {
  const difference = Math.abs(toCents(entryAmount) - toCents(queryAmount));
  return difference <= toCents(similarAmountTolerance(queryAmount));
}

function isSimilarText(query: string, candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const left = similarKey(query);
  const right = similarKey(candidate);
  if (!left || !right) return false;
  if (left === right || right.includes(left) || left.includes(right)) return true;
  return diceCoefficient(left, right) >= 0.5;
}

function exactKey(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-HK");
}

function similarKey(value: string): string {
  return exactKey(value).replace(/[\s\p{P}\p{S}]+/gu, "");
}

function diceCoefficient(left: string, right: string): number {
  if (left.length < 2 || right.length < 2) return 0;
  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  let leftCount = 0;
  let overlap = 0;
  for (const [gram, count] of leftGrams) {
    leftCount += count;
    overlap += Math.min(count, rightGrams.get(gram) ?? 0);
  }
  let rightCount = 0;
  for (const count of rightGrams.values()) rightCount += count;
  if (leftCount + rightCount === 0) return 0;
  return (2 * overlap) / (leftCount + rightCount);
}

function bigrams(value: string): Map<string, number> {
  const grams = new Map<string, number>();
  for (let index = 0; index < value.length - 1; index += 1) {
    const gram = value.slice(index, index + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

function toCents(amount: number): number {
  return Math.round(amount * 100);
}
