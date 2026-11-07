/** Reasons overlap: one candidate may need more than one repair/review action. */
export function reviewBuckets(
  items: readonly unknown[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const row = item as {
      reasons?: unknown;
      reason?: unknown;
      code?: unknown;
    } | null;
    const reasons =
      typeof row?.code === "string"
        ? [row.code]
        : Array.isArray(row?.reasons)
          ? row.reasons
          : [row?.reason ?? "Unclassified review item"];
    for (const reason of new Set(reasons))
      if (typeof reason === "string")
        counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(counts).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    ),
  );
}
