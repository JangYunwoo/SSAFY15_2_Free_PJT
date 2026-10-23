/** Keep the previous five results visible until the current wheel finishes. */
export function visibleRouletteResults(results, currentRoundNo, spinPending) {
  if (!Array.isArray(results)) return null;
  return results
    .filter((entry) => !spinPending || Number(entry.roundNo) !== Number(currentRoundNo))
    .slice(0, 5);
}
