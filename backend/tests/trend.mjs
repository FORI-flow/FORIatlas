import assert from "node:assert/strict";
import { series } from "../../frontend/series.ts";
for (const length of [1, 2, 7, 30, 31, 32, 90, 365, 731]) {
  const dates = Array.from({ length }, (_, i) =>
    new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
  );
  const days = dates
    .filter((_, i) => i % 3 === 0)
    .map((date, i) => ({ date, clicks: i + 1 }));
  const bins = series(days, dates[0], dates.at(-1));
  assert.ok(bins.length <= 31);
  assert.equal(bins[0].start, dates[0]);
  assert.equal(bins.at(-1).end, dates.at(-1));
  assert.equal(
    bins.reduce((a, b) => a + b.value, 0),
    days.reduce((a, b) => a + b.clicks, 0),
  );
  for (const date of dates)
    assert.equal(
      bins.filter((b) => b.start <= date && date <= b.end).length,
      1,
    );
}
console.log("9 intervals passed");

import { axisTicks } from "../../frontend/series.ts";
for (const n of [0,1,2,3,7,18,99,1250,97000,10000000]) {
  const t=axisTicks(n);assert.equal(t[0],0);assert.ok(t.at(-1)>=n);assert.ok(t.length<=6);assert.ok(t.every(Number.isInteger));
  assert.ok(t.slice(1).every((v,i)=>v>t[i]));
}
console.log("10 integer axis checks passed");
