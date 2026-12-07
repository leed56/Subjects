const STALE_REFRESH_TOKEN_MESSAGE =
  /invalid\s+refresh\s+token|refresh\s+token\s+(?:not\s+found|has\s+expired|expired|revoked|already\s+used)/i;

export function isStaleSupabaseRefreshError(error: unknown): boolean {
  const pending: unknown[] = [error];
  const seen = new Set<unknown>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (current == null || seen.has(current)) continue;
    if (typeof current === "string") {
      if (STALE_REFRESH_TOKEN_MESSAGE.test(current)) return true;
      continue;
    }
    if (typeof current !== "object") continue;
    seen.add(current);

    const candidate = current as {
      code?: unknown;
      message?: unknown;
      error_description?: unknown;
      cause?: unknown;
      error?: unknown;
    };
    if (
      typeof candidate.code === "string" &&
      candidate.code.toLowerCase().startsWith("refresh_token_")
    ) {
      return true;
    }
    if (
      (typeof candidate.message === "string" &&
        STALE_REFRESH_TOKEN_MESSAGE.test(candidate.message)) ||
      (typeof candidate.error_description === "string" &&
        STALE_REFRESH_TOKEN_MESSAGE.test(candidate.error_description))
    ) {
      return true;
    }
    pending.push(candidate.cause, candidate.error);
  }

  return false;
}
