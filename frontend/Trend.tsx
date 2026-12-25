import { useEffect, useRef, useState } from "react";
import { series, short, axisTicks, type Day } from "./series";

type Previous = { days: Day[]; from: string; to: string };
const number = (v: number) => v.toLocaleString("ru-RU");
const compact = (v: number) => v >= 10000 ? new Intl.NumberFormat("ru-RU",{notation:"compact",maximumFractionDigits:1}).format(v) : number(v);
const dateRange=(a:string,b:string)=>a===b ? short(a) : `${short(a)} — ${short(b)}`;

export default function Trend({days,metric="Переходы",previous,from,to}:{days:Day[];metric?:string;previous?:Previous;from:string;to:string}) {
  const [hover,setHover]=useState<number|null>(null);
  const [mode,setMode]=useState<"line"|"bars">("line");
  const [width,setWidth]=useState(720);
  const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const elem=box.current;if(!elem)return;
    const measure=()=>setWidth(Math.max(260,Math.floor(elem.clientWidth)));
    measure(); const observer=new ResizeObserver(measure);observer.observe(elem);return()=>observer.disconnect();
  },[]);
  useEffect(()=>setHover(null),[from,to,metric,previous?.from,previous?.to]);
  const bars=series(days,from,to),past=previous?series(previous.days,previous.from,previous.to):[];
  const max=Math.max(0,...bars.map(b=>b.value),...past.map(b=>b.value));
  const ticks=axisTicks(max),top=ticks[ticks.length-1]||1;
  const active=hover!==null&&bars[hover]?hover:null;
  const point=active===null?null:bars[active],comparison=active===null?null:past[active];
  const h=width<450?223:262, left=max>=10000?58:max>=1000?52:42,right=14,upper=18,bottom=h-32,inner=Math.max(10,width-left-right),plotHeight=bottom-upper;
  const step=inner/Math.max(1,bars.length), x=(i:number)=>left+step*(i+.5), y=(n:number)=>bottom-plotHeight*n/top;
  const path=(values:typeof bars)=>values.map((p,i)=>`${i?"L":"M"}${x(i).toFixed(2)} ${y(p.value).toFixed(2)}`).join(" ");
  const gap=bars.length<=1?1:Math.max(1,Math.ceil(bars.length/Math.max(2,Math.floor(inner/66))));
  const labelIndexes=new Set<number>([0,Math.max(0,bars.length-1)]);for(let i=gap;i<bars.length-1;i+=gap)if(bars.length-1-i>=Math.max(1,Math.floor(gap/2)))labelIndexes.add(i);
  const selectedUnit=metric==="Переходы"?"переходов":"регистраций";
  const tipX=active===null?0:Math.min(width-156,Math.max(left,x(active)-72));
  return <div className={"trend trend-chart"+(bars.length===1&&!previous?" single-day":"")}>
    <div className="trend-heading"><div className="trend-key"><b>{metric} {bars[0]?.start===bars[0]?.end?"по дням":"по интервалам"}</b><span>{point?point.label+" · "+point.value+(comparison?" / "+comparison.label+" · "+comparison.value:""):dateRange(from,to)}</span></div><div className="chart-style" role="group" aria-label="Вид графика"><button type="button" title="Линия" aria-label="Линейный график" aria-pressed={mode==="line"} onClick={()=>setMode("line")}><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 12 6.3 7.5 9.2 9.5 14 3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></button><button type="button" title="Столбцы" aria-label="Столбчатый график" aria-pressed={mode==="bars"} onClick={()=>setMode("bars")}><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 13V8M8 13V3M13 13V6" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"/></svg></button></div></div>
    <div className="chart-legend"><span><i className="legend-current"/>Текущий период</span>{previous&&<span><i className="legend-prior"/>Предыдущий период</span>}</div>
    <div className="chart-viewport" ref={box} onMouseLeave={()=>setHover(null)}>
    {bars.length?<>
      <svg className="chart-svg" width="100%" height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden="true">
        {ticks.map(v=><g key={v}><line x1={left} x2={width-right} y1={y(v)} y2={y(v)} className={v===0?"grid-baseline":"gridline"}/><text x={left-9} y={y(v)} textAnchor="end" dominantBaseline="middle" className="axis-label">{compact(v)}</text></g>)}
        {Array.from(labelIndexes).sort((a,b)=>a-b).map(i=><text key={i} x={x(i)} y={bottom+20} className="axis-label axis-date" textAnchor="middle">{short(bars[i].start)}</text>)}
        {mode==="line"&&bars.length>1&&<path className="chart-area" d={`${path(bars)} L${x(bars.length-1)} ${bottom} L${x(0)} ${bottom} Z`}/>}
        {mode==="line"&&past.length>1&&<path d={path(past)} className="chart-prior-line"/>}
        {mode==="line"&&bars.length>1&&<path d={path(bars)} className="chart-current-line"/>}
        {past.map((b,i)=>mode==="line"?<circle className="chart-prior-point past" key={b.start} cx={x(i)} cy={y(b.value)} r={active===i?4.8:2.8}/>:<rect className="chart-prior-bar past" key={b.start} x={x(i)-Math.min(step*.34,17)} y={y(b.value)} width={Math.min(step*.30,15)} height={Math.max(0,bottom-y(b.value))} rx="2"/>)}
        {bars.map((b,i)=>mode==="line"?<circle className="chart-current-point" key={b.start} cx={x(i)} cy={y(b.value)} r={active===i?5.3:bars.length>18?2.5:3.6}/>:<rect className="chart-current-bar" key={b.start} x={x(i)-(past.length?0:Math.min(step*.31,23))} y={y(b.value)} width={past.length?Math.min(step*.30,15):Math.min(step*.62,46)} height={Math.max(0,bottom-y(b.value))} rx="2"/>)}
        {active!==null&&<line className="chart-crosshair" x1={x(active)} x2={x(active)} y1={upper} y2={bottom}/>}
      </svg>
      <div className="chart-hitbox" style={{left,right,top:upper,bottom:h-bottom}}>{bars.map((b,i)=><div className="column" key={b.start} role="img" tabIndex={0} aria-label={`${b.start} — ${b.end}, ${selectedUnit} ${b.value}`} onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)} onClick={()=>setHover(i)} onKeyDown={e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();const n=e.key==="ArrowRight"?1:-1;(e.currentTarget.parentElement?.children[i+n] as HTMLElement|undefined)?.focus()}}}/>)}</div>
      {point&&active!==null&&<div className="chart-tooltip" style={{left:tipX,top:Math.max(upper,Math.min(y(point.value)-64,bottom-76))}}><small>{point.label}</small><div><i className="legend-current"/><strong>{number(point.value)}</strong> {selectedUnit}</div>{comparison&&<div><i className="legend-prior"/><span>{comparison.label}: {number(comparison.value)}</span></div>}</div>}
    </>:<div className="chart-empty">Выберите корректный диапазон дат.</div>}
    </div>
    {bars.length===1&&!previous&&<div className="chart-footnote">За один день · выберите более длинный период для оценки динамики.</div>}
    {bars.length>1&&bars[0].start!==bars[0].end&&<div className="chart-footnote">Данные объединены в интервалы, суммы сохранены.</div>}
  </div>;
}
