export type Day = { date: string; clicks: number };
const day = 86400000;
export const short = (iso: string) =>
  iso.slice(5).split("-").reverse().join(".");
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

// Render at most 31 equal time bins. Missing dates inside the report are zero.
export function series(days: Day[], from: string, to: string) {
  const start = Date.parse(from),
    end = Date.parse(to);
  if (!Number.isFinite(start + end) || start > end) return [];
  const count = Math.floor((end - start) / day) + 1;
  const width = Math.ceil(count / 31);
  const bars = Array.from({ length: Math.ceil(count / width) }, (_, i) => {
    const a = iso(start + i * width * day),
      b = iso(Math.min(end, start + ((i + 1) * width - 1) * day));
    return {
      label: a === b ? short(a) : short(a) + " – " + short(b),
      start: a,
      end: b,
      value: 0,
    };
  });
  for (const d of days) {
    const k = Math.floor((Date.parse(d.date) - start) / day / width);
    if (bars[k] && d.date >= from && d.date <= to) bars[k].value += d.clicks;
  }
  return bars;
}

/** Integer grid ticks: no invented fractional visits. */
export function axisTicks(maximum: number): number[] {
  const max = Math.max(0, Math.ceil(Number.isFinite(maximum) ? maximum : 0));
  if (max <= 4) return Array.from({length:Math.max(1,max)+1},(_,i)=>i);
  const target=max/4, order=10**Math.floor(Math.log10(target));
  const step=Math.max(1,Math.ceil(([1,2,2.5,5,10].find(n=>n*order>=target)||10)*order));
  const count=Math.ceil(max/step);
  return Array.from({length:count+1},(_,i)=>i*step);
}
