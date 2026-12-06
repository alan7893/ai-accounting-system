import type { ClaimStatus } from "@/lib/types";

export function nextClaimedAt(input: {
  existingClaimedAt: string | null;
  nextStatus: ClaimStatus;
  now: string;
}): string | null {
  if (input.existingClaimedAt) return input.existingClaimedAt;
  if (input.nextStatus === "claimed") return input.now;
  return null;
}
