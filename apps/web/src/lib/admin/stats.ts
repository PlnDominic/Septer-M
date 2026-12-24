export interface DayPoint {
  date: Date;
  revenue: number;
  orders: number;
}

/** Round a max value up to a tidy axis ceiling and return tick values. */
export function niceScale(max: number, ticks = 4) {
  if (max <= 0) return { ceil: 1, ticks: [0, 1] };
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const ceil = Math.ceil(max / step) * step;
  return { ceil, ticks: Array.from({ length: Math.round(ceil / step) + 1 }, (_, i) => i * step) };
}
