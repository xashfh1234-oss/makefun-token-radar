export interface RadarGateSummary {
  totalProtocols: number;
  watchlistCount: number;
  rankedCount: number;
  earlyCount: number;
  liveCount: number;
}

export function summarizeBoard(
  totalProtocols: number,
  watchlistCount: number,
  rankedCount: number,
  earlyCount: number,
  liveCount: number,
): RadarGateSummary {
  return {
    totalProtocols,
    watchlistCount,
    rankedCount,
    earlyCount,
    liveCount,
  };
}

export function formatGateReport(summary: RadarGateSummary): string {
  return [
    `protocols=${summary.totalProtocols}`,
    `watchlist=${summary.watchlistCount}`,
    `ranked=${summary.rankedCount}`,
    `early=${summary.earlyCount}`,
    `live=${summary.liveCount}`,
  ].join(' | ');
}
