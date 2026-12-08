export type ListFilterFields = {
  claimStatus: string;
  dateFrom: string;
  dateTo: string;
  claimDayFrom: string;
  claimDayTo: string;
  amountMin: string;
  amountMax: string;
  sort: string;
};

function span(title: string, from: string, to: string) {
  const left = from.trim();
  const right = to.trim();
  if (!left && !right) return null;
  return `${title} ${left || "…"} → ${right || "…"}`;
}

/** Labels for advanced filters that stay visible when the drawer is collapsed. */
export function describeActiveFilters(input: ListFilterFields): string[] {
  const labels: string[] = [];
  if (input.claimStatus === "unclaimed") labels.push("未報銷");
  else if (input.claimStatus === "claimed") labels.push("已報銷");

  const documentRange = span("發票日期", input.dateFrom, input.dateTo);
  if (documentRange) labels.push(documentRange);
  const claimDayRange = span("報銷日", input.claimDayFrom, input.claimDayTo);
  if (claimDayRange) labels.push(claimDayRange);
  const amountRange = span("金額", input.amountMin, input.amountMax);
  if (amountRange) labels.push(amountRange);

  if (input.sort === "reimbursement_date:desc") labels.push("排序：已報銷日期（新到舊）");
  else if (input.sort === "reimbursement_date:asc") labels.push("排序：已報銷日期（舊到新）");
  return labels;
}
