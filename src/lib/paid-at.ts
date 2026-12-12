/** Shared paid/unpaid semantics for employee_claims / boss_claims / cheques. */

export type PaidStatus = "unpaid" | "paid";

export function statusFromPaidAt(value: string | null | undefined): PaidStatus {
  if (value == null || value.trim() === "") return "unpaid";
  return "paid";
}

export function isPaid(value: string | null | undefined): boolean {
  return statusFromPaidAt(value) === "paid";
}
