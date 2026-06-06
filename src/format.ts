export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return `${Math.round(n)}`;
}

export function formatUsd(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}

export function formatCredits(usd: number): string {
  const credits = usd * 100;
  return `${credits >= 100 ? Math.round(credits).toLocaleString() : credits.toFixed(1)} cr`;
}

export function formatMoney(usd: number, currency: 'usd' | 'credits'): string {
  return currency === 'credits' ? formatCredits(usd) : formatUsd(usd);
}
