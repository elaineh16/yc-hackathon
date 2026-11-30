// What a call to Fiber AI cost, read from what it answered. Pure, with no imports, so it is unit-tested on its own
// (tests/unit/fiber-cost.test.ts). The charge ledger in discovery.ts (FiberCharge) records what these decide.

/**
 * Whether a failed call may still have been charged. A refusal (a 4xx: the key, the credits, the rate limit or the
 * request was rejected; or 501, an operation the mode does not support) means the provider did no work. With no
 * answer, or a server error, nobody can tell.
 */
export const failedCallMayHaveCharged = (e: { httpStatus: number | null }) => e.httpStatus === null || (e.httpStatus >= 500 && e.httpStatus !== 501);

/** Whether the provider's charge report is one Relay understands. If it is not, the cost of the call is unknown. */
export function chargeReported(chargeInfo: unknown): boolean {
  const method = (chargeInfo as { method?: unknown } | null)?.method;
  return method === "free" || method === "charged-now" || method === "charged-for-async-process" || method === "credits-refunded";
}

/** Credits a response says were charged, from its chargeInfo (0 for a free call, negative for a refund). */
export function creditsCharged(chargeInfo: unknown): number {
  const c = (chargeInfo ?? {}) as { method?: string; creditsCharged?: number; creditsRefunded?: number };
  if (c.method === "charged-now" || c.method === "charged-for-async-process") return Number(c.creditsCharged) || 0;
  if (c.method === "credits-refunded") return -(Number(c.creditsRefunded) || 0);
  return 0;
}
