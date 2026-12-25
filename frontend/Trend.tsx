import { useState } from "react";

import { series, short, type Day } from "./series";
export default function Trend({
  days,
  from,
  to,
}: {
  days: Day[];
  from: string;
  to: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const bars = series(days, from, to);
  const top = Math.max(1, ...bars.map((b) => b.value));
  const point = hover === null ? null : bars[hover];
  if (bars.length === 1)
    return (
      <div className="single-day">
        <span>
          {new Date(from + "T12:00Z").toLocaleDateString("ru-RU", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
        <span>Данные за один день · динамика пока недоступна</span>
      </div>
    );
  return (
    <div className="trend">
      <div className="trend-key">
        <b>
          {bars[0]?.start === bars[0]?.end
            ? "Переходы по дням"
            : "Переходы по интервалам"}
        </b>
        <span>
          {point ? point.label + " · " + point.value : from + " — " + to}
        </span>
      </div>
      <div className="plot" onMouseLeave={() => setHover(null)}>
        <div className="scale">
          <span>{top}</span>
          <span>0</span>
        </div>
        {bars.map((bar, i) => (
          <div
            className="column"
            key={bar.start}
            role="img"
            tabIndex={0}
            aria-label={
              bar.start + " — " + bar.end + ", переходов " + bar.value
            }
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => setHover(i)}
          >
            <i style={{ height: (100 * bar.value) / top + "%" }} />
            {i % Math.ceil(bars.length / 6) === 0 && (
              <small>{short(bar.start)}</small>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
