/** Ref callback: scroll a horizontal tab row so the selected tab is visible (phones). */
export function keepSelectedTabInView(row: HTMLElement | null): void {
  if (!row) return;
  const selected = row.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!selected) return;
  const left = selected.offsetLeft - row.offsetLeft;
  if (left < row.scrollLeft || left + selected.offsetWidth > row.scrollLeft + row.clientWidth) {
    row.scrollLeft = Math.max(0, left - 12);
  }
}
