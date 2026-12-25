import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  CalendarDays,
  Radio,
  ChartNoAxesColumn,
  Layers,
  Plus,
  ChevronLeft,
  ChevronRight,
  Menu, Pizza, Mic, Sparkles, ArrowRight, ArrowUpRight, MapPin, Users, FileInput, CheckCircle2,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import "./workspace.css";
import CampaignWorkspace from "./campaigns";
declare const __DEMO__: boolean;
const demo = __DEMO__,
  key = demo ? "atlas-demo-v1" : "atlas-api-v1";
const initial = {
  title: "Пицца-питч МФТИ",
  eventType: "Семинар",
  topic: "Предпринимательство",
  city: "Долгопрудный",
  audience: "Студенты",
  format: "Очный",
  budget: 0,
  venue: "МФТИ",
  cost: 0,
  start: "2027-01-15",
  end: "2027-01-30",
  available: "2027-01-25, 2027-01-21, 2027-01-28",
  excluded: "",
  own: "",
  goal: "50",
  registrationUrl: "",
  fixedDate: false,
  sourceMode: "sample",
};
type Fields = typeof initial;
const blank: Fields = {...initial,title:'',topic:'',audience:'',venue:'',available:'',goal:'50',sourceMode:'imported'};
type Material = {letter:string;post:string;sent:boolean;tone:string;mode?:"ai"|"rules";versions?:{letter:string;post:string}[]};
type Channel = {
  placement_permission?: "not_verified";
  evidence?: string;
  eventId?: string;
  id: string;
  name: string;
  date: string | null;
  reason: string;
  url: string | null;
  type?:string; city?:string; audience?:string; cost?:number; risk?:string; contact?:string; source?:string; verifiedAt?:string; latitude?:number; longitude?:number;
};
type Action = { date: string; title: string; editable: boolean; channelId?:string; done?:boolean };
type Result = {
  mode: string;
  sourceMode?:string;
  promotionStart?:string;
  recommendedDates: {
    date: string;
    time: string | null;
    reason: string;
    conflicts: string[];
    promotionDays?:number; risk?:string;
  }[];
  channels: Channel[];
  actions: Action[];
  warnings: string[];
  sources?: string[];
  eventReferences?: {
    id: string; title: string; start: string; end: string;
    deadline: string | null; description?: string; source: string;
  }[];
};
type Slot = { date: string; start: string; end: string };
type Campaign = {
  campaignId: string;
  params: ReturnType<typeof parameters>;
  recommendations: Result;
  selectedChannelIds: string[];
  selectedDate: string;
  actions: Action[];
  links: Record<string, string>;
  version?:number; modifiedAt?:string; stage?:number; materials?:Record<string,Material>; expenses?:number;
};
function parameters(f: Fields, slots: Slot[]) {
  function dates(s: string) {
    const values = [
      ...new Set(
        s
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
    for (const d of values)
      if (
        !/^\d{4}-\d\d-\d\d$/.test(d) ||
        isNaN(Date.parse(d)) ||
        new Date(d).toISOString().slice(0, 10) !== d
      )
        throw Error("Укажите даты в формате ГГГГ-ММ-ДД");
    return values;
  }
  const { eventType, start, budget, audience } = f;
  const end=f.fixedDate?start:f.end;
  if(!f.title.trim()||!f.topic.trim()||!audience.trim()||!f.venue.trim()||!Number.isInteger(Number(f.goal))||Number(f.goal)<=0||budget<0) throw Error('Заполните название, тему, аудиторию, площадку и положительную цель.');
  if(f.registrationUrl && !/^https:\/\//.test(f.registrationUrl)) throw Error('Ссылка регистрации должна начинаться с https://');
  if (start > end) throw Error("Проверьте период мероприятия");
  const availableDates = f.fixedDate?[start]:dates(f.available);
  if (!availableDates.length) throw Error("Добавьте свободную дату");
  const times: Record<string, { start: string; end: string }[]> = {};
  for (const slot of slots) {
    if (!availableDates.includes(slot.date))
      throw Error("Дата интервала должна быть среди свободных дат");
    if (!slot.start || !slot.end || slot.start >= slot.end)
      throw Error("Конец интервала должен быть позже начала");
    const day = (times[slot.date] ??= []);
    if (day.some((x) => x.start < slot.end && x.end > slot.start))
      throw Error("Интервалы одной даты пересекаются");
    day.push({ start: slot.start, end: slot.end });
  }
  return {
    eventType,
    sourceMode:f.sourceMode,
    start,
    end,
    budget,
    audience,
    city: f.city.trim() || null,
    title: f.title.trim() || null,
    topic: f.topic.trim() || null,
    format: f.format.trim() || null,
    goal: f.goal.trim() || null,
    registrationUrl:f.registrationUrl.trim() || null,
    ownChannels: [
      ...new Set(
        f.own
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ],
    venues: [
      {
        id: "room",
        name: f.venue,
        cost: f.cost,
        availableDates,
        availableTimes: slots.length ? times : null,
      },
    ],
    constraints: { excludedDates: dates(f.excluded) },
  };
}
function validResult(r: Result) {
  return (
    Array.isArray(r?.recommendedDates) &&
    Array.isArray(r.channels) &&
    Array.isArray(r.warnings) &&
    Array.isArray(r.actions) &&
    r.channels.every((x) => x?.id && x.name) &&
    r.recommendedDates.every((x) => x?.date && Array.isArray(x.conflicts))
  );
}
async function loadPlans(): Promise<Campaign[]> {
  const rows = await api("plans");
  if (!Array.isArray(rows)) throw Error("Список кампаний должен быть массивом");
  return Promise.all(
    rows.map(async (row) => {
      if (!row?.campaignId) throw Error("Нет идентификатора кампании");
      const x: Campaign = row.recommendations
        ? row
        : await api("plans/" + encodeURIComponent(row.campaignId));
      if (
        x?.campaignId !== row.campaignId ||
        !x.params?.venues?.length ||
        !x.selectedDate ||
        !validResult(x.recommendations) ||
        !Array.isArray(x.actions) ||
        !Array.isArray(x.selectedChannelIds) ||
        !x.links
      )
        throw Error("Проверьте формат сохранённого плана API v0.2");
      return x;
    }),
  );
}
type Stat = { positionId: string; clicks: number; signups: number | null; days?:{date:string;clicks:number}[];signupDays?:{date:string;count:number}[] };
const names = [
  "Планирование",
  "Мероприятия",
  "Календарь",
  "Каналы продвижения",
  "Отчёты событий",
  "Создание мероприятия",
  "Ваш план готов",
  "Материалы для продвижения",
];
const icons = [LayoutDashboard, Layers, CalendarDays, Radio, ChartNoAxesColumn];
const fmt = (s: string) =>
  new Date(s + "T12:00").toLocaleDateString("ru", {
    day: "numeric",
    month: "long",
  });
async function api(path: string, data?: unknown) {
  const res = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(60000),
  });
  if (res.status === 204 && res.ok) return null;
  if (!res.headers.get("content-type")?.includes("json"))
    throw Error("Сервер API недоступен");
  const out = await res.json();
  if (!res.ok || out?.ok === false) throw Error(out?.error || "Ошибка сервера");
  return out;
}
function Calendar({
  date,
  marks,
  select,
}: {
  date: string;
  marks: string[];
  select: (s: string) => void;
}) {
  const [month, set] = useState(date.slice(0, 7)),
    first = new Date(month + "-01T12:00"),
    year = first.getFullYear(),
    m = first.getMonth();
  function move(i: number) {
    set(new Date(year, m + i, 1, 12).toISOString().slice(0, 7));
  }
  return (
    <section>
      <div className="row">
        <h2 className="month">
          {first.toLocaleDateString("ru", { month: "long" })} {year}
        </h2>
        <button className="icon" aria-label="Назад" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <button className="icon" aria-label="Вперёд" onClick={() => move(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="days">
        {"Пн Вт Ср Чт Пт Сб Вс".split(" ").map((x) => (
          <small key={x}>{x}</small>
        ))}
        {Array.from({ length: new Date(year, m + 1, 0).getDate() }, (_, i) => {
          const s = month + "-" + String(i + 1).padStart(2, "0");
          return (
            <button
              key={s}
              disabled={!marks.includes(s)}
              style={{
                gridColumn: i ? undefined : ((first.getDay() + 6) % 7) + 1,
              }}
              className={date === s ? "primary" : ""}
              onClick={() => select(s)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
type DirectoryEvent={id:string;title:string;start:string;end:string;deadline?:string|null;city:string;audience:string;source:string;description?:string;review?:string;origin?:string;importKind?:string;milestones?:{date:string;label:string;kind:string}[];channels?:{name:string;url?:string;type?:string;city?:string;evidence?:string}[]};
type CalendarEntry={id:string;date:string;title:string;kind:"own"|"event"|"deadline";review:boolean;city?:string;source?:string;campaignIndex?:number;event?:DirectoryEvent;detail?:string};
const shortDate=(s:string)=>new Date(s+"T12:00Z").toLocaleDateString("ru",{day:"numeric",month:"short",timeZone:"UTC"});
const todayISO=()=>new Date().toISOString().slice(0,10);
function calendarItems(directory:DirectoryEvent[],campaigns:Campaign[]):CalendarEntry[]{
 const out:CalendarEntry[]=[];
 const add=(e:DirectoryEvent,date:string,kind:"event"|"deadline",detail?:string)=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  const id=e.id+"-"+date+"-"+kind;
  if(out.some(x=>x.id===id))return;
  out.push({id,date,kind,title:e.title,review:e.review!=="false",city:e.city,source:e.source,event:e,detail});
 };
 for(const e of directory){
  const n=Math.round((Date.parse(e.end)-Date.parse(e.start))/86400000);
  if(n>=0&&n<=6){for(let i=0;i<=n;i++){const d=new Date(e.start+"T12:00Z");d.setUTCDate(d.getUTCDate()+i);add(e,d.toISOString().slice(0,10),"event",n>0?"День "+(i+1)+" из "+(n+1):undefined)}}
  else {add(e,e.start,"event","Начало программы");if(e.end&&e.end!==e.start)add(e,e.end,"event","Завершение программы")}
  for(const m of e.milestones||[])add(e,m.date,m.kind==="deadline"?"deadline":"event",m.label);
  if(e.deadline)add(e,e.deadline,"deadline","Срок из карточки — проверьте условия");
 }
 campaigns.forEach((c,i)=>out.push({id:"own-"+c.campaignId,date:c.selectedDate,title:c.params.title||c.params.eventType,kind:"own",review:false,campaignIndex:i,city:c.params.city||undefined,detail:"Ваше мероприятие"}));
 return out.sort((a,b)=>a.date.localeCompare(b.date)||a.kind.localeCompare(b.kind));
}
const eventKind=(x:CalendarEntry)=>x.review?"review":x.kind;
const eventLabel=(x:CalendarEntry)=>x.review?"На проверке":x.kind==="own"?"Моё мероприятие":x.kind==="deadline"?"Срок":"Событие из базы";
function AgendaItem({item,onCampaign}:{item:CalendarEntry;onCampaign:(index:number)=>void}){
 return <div className={"agenda-item "+eventKind(item)}><span className="agenda-icon">{item.kind==="deadline"?<FileInput size={16}/>:<CalendarDays size={16}/>}</span><div className="agenda-copy"><div className="row agenda-top"><em>{eventLabel(item)}</em><small>{shortDate(item.date)}</small></div><b>{item.title}</b><small>{[item.detail,item.city].filter(Boolean).join(" · ")}</small>{item.review&&<small>Требуется ручная сверка. Не используется в подборе.</small>}{item.event?.description&&<details><summary>Подробнее</summary><p>{item.event.description}</p>{item.event.audience&&<small>Аудитория: {item.event.audience}</small>}</details>}{item.source&&<a href={item.source} target="_blank" rel="noreferrer">Источник <ArrowUpRight size={12}/></a>}{item.campaignIndex!==undefined&&<button className="text-button" onClick={()=>onCampaign(item.campaignIndex!)}>Открыть мероприятие →</button>}</div></div>;
}
function CalendarBoard({date,entries,onDate,onCampaign,mini=false,openCalendar}:{date:string;entries:CalendarEntry[];onDate:(d:string)=>void;onCampaign:(i:number)=>void;mini?:boolean;openCalendar?:(d:string)=>void}){
 const month=(date||todayISO()).slice(0,7);
 const first=new Date(month+"-01T12:00Z"),year=first.getUTCFullYear(),m=first.getUTCMonth();
 const [filter,setFilter]=useState("all");
 const visible=entries.filter(x=>filter==="all"||eventKind(x)===filter);
 const days=Array.from({length:42},(_,i)=>{const d=new Date(Date.UTC(year,m,1-((first.getUTCDay()+6)%7)+i,12));return {date:d.toISOString().slice(0,10),day:d.getUTCDate(),inMonth:d.getUTCMonth()===m}});
 const monthEntries=visible.filter(x=>x.date.startsWith(month));const dayEntries=visible.filter(x=>x.date===date);
 const move=(i:number)=>onDate(new Date(Date.UTC(year,m+i,1,12)).toISOString().slice(0,10));
 const daySelect=(x:string)=>{onDate(x);if(mini&&openCalendar)openCalendar(x)};
 return <div className={mini?"mini-calendar-layout":"calendar-page-layout"}>
  <section className={"calendar-surface "+(mini?"mini-calendar":"full-calendar")}>
   <div className="row calendar-top"><h2 className="month">{first.toLocaleDateString("ru",{month:"long",year:"numeric",timeZone:"UTC"})}</h2><div className="row calendar-controls"><button className="icon" aria-label="Предыдущий месяц" onClick={()=>move(-1)}><ChevronLeft size={18}/></button>{!mini&&<button className="text-button" onClick={()=>onDate(todayISO())}>Сегодня</button>}<button className="icon" aria-label="Следующий месяц" onClick={()=>move(1)}><ChevronRight size={18}/></button></div></div>
   {!mini&&<div className="calendar-filters">{[["all","Все"],["own","Мои"],["event","События"],["deadline","Сроки"],["review","На проверке"]].map(([key,label])=><button key={key} className={filter===key?"primary":""} onClick={()=>setFilter(key)}>{label}</button>)}</div>}
   <div className="calendar-grid" role="group" aria-label={mini?"Мини-календарь":"Полный календарь"}>
    {"Пн Вт Ср Чт Пт Сб Вс".split(" ").map(w=><span className="weekday" key={w}>{w}</span>)}
    {days.map(d=>{const items=visible.filter(x=>x.date===d.date);return <button key={d.date} aria-label={d.date+(items.length?", событий: "+items.length:"")} onClick={()=>daySelect(d.date)} className={"calendar-day "+(!d.inMonth?"outside ":"")+(date===d.date?"selected ":"")+(d.date===todayISO()?"today":"")}><span className="calendar-number">{d.day}</span>{mini?<span className="calendar-dots">{Array.from(new Set(items.map(eventKind))).map(k=><i key={k} className={k}/>)}</span>:<span className="calendar-chips">{items.slice(0,2).map(x=><span className={"calendar-chip "+eventKind(x)} key={x.id} title={x.title}>{x.detail||x.title}</span>)}{items.length>2&&<small>+{items.length-2} ещё</small>}</span>}</button>})}
   </div>
   <div className="calendar-legend">{[["own","Мои"],["event","События"],["deadline","Сроки"],["review","На проверке"]].map(([k,l])=><span key={k}><i className={k}/>{l}</span>)}</div>
   {mini&&<button className="text-button calendar-open" onClick={()=>openCalendar?.(date)}>Открыть календарь <ArrowRight size={15}/></button>}
  </section>
  {!mini&&<div className="calendar-agenda"><section><div className="row"><h2>{shortDate(date)}</h2><em>{dayEntries.length}</em></div>{dayEntries.length?dayEntries.map(x=><AgendaItem key={x.id} item={x} onCampaign={onCampaign}/>):<p>На эту дату записей нет. Выберите отмеченный день.</p>}</section><section><h2>В этом месяце</h2>{monthEntries.length?monthEntries.filter((x,i,a)=>a.findIndex(y=>y.title===x.title&&y.kind===x.kind)===i).slice(0,12).map(x=><button className={"calendar-month-row "+eventKind(x)} key={x.id} onClick={()=>onDate(x.date)}><span>{shortDate(x.date)}</span><b>{x.title}</b></button>):<p>В этом месяце ничего не найдено.</p>}</section></div>}
 </div>;
}
const channelTypeLabels:Record<string,string>={official_event_site:"Официальный сайт",official_social:"Соцсеть",official_organizer_news:"Новости организатора",official_registration_platform:"Регистрационная площадка",press_media_section:"Медиа",telegram:"Telegram",community:"Сообщество",online:"Онлайн"};
function DirectoryChannels({events,onCreate}:{events:DirectoryEvent[];onCreate:()=>void}){
 const [query,setQuery]=useState("");const [showAll,setShowAll]=useState(false);
 const items=Array.from(new Map(events.filter(e=>e.review==="false").flatMap(e=>(e.channels||[]).map(ch=>[ch.url||ch.name,{...ch,event:e}] as const))).values());
 const visible=items.filter(ch=>(ch.name+" "+(ch.city||"")+" "+ch.event.audience).toLowerCase().includes(query.toLowerCase()));
 return <><div className="metric-row"><section><small>Каналов-кандидатов</small><strong>{items.length}</strong><small>Открытые источники</small></section><section><small>Общий охват аудитории</small><strong>—</strong><small>Охват не подключён</small></section><section><small>Переходы на регистрацию</small><strong>—</strong><small>Создайте кампанию для измерения</small></section></div><div className="channels-layout"><section><h2>Каналы привлечения</h2><input placeholder="Поиск по названию, городу или аудитории" value={query} onChange={e=>{setQuery(e.target.value);setShowAll(false)}}/>{visible.slice(0,showAll?visible.length:8).map(ch=><div className="line directory-channel" key={ch.url||ch.name}><span className="channel-avatar"><Radio size={20}/></span><div><b>{ch.name}</b><small>{channelTypeLabels[ch.type||""]||"Канал"} · {ch.city||ch.event.city}</small><small>Связь: {ch.event.title}</small>{ch.url&&<a href={ch.url} target="_blank" rel="noreferrer">Источник <ArrowUpRight size={12}/></a>}</div></div>)}{!visible.length&&<p>По вашему запросу ничего не найдено.</p>}{visible.length>8&&<button className='text-button' onClick={()=>setShowAll(!showAll)}>{showAll?'Свернуть список':'Показать ещё '+(visible.length-8)+' каналов'}</button>}</section><div className="channels-side"><section className="advice-card"><div className="row"><Sparkles size={20}/><h2>Совет ИИ</h2></div><p>Создайте своё мероприятие, задайте аудиторию и бюджет. Atlas сравнит релевантные источники, а условия размещения уточните у владельцев.</p><button className="primary" onClick={onCreate}>Создать мероприятие</button></section><section><h2>Шаблоны анонсов</h2><div className="template-row"><span>Пост для Telegram</span><button className="text-button" onClick={onCreate}>Подготовить</button></div><div className="template-row"><span>Email-приглашение</span><button className="text-button" onClick={onCreate}>Подготовить</button></div><small>Сначала создайте кампанию, чтобы ИИ мог использовать её данные.</small></section></div></div></>;
}
function buildActions(c:Campaign,channels:Channel[]):Action[]{
  const start=c.recommendations.promotionStart||new Date().toISOString().slice(0,10);
  const event=c.selectedDate;
  const offset=(n:number)=>{const d=new Date(event+'T12:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10)<start?start:d.toISOString().slice(0,10)};
  const suggested:Action[]=channels.flatMap(x=>[[7,'Запросить размещение'],[5,'Согласовать условия'],[3,'Опубликовать анонс'],[2,'Проверить переходы'],[1,'Напомнить участникам']].map(([n,title])=>({date:offset(Number(n)),title:String(title),editable:true,channelId:x.id,done:false})));
  const existing=c.actions.filter(x=>x.channelId&&channels.some(ch=>ch.id===x.channelId));
  const preserved=existing.length?suggested.map(a=>existing.find(x=>x.channelId===a.channelId&&x.title===a.title)||a):suggested;
  return [...preserved,{date:event,title:'Провести мероприятие',editable:true}].sort((a,b)=>a.date.localeCompare(b.date))
}
function ChannelMap({channels,selected,onSelect}:{channels:Channel[];selected:string;onSelect:(id:string)=>void}){
  const located=channels.filter(c=>Number.isFinite(c.latitude)&&Number.isFinite(c.longitude));
  if(!located.length)return <section><h2>Карта каналов</h2><p>Координат нет. Онлайн-каналы доступны в списке.</p></section>;
  const xs=located.map(x=>x.longitude!),ys=located.map(x=>x.latitude!);
  const lo=Math.min(...xs)-.03,hi=Math.max(...xs)+.03,bot=Math.min(...ys)-.03,top=Math.max(...ys)+.03;
  return <section><h2>Карта каналов</h2><p>Схема по координатам карточек, без подложки карты.</p><div className='map' role='group' aria-label='Координаты каналов'>{located.map(x=><button key={x.id} className={'pin '+(selected===x.id?'primary':'')} style={{left:((x.longitude!-lo)/(hi-lo))*85+7+'%',top:((top-x.latitude!)/(top-bot))*80+10+'%'}} onClick={()=>onSelect(x.id)} aria-label={x.name}>{x.city||'Канал'}</button>)}</div><small>Онлайн-каналы без координат остаются в списке.</small></section>
}
type ImportDraft = {title:string;date:string;time:string;city:string;audience:string;source:string;warnings:string[];mode:string};
type ImportedEvent={id:string;title:string;start:string;city:string;audience:string;source:string;review?:string;importKind?:string};
type CsvPreview={valid:number;rejected:number;pending:number;rows:{row:number;id?:string;accepted:boolean;errors:string[]}[];cards:{title:string;city:string;audience:string;start:string;end:string;source:string;review:string;deadline:string|null}[]};
function EventArt({title=''}:{title?:string}){
 const pizza=title.toLowerCase().includes('пицца');
 return <div className={'event-art '+(pizza?'pizza-art':'general-art')} aria-hidden='true'><span className='art-orbit orbit-a'/><span className='art-orbit orbit-b'/>{pizza?<svg className='pizza-illustration' viewBox='0 0 220 180' aria-hidden='true'><defs><linearGradient id='crust' x1='0' x2='1'><stop offset='0' stopColor='#e39a48'/><stop offset='1' stopColor='#cd7329'/></linearGradient><linearGradient id='metal' x1='0' x2='1'><stop offset='0' stopColor='#a5b5c3'/><stop offset='1' stopColor='#51677e'/></linearGradient></defs><ellipse cx='91' cy='155' rx='70' ry='9' fill='#c38d5a' opacity='.18'/><g transform='translate(13 17) rotate(-13 80 80)'><path d='M25 42 Q61 14 112 37 L83 145 Q80 151 75 145Z' fill='#e7a24a' stroke='#9c5d31' strokeWidth='3.7'/><path d='M30 43 Q65 25 106 40 L82 132 Q81 139 76 129Z' fill='#f8cb66' stroke='#c27532' strokeWidth='2'/><path d='M22 40 Q62 11 115 34 Q119 39 113 48 Q67 34 29 52 Q21 50 22 40Z' fill='url(#crust)' stroke='#a1552a' strokeWidth='3'/>{[[52,58],[87,58],[69,82],[81,105]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r='8.5' fill='#d65e37' stroke='#a93f2c' strokeWidth='1.5'/><circle cx={x-2} cy={y-2} r='1.1' fill='#ffc390'/></g>)}<path d='M46 74l7 8m33 9l8 3m-28 15l4 4m28-57l4-1' stroke='#779045' strokeWidth='3' strokeLinecap='round'/></g><g transform='translate(126 15) rotate(9 26 66)'><path d='M28 115v21m-22 4h44' stroke='#687e94' strokeWidth='5' strokeLinecap='round'/><path d='M7 68v22a21 21 0 0 0 42 0V68' fill='none' stroke='#536a80' strokeWidth='4' strokeLinecap='round'/><rect x='14' y='16' width='29' height='77' rx='14.5' fill='url(#metal)' stroke='#425971' strokeWidth='3'/>{[28,38,48,58,68,78].map(y=><line key={y} x1='19' x2='38' y1={y} y2={y} stroke='#40566e' strokeWidth='2.4' strokeLinecap='round'/>)}<path d='M23 95h10' stroke='#3b536d' strokeWidth='3'/></g><g fill='none' stroke='#fff7e2' strokeLinecap='round' strokeWidth='2.5'><path d='M38 20q-6-8 1-15m17 14q-6-7 0-13m16 18q-5-6 0-13'/></g></svg>:<CalendarDays className='art-icon calendar-icon' strokeWidth={1.6}/>}<span className='art-dot'/></div>;
}
function allDays(start:string,end:string){const a=new Date(start+'T12:00Z'),b=new Date(end+'T12:00Z');if(!Number.isFinite(+a)||!Number.isFinite(+b)||a>b||(Number(b)-Number(a))/86400000>60)return '';const days=[];while(a<=b){days.push(a.toISOString().slice(0,10));a.setUTCDate(a.getUTCDate()+1)}return days.join(', ')}
function RegistrationChart({stats,weekly=false}:{stats:Stat[];weekly?:boolean}){
 const known=stats.length>0&&stats.every(x=>x.signups!==null);
 const grouped:Record<string,number>={};stats.forEach(x=>x.signupDays?.forEach(d=>{const dt=new Date(d.date+"T12:00Z");if(weekly)dt.setUTCDate(dt.getUTCDate()-((dt.getUTCDay()+6)%7));const k=dt.toISOString().slice(0,10);grouped[k]=(grouped[k]||0)+d.count}));
 const dates=Object.keys(grouped).sort();if(!known||!dates.length)return <div className='chart-empty'><ChartNoAxesColumn size={35}/><b>Пока нет данных для графика</b><small>После первой подтверждённой регистрации появится динамика.</small></div>;
 let n=0;const points=dates.map(d=>({d,v:n+=grouped[d]}));const ymax=Math.max(3,Math.ceil(n/3)*3);const span=points.length===1?1:points.length-1;const coords=points.map((p,i)=>[points.length===1?300:50+i/span*500,190-p.v/ymax*150]);
 return <div className='chart-wrap'><svg role='img' aria-label={'Динамика подтверждённых регистраций: '+n} viewBox='0 0 600 235'>{[40,90,140,190].map((y,i)=><g key={y}><line x1='42' y1={y} x2='558' y2={y} stroke='#e3e8f3' strokeDasharray='4 4'/><text x='32' y={y+4} textAnchor='end' fontSize='10' fill='#748196'>{Math.round(ymax*(3-i)/3)}</text></g>)}<polygon points={`${coords[0][0]},190 ${coords.map(x=>x.join(",")).join(" ")} ${coords[coords.length-1][0]},190`} fill="#738dff" opacity=".12"/><polyline points={coords.map(x=>x.join(',')).join(' ')} fill='none' stroke='#3455e8' strokeWidth='3' strokeLinecap='round'/>{coords.map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r='5' fill='#3455e8'/><text x={x} y={Math.max(15,y-12)} fontSize='13' textAnchor='middle' fill='#152238'>{points[i].v}</text>{(points.length<7||i%Math.ceil(points.length/5)===0)&&<text x={x} y='218' fontSize='10' textAnchor='middle' fill='#748196'>{fmt(points[i].d)}</text>}</g>)}</svg></div>
}
const sampleStats:Stat[]=[
 {positionId:'start',clicks:820,signups:18,signupDays:[{date:'2027-01-12',count:3},{date:'2027-01-15',count:5},{date:'2027-01-18',count:10}]},
 {positionId:'students',clicks:400,signups:9,signupDays:[{date:'2027-01-14',count:2},{date:'2027-01-20',count:7}]},
 {positionId:'vk',clicks:300,signups:5,signupDays:[{date:'2027-01-16',count:1},{date:'2027-01-22',count:4}]},
 {positionId:'mail',clicks:99,signups:2,signupDays:[{date:'2027-01-24',count:2}]},
];
const demoChannelNames:Record<string,string>={start:'Telegram «Физтех.Стартапы»',students:'Telegram «Студенты МФТИ»',vk:'VK «MIPT Live»',mail:'Email-рассылка ОСП'};
function Analytics({campaign,stats,example,advice,onCreate,onRefresh,onExpense}:{campaign?:Campaign;stats:Stat[];example:boolean;advice:React.ReactNode;onCreate:()=>void;onRefresh:()=>void;onExpense:(n:number)=>void}){
 const [period,setPeriod]=useState('days');const [range,setRange]=useState('all');
 const measured=example?sampleStats:stats;const known=measured.length>0&&measured.every(x=>x.signups!==null);
 const total=known?measured.reduce((n,x)=>n+(x.signups||0),0):null;const clicks=measured.reduce((n,x)=>n+x.clicks,0);
 const goal=example?50:Number(campaign?.params.goal||0);const days=example?7:campaign?Math.max(0,Math.ceil((Date.parse(campaign.selectedDate)-Date.parse(todayISO()))/86400000)):null;
 const data=range==='all'?measured:measured.map(x=>({...x,signupDays:(x.signupDays||[]).filter(d=>d.date>=(example?'2027-01-18':new Date(Date.now()-7*86400000).toISOString().slice(0,10)))}));
 function exportReport(){const rows=[['Канал','Переходы','Регистрации'],...measured.map(x=>[example?demoChannelNames[x.positionId]:campaign?.recommendations.channels.find(y=>y.id===x.positionId)?.name||x.positionId,String(x.clicks),String(x.signups??'нет данных')])];const escaped=rows.map(r=>r.map(v=>'"'+v.replace(/"/g,'""')+'"').join(';')).join('\n');const url=URL.createObjectURL(new Blob(['\ufeff'+(example?'Пример демонстрационных данных\n':'')+escaped],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='atlas-'+(example?'example':'report')+'.csv';a.click();URL.revokeObjectURL(url)}
 return <>{example&&<div className="demo-banner"><b>Демо-данные · пример интерфейса</b><span>Цифры условные, не результаты реального мероприятия.</span><button className="text-button" onClick={onCreate}>Создать свою кампанию <ArrowRight size={14}/></button></div>}<div className="analytics-toolbar"><div><CalendarDays size={16}/><b>{example?'Пицца-питч МФТИ · 25 января':campaign?.params.title||'Кампания не выбрана'}</b></div><div className="row"><button onClick={onRefresh} disabled={example||!campaign}>Обновить</button><button onClick={exportReport} disabled={!measured.length}>Экспорт отчёта</button></div></div>
 <div className="metric-row analytics-metrics reference-metrics"><section><small>Регистрация →</small><strong>{total??'—'} {total!==null?<span>участников</span>:null}</strong><small>Цель — {goal||'—'} участников {total!==null&&goal?' · '+Math.round(total/goal*100)+'%':''}</small><div className="progress-track"><span style={{width:Math.min(100,100*(total||0)/Math.max(goal,1))+'%'}}/></div></section><section><small>Общий охват →</small><strong>{example?'21 900':'—'}</strong><small>{example?'Условный охват':'Охват не подключён'}</small><small>{measured.length?clicks+' переходов':'Нет ссылок'}</small></section><section><small>Конверсия в заявку</small><strong>{total!==null&&clicks?(100*total/clicks).toFixed(1).replace('.',',')+'%':'—'}</strong><small>Из переходов в регистрацию</small></section><section><small>До встречи осталось</small><strong>{days===null?'—':days+' дней'}</strong><small>{example?'25 января':campaign?fmt(campaign.selectedDate):'Дата не выбрана'}</small></section></div>
 <div className="analytics-layout reference-analytics"><div className="analytics-main"><section className="analytics-chart"><div className="row chart-toolbar"><h2>Динамика регистраций</h2><div className="row"><div className="segmented"><button className={period==='days'?'primary':''} onClick={()=>setPeriod('days')}>По дням</button><button className={period==='weeks'?'primary':''} onClick={()=>setPeriod('weeks')}>По неделям</button></div><select aria-label="Период графика" value={range} onChange={e=>setRange(e.target.value)}><option value="all">{example?'12–24 янв.':'Весь период'}</option><option value="week">Последние 7 дней</option></select></div></div><RegistrationChart stats={data} weekly={period==='weeks'}/><small>{example?'Учебный пример.':'Подтверждённые регистрации из тестовой формы; внешние заявки неизвестны.'}</small></section>
 <section><h2>Эффективность каналов продвижения</h2>{!measured.length&&<p>Создайте ссылки в разделе «Материалы», чтобы измерить результаты.</p>}{measured.map((x,i)=><div className="channel-chart-row" key={x.positionId}><div className="row"><b>{i+1}. {example?demoChannelNames[x.positionId]:campaign?.recommendations.channels.find(y=>y.id===x.positionId)?.name||x.positionId}</b><small>{x.signups??'—'} регистраций {known&&total?' · '+Math.round(100*(x.signups||0)/total)+'%':''} · {x.clicks} переходов</small></div><div className="progress-track"><span style={{width:(known?(x.signups||0)/Math.max(1,total||0):x.clicks/Math.max(1,...measured.map(s=>s.clicks)))*100+'%'}}/></div></div>)}</section></div>
 <div className="analytics-side">{example?<section className="advice-card"><div className="ai-heading"><Sparkles size={19}/><h2>Совет ИИ</h2><em>Пример</em></div><p>До встречи 7 дней. В примере не хватает 16 регистраций до цели. Сначала проверьте публикации в канале с лучшим результатом и подготовьте напоминание.</p><button className="primary" onClick={onCreate}>Создать кампанию для анализа</button><small>Иллюстрация совета. Модель здесь не запускалась.</small></section>:advice}
 <section><h2>Аудитория и статус</h2>{example?<><small>Состав участников (пример)</small>{[['Студенты МФТИ','72%'],['Выпускники','18%'],['Внешние гости','10%']].map(([n,v])=><div className="audience-row" key={n}><span><i/> {n}</span><b>{v}</b></div>)}<div className="audience-bar"><span style={{width:'72%'}}/><span style={{width:'18%'}}/><span style={{width:'10%'}}/></div><small>Условная структура аудитории</small></>:<><p>{campaign?'Целевая аудитория: '+campaign.params.audience:'Аудитория пока не задана'}</p><small>Состав фактических участников пока не измеряется.</small><div className="audience-row"><span>Подтверждённые регистрации</span><b>{total??'—'}</b></div><div className="audience-row"><span>До цели</span><b>{total!==null&&goal?Math.max(0,goal-total):'—'}</b></div></>}</section>{campaign&&<section><h2>Фактические расходы</h2><label>Сумма, ₽<input key={campaign.expenses} type='number' min='0' defaultValue={campaign.expenses??''} onBlur={e=>{if(e.target.value!==''&&Number(e.target.value)>=0)onExpense(Number(e.target.value))}}/></label><small>Внешняя интеграция регистраций не подключена.</small></section>}</div></div></>;
}
function App() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [sessionMode,setSessionMode]=useState('demo');
  const [realCabinet,setRealCabinet]=useState(false);
  const [search,setSearch]=useState('');const [eventFilter,setEventFilter]=useState('all');
  const [activeChannel,chooseChannel]=useState('');
  const [newDay,setNewDay]=useState('');
  const [newExcluded,setNewExcluded]=useState('');
  const [ownName,setOwnName]=useState('');
  const [draftStatus,setDraftStatus]=useState('');
  const [selectedMap,setSelectedMap]=useState('');
  const [directory,setDirectory]=useState<DirectoryEvent[]>([]);const [calendarDate,setCalendarDate]=useState(todayISO());
  const [advice,setAdvice]=useState<Record<string,{mode:string;message:string;page:number}>>({});
  const [analysisDates,setAnalysisDates]=useState<{mode:string;analysis:Record<string,string|boolean|null>}|null>(null);const [importText,setImportText]=useState('');const [importSource,setImportSource]=useState('');const [importDraft,setImportDraft]=useState<ImportDraft|null>(null);const [importConfirm,setImportConfirm]=useState(false);const [catalog,setCatalog]=useState<ImportedEvent[]>([]);const [csvText,setCsvText]=useState('');const [csvPreview,setCsvPreview]=useState<CsvPreview|null>(null);const [csvConfirm,setCsvConfirm]=useState(false);const [csvName,setCsvName]=useState('');
  const submitting=useRef(false);
  const [loaded, ready] = useState(false);
  const [list, setList] = useState<Campaign[]>([]),
    [index, idx] = useState(0),
    c = list[index];
  const [workspacePage,setWorkspacePage]=useState(10),[visit,setVisit]=useState(0);
  const [page, set] = useState(10),
    [open, toggle] = useState(false),
    [busy, wait] = useState(false),
    [error, err] = useState(""),
    [note, msg] = useState(""),
    [stats, statsSet] = useState<Stat[]>([]),
    [f, form] = useState<Fields>(blank);
  const [draft, edit] = useState<Action[]>([]);
  const code =
    location.pathname === "/register"
      ? new URLSearchParams(location.search).get("code")
      : null;
  async function run(fn: () => Promise<void>) {
    wait(true);
    err("");
    msg("");
    try {
      await fn();
    } catch (e) {
      err(e instanceof Error ? e.message : "Ошибка запроса");
    } finally {
      wait(false);
    }
  }
  function load() {
    return run(async () => {
      const s=await api('session'); setSessionMode(s.kind);setRealCabinet(s.realCabinet);
      const [plans,saved,dir]=await Promise.all([loadPlans(),api('draft'),api('events')]);setList(plans);setDirectory(dir);const upcoming=dir.filter((x:DirectoryEvent)=>x.start>=todayISO()).map((x:DirectoryEvent)=>x.start).sort()[0];setCalendarDate(upcoming||todayISO()); if(saved?.fields){form({...blank,...saved.fields});setSlots(saved.slots||[]);}
      ready(true);
    });
  }
  useEffect(() => {
    if (location.pathname !== "/register") void load();
  }, [code]);
  useEffect(()=>{if(!loaded || page!==5)return;setDraftStatus('Сохраняем…');const t=setTimeout(()=>{api('draft',{fields:f,slots}).then(()=>setDraftStatus('Черновик сохранён')).catch(()=>setDraftStatus('Ошибка сохранения. Повторите изменение.'));},650);return ()=>clearTimeout(t)},[f,slots,page,loaded]);
  async function persist(item: Campaign) {
    const out=await api('plans',item);
    const next={...item,version:out.version,modifiedAt:new Date().toISOString()};
    setList(old=>old.map(x=>x.campaignId===next.campaignId?next:x));setAdvice(old=>{const copy={...old};delete copy[next.campaignId];return copy});
    return next;
  }
  function update(changes: Partial<Campaign>) {
    return run(async () => { if(changes.actions?.some(a=>c.recommendations.promotionStart&&a.date<c.recommendations.promotionStart))throw Error('Действия не могут быть раньше старта продвижения');
      await persist({ ...c, ...changes });
      msg("План сохранён на сервере");
    });
  }
  function selectDate(selectedDate: string) {
    if(selectedDate===c.selectedDate)return;
    if(!window.confirm('Изменить дату? Ручные задачи и материалы останутся, проверьте их сроки и текст.'))return;
    const original = c.recommendations.recommendedDates[0].date;
    const offset = Date.parse(selectedDate) - Date.parse(original);
    const suggested = c.recommendations.actions.map(a => ({
      ...a, date: new Date(Date.parse(a.date) + offset).toISOString().slice(0, 10),
    }));
    const previousOffset = Date.parse(c.selectedDate) - Date.parse(original);
    const untouched = c.actions.length === suggested.length && c.actions.every((a, i) =>
      a.title === c.recommendations.actions[i].title &&
      Date.parse(a.date) === Date.parse(c.recommendations.actions[i].date) + previousOffset);
    return update(untouched ? { selectedDate, actions: suggested } : { selectedDate });
  }
  function go(p: number, i = index) {
    if (
      page === 6 &&
      draft !== c.actions &&
      !window.confirm("Выйти без сохранения изменений плана?")
    )
      return;
    idx(i);
    toggle(false);
    err("");
    msg("");
    if (p === 6 && list[i]) edit(list[i].actions);
    if(p===8)run(async()=>setCatalog(await api('catalog')));
    if(p===7)chooseChannel('');
    if(p>=10)setVisit(n=>n+1);
    set(p);
    window.scrollTo(0, 0);
  }
  function refresh() {
    if (c)
      run(async () => {
        statsSet(
          await api("stats?campaignId=" + encodeURIComponent(c.campaignId)),
        );
      });
  }
  useEffect(() => {
    if ((page === 4||page===3) && c) {
      statsSet([]);
      refresh();
      window.addEventListener("focus", refresh);
      return () => window.removeEventListener("focus", refresh);
    }
  }, [page, c?.campaignId]);
  async function create() {
    if(submitting.current)return;
    submitting.current=true;
    try {
    const params = parameters(f, slots);
    const r: Result = await api("plan", params);
    if (!validResult(r)) throw Error("Проверьте формат рекомендаций API v0.2");
    if (!r.recommendedDates.length)
      throw Error(
        "Подходящих дат нет. Проверьте период, бюджет и свободные даты.",
      );
    const item = {
      campaignId: crypto.randomUUID(),
      params,
      recommendations: r,
      selectedChannelIds: [],
      selectedDate: r.recommendedDates[0].date,
      actions: r.actions,
      links: {},
    };
    const out=await api('plans',item);
    const saved={...item,version:out.version,stage:2};
    setList([saved,...list]);
    idx(0);set(f.fixedDate?3:2);window.scrollTo(0,0);
    } finally {submitting.current=false;}
  }
  const alert = (
    <div role="status" className={error?'status-error':busy?'status-loading':'status-success'} aria-live="polite">
      {busy ? "Загрузка…" : error || note}
    </div>
  );
  if (location.pathname === "/register" && !code)
    return <main className="registration"><section><h1>В ссылке нет кода регистрации</h1></section></main>;
  if (code)
    return (
      <main className="registration">
        <section>
          <h1>Тестовая регистрация</h1>
          <p>Без сбора персональных данных</p>
          <button
            disabled={busy || !!note}
            className="primary"
            onClick={() =>
              run(async () => {
                const id =
                  localStorage.getItem(key + '-visitor') || crypto.randomUUID();
                localStorage.setItem(key + '-visitor', id);
                await api("register", { code, submissionId: id });
                msg("Регистрация подтверждена");
              })
            }
          >
            Подтвердить регистрацию
          </button>
          {alert}
        </section>
      </main>
    );
  if (!loaded)
    return (
      <main className="registration">
        {alert}
        {!busy && error && <button onClick={load}>Повторить загрузку</button>}
      </main>
    );
  const btn = (p: number, label = names[p], primary = false) => (
    <button className={primary ? "primary" : ""} onClick={() => go(p)}>
      {label}
    </button>
  );
  const empty = (
    <section>
      <h2>Пока нет мероприятий</h2>
      <p>Добавьте мероприятие, чтобы подобрать даты и каналы продвижения.</p>
      {btn(5, 'Создать мероприятие', true)}
      <button onClick={()=>{form(initial);setSlots([]);go(5)}}>Открыть пример</button>
    </section>
  );
  const safeLink = (id: string) => {
    const url = c.links[id];
    if (typeof url !== "string") return "";
    try {
      const parsed = new URL(url, location.origin);
      return /^\/r\/[^/]+$/.test(parsed.pathname)
        ? location.origin + parsed.pathname
        : "";
    } catch {
      return "";
    }
  };
  const channels =
    c?.recommendations.channels.filter((x) =>
      c.selectedChannelIds.includes(x.id),
    ) || [];
  const materialChannel=channels.find(x=>x.id===activeChannel)||channels[0];
  const material=materialChannel?c?.materials?.[materialChannel.id]:undefined;
  function saveMaterial(changes:Partial<Material>){if(!materialChannel)return;return update({materials:{...c.materials,[materialChannel.id]:{letter:'',post:'',tone:'neutral',sent:false,...material,...changes}}})}
  function copyText(value:string){if(!value)return;run(async()=>{try{await navigator.clipboard.writeText(value);msg('Скопировано')}catch{err('Браузер заблокировал копирование. Выделите текст и скопируйте вручную.')}})}
  function adviceCard(item:Campaign|undefined, i=index, inline=false){
    const value=item?advice[item.campaignId]:undefined;
    const message=value?.message||(item?(item.actions.find(a=>!a.done)?.title||'Проверьте результаты кампании'):'Создайте мероприятие: Atlas сравнит даты и поможет выбрать каналы продвижения.');
    return <div className={inline?'recommendation-strip':'advice-card insight-panel'}><div className="insight-content"><div className="ai-heading"><Sparkles size={18}/><b>Совет ИИ</b><em>{value?.mode==='ai'?'ИИ':value?.mode==='rules'?'Резерв · правила':item?'Готов к анализу':'Ожидает кампанию'}</em></div><p>{message}</p><small>{value?'Рекомендация, не гарантированный результат.':item?'Текущий следующий шаг из плана. Нажмите для анализа.':'ИИ не запускается без данных.'}</small></div><div className="insight-buttons">{item?<><button className="primary" onClick={()=>run(async()=>{const out=await api('advice',{campaignId:item.campaignId});setAdvice(old=>({...old,[item.campaignId]:out}))})}>{value?'Обновить совет':'Получить совет ИИ'}</button><button className="text-button" onClick={()=>go(value?.page===7&&!item.actions.some(a=>a.channelId)?3:(value?.page??(item.stage&&item.stage>=6?6:2)),i)}>{value?'Перейти к действию':'Открыть рекомендации'} <ArrowRight size={14}/></button></>:<button className="primary" onClick={()=>go(5)}>Создать мероприятие</button>}</div></div>
  }
  function archiveLegacy(item:Campaign){
    if(!window.confirm('Убрать «'+(item.params.title||item.params.eventType)+'» в архив? Данные и ссылки сохранятся.'))return;
    run(async()=>{await api('archive',{campaignId:item.campaignId,archived:true});setList(old=>old.filter(x=>x.campaignId!==item.campaignId));idx(0);set(0);msg('Мероприятие в архиве. Восстановить можно в разделе «Кампании» → «Архив».')});
  }
  const events = (
    <section>
      <h2>Мои мероприятия</h2>
      <div className='table-search'><input aria-label='Поиск мероприятий' placeholder='Поиск по названию' value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {list.map((x, i) => ({x,i})).filter(({x})=>(x.params.title||x.params.eventType).toLowerCase().includes(search.toLowerCase())).map(({x,i}) => (
        <div className="line" key={x.campaignId}>
          <div>
            <b>{x.params.title || x.params.eventType}</b>
            <small>
              {[
                fmt(x.selectedDate),
                x.params.format,
                x.params.city,
                x.params.venues[0].name,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          <em>{x.stage===7?'Материалы':x.stage===6?'План':'В работе'}</em>
          <div className="row"><button onClick={() => go(x.stage||2, i)}>Продолжить</button><button onClick={()=>archiveLegacy(x)}>В архив</button></div>
        </div>
      ))}
      {!list.length && <div className='empty-state'><h2>Подготовьте первую кампанию</h2><p>Выберите дату, найдите до двух каналов, получите план и отдельные ссылки.</p><button className='primary' onClick={()=>{form(initial);setSlots([]);go(5)}}>Открыть пример</button><button onClick={()=>{form(blank);setSlots([]);go(5)}}>Создать с нуля</button></div>}
    </section>
  );
  return (
    <>
      <aside inert={busy} className={open ? "show" : ""}>
        <button className="brand" onClick={() => go(10)}>
          <span className='logo-mark'><ChartNoAxesColumn size={21}/></span><span className='logo-name'>FORI <strong>Atlas</strong></span>
        </button>
        <div className='nav-caption'>Продвижение</div>
        <nav>
          <button className={page>=10&&workspacePage===10?"active":""} onClick={()=>go(10)}><LayoutDashboard size={18}/>Обзор</button>
          <button className={page>=10&&workspacePage===11?"active":""} onClick={()=>go(11)}><Radio size={18}/>Кампании</button>
          <button className={page>=10&&workspacePage===12?"active":""} onClick={()=>go(12)}><ChartNoAxesColumn size={18}/>Аналитика</button>
          <button className={page===9?"active":""} onClick={()=>go(9)}><CalendarDays size={18}/>Календарь</button>
          <div className="nav-caption">Инструменты</div>
          {icons.map((Icon, i) => i===2?null:(
            <button
              key={i}
              className={page === i||(i===2&&page===9) ? "active" : ""}
              onClick={() => go(i===2?9:i)}
            >
              <Icon size={18} />
              {i===3?"Справочник каналов":names[i]}
            </button>
          ))}

        </nav>
        <footer>
          <em><Layers size={16}/></em>
          <div>
            Организатор<small>{sessionMode==="demo"?"Деморежим":"Личный кабинет"}</small>
          </div>
        </footer>
      </aside>
      <main inert={busy}>
        <header>
          <button
            className="icon mobile"
            aria-label="Меню"
            onClick={() => toggle(!open)}
          >
            <Menu />
          </button>
          <span>Продвижение мероприятий</span>
          <div className='row'><em>{sessionMode==='demo'?'Тестовые данные':'Закрытый кабинет'}</em>{sessionMode==='demo'&&<button onClick={()=>{if(window.confirm('Сбросить только ваше демо?'))run(async()=>{await api('reset',{});setList([]);form(blank);setSlots([]);set(10);location.reload()})}}>Сбросить демо</button>}{realCabinet&&sessionMode==='demo'&&<button onClick={()=>{const password=window.prompt('Пароль кабинета');if(password)run(async()=>{await api('login',{password});location.reload()})}}>{['127.0.0.1','localhost'].includes(location.hostname)?'Внешняя форма · тест':'Войти'}</button>}{sessionMode==='real'&&<button onClick={()=>run(async()=>{await api('logout',{});location.reload()})}>Выйти из кабинета</button>}</div>
        </header>
        <div className="row title">
          <h1>
            {page >= 10 ? ["Обзор","Кампании","Аналитика"][page-10] : page === 0
              ? "Рабочее пространство"
              : page === 2
                ? "Когда лучше провести мероприятие?"
                : page === 3
                  ? "Каналы продвижения"
                  : page === 4
                    ? 'Аналитика'
                    : page===8?'Импорт анонсов':page===9?'Календарь':names[page]}
          </h1>
          {(page < 2||page===9||page===3||page===4) && (
            <button className="primary" onClick={() => go(5)}>
              <Plus size={18} />
              Создать мероприятие
            </button>
          )}
        </div>
        {page !== 5 && alert}
        {(page>=2&&page<=3||page>=5&&page<8 )&&c&&<div className='steps' aria-label='Этап кампании'>{['Событие','Дата','Каналы','План','Материалы','Результаты'].map((name,i)=><span key={name} className={([5,2,3,6,7,4][i]===page?'current':'')}>{i+1}. {name}</span>)}</div>}
        {c && page > 1 && page !== 5 && page!==4 && page<8 && (
          <div className="row info">
            <b>
              {c.params.title || c.params.eventType} · {fmt(c.selectedDate)}
            </b>
            <em>
              {c.recommendations.mode === "rules"
                ? "Режим правил · без ИИ"
                : c.recommendations.mode === "ai"
                  ? "ИИ · приоритет до 8 каналов"
                  : "Режим неизвестен"}
            </em>
            <em>{c.recommendations.sourceMode==="imported"?"База команды и мои источники":"Учебная афиша"}</em>
            {btn(1, "Сменить мероприятие")}
          </div>
        )}
        {page >= 10 ? <CampaignWorkspace key={page+"-"+visit} screen={page} onScreen={setWorkspacePage} onList={()=>go(11)} demo={sessionMode==="demo"} directory={directory} onCalendar={()=>go(9)} onArchiveChange={()=>load()}/> : page === 0 ? (
          <div className='workspace-grid'>
            <div className='workspace-left'>
              <section className='hero-card'>
                <div className='hero-main'>
                  <EventArt title={c?.params.title||'Пицца-питч'}/>
                  <div className='hero-copy'>
                    <span className='eyebrow'>{c?'ТЕКУЩЕЕ МЕРОПРИЯТИЕ':'НАЧНИТЕ ПЛАНИРОВАНИЕ'}</span>
                    <h2>{c?.params.title||'Соберите нужную аудиторию'}</h2>
                    {c?<><div className='hero-meta'><span><CalendarDays size={15}/>{fmt(c.selectedDate)}</span><span><MapPin size={15}/>{c.params.venues[0].name}</span><span><Users size={15}/>{c.params.goal} участников · цель</span></div><div className='progress-track'><span style={{width:Math.round((c.actions.filter(a=>a.done).length/Math.max(1,c.actions.length))*100)+'%'}}/></div><small>{c.actions.filter(a=>a.done).length} из {c.actions.length} задач выполнено</small><button className='primary' onClick={()=>go(c.stage||2)}>Продолжить <ArrowRight size={16}/></button></>:<><p>Atlas проверит доступные даты и пересечения, подберёт каналы для вашей аудитории и поможет подготовить продвижение.</p><div className='row hero-actions'><button className='primary' onClick={()=>go(5)}>Начать планирование <ArrowRight size={16}/></button><button onClick={()=>{form(initial);setSlots([]);go(5)}}>Открыть пример</button></div></>}
                  </div>
                </div>
                {adviceCard(c,index,true)}
              </section>
              {events}
              {!c&&<section className='dashboard-upcoming'><div className='row'><h2>Ближайшие события</h2><button className='text-button' onClick={()=>go(9)}>Вся афиша <ArrowRight size={14}/></button></div>{directory.filter(e=>e.start>=todayISO()).sort((a,b)=>a.start.localeCompare(b.start)).slice(0,3).map(e=><div className='line' key={e.id}><div><small>{shortDate(e.start)} · {e.city}</small><b>{e.title}</b></div><em className={e.review!=='false'?'review-badge':''}>{e.review!=='false'?'На проверке':'Из базы'}</em><button className='text-button' onClick={()=>{setCalendarDate(e.start);go(9)}}>Подробнее</button></div>)}</section>}
            </div>
            <div className='workspace-right'>
              <CalendarBoard mini date={calendarDate} entries={calendarItems(directory,list)} onDate={setCalendarDate} onCampaign={i=>go(2,i)} openCalendar={d=>{setCalendarDate(d);go(9)}}/>
              <section className='dashboard-actions'><div className='row'><h2>{c?'Ближайшие действия':'Ближайшие сроки'}</h2>{c&&<button className='icon' aria-label='Открыть весь план' onClick={()=>go(6)}><ArrowUpRight size={17}/></button>}</div>{c?.actions.length?c.actions.filter(a=>!a.done).slice(0,3).map((a,i)=><div className='dashboard-task' key={i}><span className='task-check'/><small>{fmt(a.date)}</small><b>{a.title}</b></div>):<><p>Ближайшие сроки из открытых источников</p>{calendarItems(directory,[]).filter(x=>x.kind==='deadline'&&x.date>=todayISO()).slice(0,3).map(x=><button className='dashboard-task deadline-preview' key={x.id} onClick={()=>{setCalendarDate(x.date);go(9)}}><span className='task-check'/><small>{shortDate(x.date)}</small><b>{x.title}</b></button>)}</>}{c&&<button className='text-button' onClick={()=>go(c.stage&&c.stage>=6?6:2)}>Все действия <ArrowRight size={15}/></button>}</section>
              
            </div>
          </div>
        ) : page === 1 ? (
          <><div className='filter-bar'><div className='filter-tabs'>{[['all','Все'],['active','В работе'],['draft','Подготовка']].map(([key,title])=><button className={eventFilter===key?'primary':''} key={key} onClick={()=>setEventFilter(key)}>{title} {key==='all'?list.length:key==='active'?list.filter(x=>(x.stage||2)>=3).length:list.filter(x=>(x.stage||2)<3).length}</button>)}</div><input aria-label='Поиск мероприятий' placeholder='Поиск мероприятий' value={search} onChange={e=>setSearch(e.target.value)}/></div><div className='event-cards'>{list.map((x,i)=>({x,i})).filter(({x})=>(eventFilter==='all'||(eventFilter==='active'?(x.stage||2)>=3:(x.stage||2)<3))&&(x.params.title||x.params.eventType).toLowerCase().includes(search.toLowerCase())).map(({x,i})=><section className='event-card' key={x.campaignId}><div className='event-card-head'><EventArt title={x.params.title||''}/><div><em>{(x.stage||2)>=3?'В работе':'Подготовка'}</em><h2>{x.params.title||x.params.eventType}</h2><small>{fmt(x.selectedDate)} · {x.params.venues[0].name} · {x.params.format||'Формат не указан'}</small><small>Цель — {x.params.goal} участников</small><div className='progress-track'><span style={{width:Math.round((x.actions.filter(a=>a.done).length/Math.max(1,x.actions.length))*100)+'%'}}/></div><small>{x.actions.filter(a=>a.done).length} из {x.actions.length} задач</small></div></div>{adviceCard(x,i,true)}<div className='row'><button className='primary' onClick={()=>go(x.stage||2,i)}>Продолжить</button><button onClick={()=>go(4,i)}>Результаты</button><button className='text-button' onClick={()=>go(2,i)}>Изменить дату</button></div></section>)}<button className='new-event-card' onClick={()=>{form(blank);setSlots([]);go(5)}}><Plus size={27}/><b>Создать новое мероприятие</b><small>Начните с цели и даты</small></button></div><section className="team-event-directory"><div className="row"><h2>Афиша команды</h2><em>{directory.length} событий</em><button className="text-button" onClick={()=>go(9)}>Открыть календарь →</button></div><p>Внешние события из базы Димы — не ваши кампании. Даты и условия уточняйте в источнике.</p><div className="team-event-grid">{directory.filter(x=>(x.title+" "+x.city).toLowerCase().includes(search.toLowerCase())).map(x=><div className="team-event-card" key={x.id}><span className="team-event-icon"><CalendarDays size={21}/></span><div><small>{shortDate(x.start)}{x.end!==x.start?' – '+shortDate(x.end):''} · {x.city}</small><b>{x.title}</b><div className="row"><em className={x.review!=='false'?'review-badge':''}>{x.review!=='false'?'На проверке':'Из базы команды'}</em><a href={x.source} target="_blank" rel="noreferrer">Источник <ArrowUpRight size={12}/></a></div></div></div>)}</div></section></>
        ) : page === 5 ? (
          <form className='create-layout' onSubmit={e=>{e.preventDefault();run(create)}}>
            <section className='form-core'><div className='row form-heading'><div><h2>О мероприятии</h2><p>Что организуете, для кого и какой результат нужен?</p></div><button type='button' onClick={()=>{form(initial);setSlots([])}}>Заполнить пример</button></div>
              <div className='fields compact-fields'>
                <label className='field-wide'>Название<input required placeholder='Например, Пицца-питч МФТИ' value={f.title} onChange={e=>form({...f,title:e.target.value})}/></label>
                <label>Тематика<input required placeholder='Технологическое предпринимательство' value={f.topic} onChange={e=>form({...f,topic:e.target.value})}/></label>
                <label>Аудитория<input required placeholder='Студенты, стартап-команды' value={f.audience} onChange={e=>form({...f,audience:e.target.value})}/></label>
                <label>Своя площадка<input required placeholder='МФТИ, аудитория…' value={f.venue} onChange={e=>form({...f,venue:e.target.value})}/></label>
                <label>Цель, участников<input required type='number' min='1' max='100000' value={f.goal} onChange={e=>form({...f,goal:e.target.value})}/></label>
                <label>Бюджет продвижения, ₽<input type='number' min='0' value={f.budget} onChange={e=>form({...f,budget:Number(e.target.value)})}/></label>
              </div>
              {sessionMode==='demo'&&<div className='source-mode'><b>Источник событий и каналов</b><div className='segmented'><button type='button' className={f.sourceMode==='imported'?'primary':''} onClick={()=>form({...f,sourceMode:'imported'})}>Мои источники</button><button type='button' className={f.sourceMode==='sample'?'primary':''} onClick={()=>form({...f,sourceMode:'sample'})}>Учебная афиша</button></div><small>{f.sourceMode==='imported'?'База команды и ваши загруженные карточки; без вымышленных мероприятий.':'Тестовые события и каналы для демонстрации.'}</small><button className='text-button' type='button' onClick={()=>go(8)}>Добавить источники ↗</button></div>}
              <details className='advanced-fields'><summary>Дополнительные параметры</summary><div className='fields compact-fields'>
                {([['city','Город'],['eventType','Тип мероприятия'],['format','Формат'],['cost','Стоимость площадки, ₽'],['own','Собственные каналы через запятую'],['registrationUrl','Ссылка регистрации']] as [keyof Fields,string][]).map(([k,label])=><label key={k}>{label}<input type={k==='cost'?'number':k==='registrationUrl'?'url':'text'} min={k==='cost'?0:undefined} value={String(f[k])} onChange={e=>form({...f,[k]:k==='cost'?Number(e.target.value):e.target.value})}/></label>)}
              </div></details>
            </section>
            <section className='form-date'><h2>Когда провести?</h2><p>Укажите известную дату или период, в котором площадка доступна.</p>
              <div className='segmented'><button type='button' className={!f.fixedDate?'primary':''} onClick={()=>form({...f,fixedDate:false})}>Подобрать дату</button><button type='button' className={f.fixedDate?'primary':''} onClick={()=>form({...f,fixedDate:true})}>Дата известна</button></div>
              <div className='fields compact-fields'><label>{f.fixedDate?'Дата мероприятия':'Начало периода'}<input type='date' required value={f.start} onChange={e=>form({...f,start:e.target.value})}/></label>{!f.fixedDate&&<label>Конец периода<input type='date' min={f.start} required value={f.end} onChange={e=>form({...f,end:e.target.value})}/></label>}</div>
              {!f.fixedDate&&<div className='availability'><b>Доступные дни площадки</b><div className='row'><button type='button' onClick={()=>{const v=allDays(f.start,f.end);if(!v){err('Укажите период до 61 дня');return}form({...f,available:v})}}>Все дни периода доступны</button><button type='button' className='text-button' onClick={()=>form({...f,available:''})}>Очистить</button></div><div className='row'><input aria-label='Свободный день' type='date' min={f.start} max={f.end} value={newDay} onChange={e=>setNewDay(e.target.value)}/><button type='button' disabled={!newDay||newDay<f.start||newDay>f.end} onClick={()=>{form({...f,available:[...new Set([...f.available.split(',').map(x=>x.trim()).filter(Boolean),newDay])].sort().join(', ')});setNewDay('')}}>Добавить день</button></div><div className='chips'>{f.available.split(',').map(x=>x.trim()).filter(Boolean).map(d=><button type='button' key={d} onClick={()=>form({...f,available:f.available.split(',').map(x=>x.trim()).filter(x=>x!==d).join(', ')})}>{fmt(d)} ×</button>)}</div>
              <details className='advanced-fields'><summary>Исключить недоступные дни</summary><div className='row'><input aria-label='Недоступный день' type='date' value={newExcluded} onChange={e=>setNewExcluded(e.target.value)}/><button type='button' disabled={!newExcluded} onClick={()=>{form({...f,excluded:[...new Set([...f.excluded.split(',').map(x=>x.trim()).filter(Boolean),newExcluded])].sort().join(', ')});setNewExcluded('')}}>Исключить день</button></div><div className='chips'>{f.excluded.split(',').map(x=>x.trim()).filter(Boolean).map(d=><button type='button' key={d} onClick={()=>form({...f,excluded:f.excluded.split(',').map(x=>x.trim()).filter(x=>x!==d).join(', ')})}>{fmt(d)} ×</button>)}</div></details></div>}
              <details className='advanced-fields'><summary>Уточнить время (необязательно)</summary>{slots.map((slot,i)=><div className='line slots' key={i}>{(['date','start','end'] as const).map(k=><label key={k}>{k==='date'?'Дата':k==='start'?'С':'До'}<input type={k==='date'?'date':'time'} value={slot[k]} onChange={e=>setSlots(slots.map((v,j)=>j===i?{...v,[k]:e.target.value}:v))}/></label>)}<button type='button' onClick={()=>setSlots(slots.filter((_,j)=>j!==i))}>Убрать</button></div>)}<button type='button' onClick={()=>setSlots([...slots,{date:f.fixedDate?f.start:(f.available.split(',')[0].trim()||f.start),start:'',end:''}])}>Добавить интервал</button></details>
            </section>
            <section className='create-outcome'><div className='row'><div className='strip-icon'><Sparkles size={22}/></div><h2>Что получите</h2></div><div><CheckCircle2 size={17}/> Сравнение дат и причины выбора</div><div><CheckCircle2 size={17}/> До двух подходящих каналов</div><div><CheckCircle2 size={17}/> План, тексты и ссылки для продвижения</div><p>Площадку вы выбираете сами. Atlas не обещает количество посетителей.</p><small>{draftStatus}</small>{alert}<button disabled={busy} className='primary' type='submit'>{f.fixedDate?'Проверить дату и подобрать каналы':'Подобрать даты'} <ArrowRight size={18}/></button></section>
          </form>
        ) : page === 8 ? (
          <div className='catalog-layout'>
            <section><h2>Добавить событие из Telegram</h2><p>Вставьте текст публичного анонса и ссылку на пост. Atlas выделит дату и название для ручной проверки. Личные чаты не импортируются.</p>
              <label>Ссылка на публичный пост<input type='url' placeholder='https://t.me/channel/123' value={importSource} onChange={e=>setImportSource(e.target.value)}/></label>
              <label>Текст анонса<textarea rows={6} placeholder={'Название мероприятия\n25 января 2027, 18:00\nОписание…'} value={importText} onChange={e=>{setImportText(e.target.value);setAnalysisDates(null)}}/></label>
              <button className='primary' disabled={!importText.trim()} onClick={()=>run(async()=>{setImportConfirm(false);setImportDraft(await api('catalog/preview',{text:importText,source:importSource}))})}>Разобрать анонс <ArrowRight size={16}/></button><button className='text-button' disabled={!importText.trim()||importText.length>4000} onClick={()=>run(async()=>{setAnalysisDates(await api('catalog/analyze',{text:importText,useAI:true,public:true}))})}><Sparkles size={16}/> ИИ: разобрать сроки</button>{analysisDates&&<div className='import-preview'><div className='row'><h2>Анализ сроков</h2><em>{analysisDates.mode==='ai'?'Ответ ИИ':'Проверка по правилам'}</em></div>{analysisDates.analysis.review===true&&<p className='subtle-warning'>Противоречие: нужна ручная сверка официальных страниц.</p>}{Object.entries({event_start:'Начало',event_end:'Завершение',application_deadline:'Заявка на акселератор',general_competition_deadline:'Общий конкурс',final_date:'Финал',registration_deadline:'Дедлайн регистрации',listener_deadline_candidate:'Срок слушателей (кандидат)',visitor_registration_open:'Открытие регистрации',speaker_deadline:'Подача докладов'}).map(([k,label])=>analysisDates.analysis[k]&&<div className='date-analysis-row' key={k}><span>{label}</span><b>{String(analysisDates.analysis[k])}</b></div>)}{analysisDates.analysis.registration_required===true&&<p>Регистрация обязательна. Неуказанный дедлайн остаётся неизвестным.</p>}<small>Вывод требует проверки по исходному анонсу; карточка не меняется автоматически.</small></div>}
              {importDraft&&<div className='import-preview'><h2>Проверьте карточку</h2><small>Извлечение по правилам. Данные не отправляются в модель.</small>{importDraft.warnings.map(x=><p className='subtle-warning' key={x}>{x}</p>)}<div className='fields compact-fields'>{([['title','Название'],['date','Дата'],['time','Время'],['city','Город / Онлайн'],['audience','Аудитория'],['source','Источник']] as [keyof ImportDraft,string][]).map(([k,label])=><label key={k}>{label}<input type={k==='date'?'date':k==='time'?'time':k==='source'?'url':'text'} value={String(importDraft[k])} onChange={e=>{setImportConfirm(false);setImportDraft({...importDraft,[k]:e.target.value})}}/></label>)}</div><label className='confirmation-row'><input type='checkbox' checked={importConfirm} onChange={e=>setImportConfirm(e.target.checked)}/> Проверил дату, аудиторию и исходный публичный пост</label><button className='primary' disabled={!importConfirm||!importDraft.title||!importDraft.date||!importDraft.audience||!importDraft.city||!importDraft.source} onClick={()=>run(async()=>{const out=await api('catalog',{...importDraft,confirmed:true});setCatalog(await api('catalog'));setDirectory(await api('events'));setImportDraft(null);setImportText('');setImportSource('');msg(out.duplicate?'Событие уже в базе':'Событие добавлено. Учтётся в новых рекомендациях.')})}>Добавить в базу</button></div>}
              <details className='advanced-fields csv-import'><summary>Загрузить готовую базу событий (CSV)</summary><p>До 50 карточек, 200 КБ. Только публичные данные. Сомнительные строки остаются на проверке и не влияют на рекомендации.</p><label>Файл CSV<input type='file' accept='.csv,text/csv,text/plain' onChange={async e=>{const file=e.target.files?.[0];setCsvPreview(null);setCsvConfirm(false);setCsvText('');setCsvName('');if(!file)return;if(file.size>200000){err('CSV должен быть до 200 КБ');return}try{setCsvText(await file.text());setCsvName(file.name)}catch{err('Не удалось прочитать файл')}}}/></label>
              <button disabled={!csvText} onClick={()=>run(async()=>{setCsvConfirm(false);setCsvPreview(await api('catalog/csv/preview',{text:csvText}))})}>Проверить CSV</button>
              {csvPreview&&<div className='import-preview'><h2>{csvName}</h2><p>{csvPreview.valid} корректных по формату · {csvPreview.pending} на проверке · {csvPreview.rejected} с ошибками</p><div className='csv-rows'>{csvPreview.cards.map((x,i)=><div className='line' key={i}><div><b>{x.title}</b><small>{x.start} · {x.city} · {x.audience}</small><a target='_blank' rel='noreferrer' href={x.source}>Источник <ArrowUpRight size={12}/></a></div><em>{x.review==='false'?'Формат проверен':'На проверке'}</em></div>)}{csvPreview.rows.filter(x=>!x.accepted).map(x=><p className='subtle-warning' key={x.row}>Строка {x.row}: {x.errors.join('; ')}</p>)}</div><label className='confirmation-row'><input type='checkbox' checked={csvConfirm} onChange={e=>setCsvConfirm(e.target.checked)}/> Проверил источники и разрешаю импорт корректных строк</label><button className='primary' disabled={!csvConfirm||!csvPreview.valid} onClick={()=>run(async()=>{const out=await api('catalog/csv',{text:csvText,confirmed:true});setCatalog(await api('catalog'));setDirectory(await api('events'));setCsvText('');setCsvName('');setCsvPreview(null);setCsvConfirm(false);msg('Добавлено: '+out.imported+' · дубликаты: '+out.skipped+' · отклонено: '+out.rejected)})}>Импортировать CSV</button></div>}</details>
            </section>
            <section><h2>Добавленные события</h2><p>Ваши записи дополняют базу команды. Выберите «Мои источники» при создании мероприятия — учебная афиша будет исключена.</p>{!catalog.length?<div className='empty-state'><CalendarDays size={28}/><b>Пока нет импортированных событий</b><small>Добавьте первый анонс.</small></div>:catalog.map(x=><div className='line' key={x.id}><div><b>{x.title}</b><small>{fmt(x.start)} · {x.city} · {x.audience}</small><a target='_blank' rel='noreferrer' href={x.source}>Источник <ArrowUpRight size={12}/></a></div><em>{x.review==='true'?'На проверке':x.importKind==='csv'?'Импорт CSV':'Проверено вами'}</em></div>)}</section>
          </div>
        ) : page===9 ? (
          <><div className="metric-row calendar-metrics"><section><small>Событий в базе</small><strong>{directory.length}</strong><small>Открытые источники и свои записи</small></section><section><small>Мои мероприятия</small><strong>{list.length}</strong><small>Рабочий кабинет</small></section><section><small>На проверке</small><strong>{directory.filter(e=>e.review!=='false').length}</strong><small>Не участвуют в рекомендациях</small></section></div><CalendarBoard date={calendarDate} entries={calendarItems(directory,list)} onDate={setCalendarDate} onCampaign={i=>go(2,i)}/><button className="text-button calendar-import" onClick={()=>go(8)}><FileInput size={16}/> Импорт анонсов</button></>
        ) : page===3&&!c ? (
          <DirectoryChannels events={directory} onCreate={()=>go(5)}/>
        ) : page===4&&!c ? (
          <Analytics stats={[]} example={sessionMode==='demo'} advice={adviceCard(undefined)} onCreate={()=>{form(initial);setSlots([]);go(5)}} onRefresh={()=>{}} onExpense={()=>{}}/>
        ) : !c ? (
          empty
        ) : page === 2 ? (
          <>
            <div className="grid">
              <section className='date-cards'>
                <h2>Варианты проведения</h2>
                {c.recommendations.recommendedDates.map((d) => (
                  <div className={'line date-card '+(c.selectedDate===d.date?'chosen':'')} key={d.date}>
                    <div>
                      <b>
                        {fmt(d.date)} · {d.time || "Время не задано"}
                      </b>
                      <small>{d.reason}</small>{d.risk&&<small>Риск: {d.risk}</small>}
                      {c.params.venues[0].availableTimes?.[d.date]?.length ? (
                        <small>
                          Доступные часы ·{" "}
                          {c.params.venues[0].availableTimes[d.date]
                            .map((t) => t.start + "–" + t.end)
                            .join(", ")}
                        </small>
                      ) : null}
                      {!!d.conflicts.length && (
                        <p>Пересечения: {d.conflicts.map(id=>c.recommendations.eventReferences?.find(r=>r.id===id)?.title||id).join(', ')}</p>
                      )}
                    </div>
                    <button className={c.selectedDate===d.date?'primary':''} onClick={() => selectDate(d.date)}>
                      {c.selectedDate === d.date ? "Выбрано" : "Выбрать"}
                    </button>
                  </div>
                ))}
              </section>
              <Calendar
                key={c.selectedDate}
                date={c.selectedDate}
                marks={c.recommendations.recommendedDates.map((d) => d.date)}
                select={(date) => selectDate(date)}
              />
            </div>
            <section className='date-next'><div><h2>Выбрано: {fmt(c.selectedDate)}</h2><p>Далее подберём каналы привлечения и план продвижения.</p></div><button className='primary' onClick={()=>run(async()=>{await persist({...c,stage:3});go(3)})}>Утвердить дату</button></section><details className='advanced-fields date-warning'><summary>Предупреждения и ограничения ({c.recommendations.warnings.length})</summary>{c.recommendations.warnings.map((x) => (
              <p key={x}>{x}</p>
            ))}</details>
            {!!c.recommendations.eventReferences?.length && (
              <section>
                <h2>События с похожей аудиторией</h2>
                <p>Период программы и срок из карточки могут относиться к разным этапам. Проверьте условия участия в описании.</p>
                {c.recommendations.eventReferences.map(ref => (
                  <details key={ref.id}>
                    <summary>{ref.title}</summary>
                    <p>Проведение · {ref.start}{ref.start !== ref.end ? " — " + ref.end : ""}</p>
                    <p>Срок из карточки · {ref.deadline || "не указан"}</p>
                    <p>{ref.description}</p>
                    {/^https?:\/\//.test(ref.source) && <a href={ref.source} target="_blank" rel="noreferrer">Источник события <ArrowUpRight size={12}/></a>}
                  </details>
                ))}
              </section>
            )}
            {!!c.recommendations.sources?.length && (
              <section>
                <details className="source-list"><summary>Источники событий ({c.recommendations.sources.length})</summary><small>{c.recommendations.sourceMode==="imported"?"Ссылки из загруженных карточек; актуальность и условия нужно проверять.":"В учебной афише ссылки иллюстративные, не подтверждают внешнее мероприятие."}</small>
                {c.recommendations.sources.filter(url => /^https?:\/\//.test(url)).map(url => (
                  <div className="line" key={url}>
                    <a href={url} target="_blank" rel="noreferrer">{url}</a>
                  </div>
                ))}
              </details></section>
            )}
            
          </>
        ) : page === 3 ? (
          <>
            <div className='campaign-select'><label>Мероприятие <select value={c.campaignId} onChange={e=>go(3,list.findIndex(x=>x.campaignId===e.target.value))}>{list.map(x=><option value={x.campaignId} key={x.campaignId}>{x.params.title||x.params.eventType}</option>)}</select></label></div><div className='metric-row'><section><small>Подключено каналов</small><strong>{channels.length} из 2</strong><small>Выбранные каналы продвижения</small></section><section><small>Общий охват аудитории</small><strong>—</strong><small>Охват не подключён</small></section><section><small>Переходы на регистрацию</small><strong>{stats.length?stats.reduce((n,x)=>n+x.clicks,0):'—'}</strong><small>По индивидуальным ссылкам</small></section></div><div className='channels-layout'>
            <section>
              <div className='row'><h2>Публикации и каналы продвижения</h2><em>{c.selectedChannelIds.length} из 2</em></div>
              {!c.recommendations.channels.length && (
                <p>Подходящих каналов нет. Добавьте свой канал или сохраните черновик.</p>
              )}
              {c.recommendations.channels.some(x => x.eventId || x.placement_permission) && (
                <p>Публикация на внешних ресурсах не подтверждена. Выбор канала не отправляет заявку.</p>
              )}
              {c.recommendations.channels.map((x) => (
                <div className={'line '+(selectedMap===x.id?'highlight':'')} id={'channel-'+x.id} key={x.id}>
                  <input
                    type="checkbox"
                    aria-label={x.name}
                    checked={c.selectedChannelIds.includes(x.id)}
                    disabled={!c.selectedChannelIds.includes(x.id)&&(c.selectedChannelIds.length>=2||(x.cost??0)+channels.reduce((sum,ch)=>sum+(ch.cost??0),0)>c.params.budget)}
                    onChange={(e) =>
                      update({
                        selectedChannelIds: e.target.checked
                          ? [...c.selectedChannelIds, x.id]
                          : c.selectedChannelIds.filter((id) => id !== x.id),
                      })
                    }
                  />
                  <div className='channel-card-head'><span className='channel-avatar'><Radio size={21}/></span><div><b>{x.name}</b>
                    <small>
                      {x.reason} ·{" "}
                      {x.date ? fmt(x.date) : "Дата размещения не задана"}
                    </small></div>
                  </div>
                  <small className='channel-meta'>{x.city||'Город не указан'} · {channelTypeLabels[x.type||'']||x.type||'Тип не указан'} · {x.cost===undefined?'Стоимость неизвестна':x.cost+' ₽'}</small>{x.audience&&<small>Аудитория: {x.audience}</small>}<details className='channel-details'><summary>Почему подходит и условия</summary>{x.contact&&<small>Контакт: {x.contact}</small>}{x.risk&&<small>{x.risk}</small>}{x.verifiedAt&&<small>Проверено: {x.verifiedAt}</small>}{x.evidence && <small>{x.evidence}</small>}</details>
                  {x.url && /^https?:\/\//.test(x.url) && (
                    <a href={x.url} target="_blank" rel="noreferrer">
                      Источник ↗
                    </a>
                  )}
                </div>
              ))}
            </section>
            <div className='channels-side'>{adviceCard(c)}<section className='advice-card'><div className='row'><Sparkles size={21}/><h2>Совет по каналам</h2></div><p>{c.recommendations.mode==='ai'?'ИИ расставил до 8 каналов по приоритету. ':''}Сравните аудиторию, срок и условия размещения. Выберите до двух каналов, затем сформируйте план. Стоимость и согласие с организатором проверяются вручную.</p><p><b>Известная стоимость: {channels.reduce((sum,x)=>sum+(x.cost??0),0)} ₽ из {c.params.budget} ₽</b>. {channels.some(x=>x.cost===undefined||x.cost===null)?'Есть каналы с неизвестной ценой; уточните условия.':''}</p><button className='primary' disabled={!channels.length} onClick={()=>run(async()=>{const actions=buildActions(c,channels);await persist({...c,actions,stage:6});edit(actions);set(6)})}>Сформировать план</button></section><section><h2>Шаблоны анонсов</h2><div className='template-row'><span>Пост для Telegram</span><button className='text-button' disabled={!channels.length||!c.actions.some(x=>x.channelId)} onClick={()=>go(7)}>Создать</button></div><div className='template-row'><span>Email-приглашение</span><button className='text-button' disabled={!channels.length||!c.actions.some(x=>x.channelId)} onClick={()=>go(7)}>Создать</button></div><small>Выберите канал и сформируйте план, чтобы подготовить тексты.</small></section><details className='map-collapsed'><summary>Карта и координаты каналов</summary><ChannelMap channels={c.recommendations.channels} selected={selectedMap} onSelect={id=>{setSelectedMap(id);document.getElementById('channel-'+id)?.scrollIntoView({block:'center',behavior:'smooth'})}}/></details></div></div><section><h2>Добавить свой канал</h2><div className='row'><input placeholder='Название канала' value={ownName} onChange={e=>setOwnName(e.target.value)}/><button disabled={!ownName.trim()} onClick={()=>{const x={id:crypto.randomUUID(),name:ownName.trim(),reason:'Свой канал организатора',date:null,url:null};update({recommendations:{...c.recommendations,channels:[...c.recommendations.channels,x]}});setOwnName('')}}>Добавить</button></div></section>

          </>
        ) : page === 6 ? (
          <>
            <section className="plan-summary"><div><h2>{draft.filter(a=>a.done).length} из {draft.length} задач выполнено</h2><p>Проверьте сроки и тексты задач. План можно изменить.</p><div className="progress-track"><span style={{width:100*draft.filter(a=>a.done).length/Math.max(1,draft.length)+"%"}}/></div></div>            <div className="row plan-controls">
              <button
                className="secondary"
                disabled={draft.some((a) => !a.date || !a.title.trim())}
                onClick={() => {update({actions:draft,stage:6});}}
              >
                Сохранить план
              </button>
              {btn(3, "Сменить каналы")}
              <button className='primary' disabled={!channels.length||draft.some(a=>!a.title.trim()||!a.date)} onClick={()=>run(async()=>{if(draft.some(a=>c.recommendations.promotionStart&&a.date<c.recommendations.promotionStart))throw Error('Проверьте сроки задач');await persist({...c,actions:draft,stage:7});set(7)})}>Подготовить материалы</button>
            </div>
 </section>
            <section className="plan-list">
              {draft.map((a, i) => (
                <div className="line" key={i}>
                  {(["date", "title"] as const).map((k) => (
                    <input
                      key={k}
                      min={k==='date'?c.recommendations.promotionStart:undefined}
                      aria-label={k === "date" ? "Дата действия" : "Действие"}
                      disabled={!a.editable}
                      type={k === "date" ? "date" : "text"}
                      value={a[k]}
                      onChange={(e) =>
                        edit(
                          draft.map((b, j) =>
                            j === i ? { ...b, [k]: e.target.value } : b,
                          ),
                        )
                      }
                    />
                  ))}{" "}<small>{channels.find(x=>x.id===a.channelId)?.name||'Мероприятие'}</small><label><input type='checkbox' checked={!!a.done} onChange={e=>edit(draft.map((b,j)=>j===i?{...b,done:e.target.checked}:b))}/> Выполнено</label><button aria-label='Удалить задачу' onClick={()=>edit(draft.filter((_,j)=>j!==i))}>Удалить</button>
                </div>
              ))}
              <button
                onClick={() =>
                  edit([
                    ...draft,
                    { title: "", date: c.selectedDate, editable: true },
                  ])
                }
              >
                Добавить действие
              </button>
            </section>
          </>
        ) : page === 7 ? (
          <>
            {!channels.length ? <section><p>Выберите канал перед подготовкой материалов.</p>{btn(3,'К каналам',true)}</section>:<div className='materials-layout'><section><h2>Выбранные каналы</h2>{channels.map(x=><button className={materialChannel?.id===x.id?'primary':''} key={x.id} onClick={()=>chooseChannel(x.id)}>{x.name}</button>)}</section><section><h2>Письмо и публикация</h2>{materialChannel&&<>{material?.mode&&<p className='material-mode'>{material.mode==='ai'?'Черновик ИИ · проверьте перед отправкой':'Редактируемый шаблон · без ИИ'}</p>}<label>Тон<select value={material?.tone||'neutral'} onChange={e=>saveMaterial({tone:e.target.value})}><option value='neutral'>Нейтральный</option><option value='friendly'>Дружелюбный</option><option value='formal'>Деловой</option></select></label><button className='primary' onClick={()=>run(async()=>{let next=c;if(!safeLink(materialChannel.id)){const out=await api('links',{campaignId:c.campaignId,positionId:materialChannel.id,registrationUrl:sessionMode==='demo'?'demo':c.params.registrationUrl||'demo'});next=await persist({...c,links:{...c.links,[materialChannel.id]:out.url}})}const out=await api('materials',{campaignId:c.campaignId,channelId:materialChannel.id,tone:material?.tone||'neutral'});const old=material||{letter:'',post:'',sent:false,tone:'neutral'};await persist({...next,materials:{...next.materials,[materialChannel.id]:{...old,letter:out.letter,post:out.post,mode:out.mode,versions:[...(old.versions||[]),...(old.letter||old.post?[{letter:old.letter,post:old.post}]:[])]}}});msg(out.reason)})}>{material?.letter?'Новая версия':'Подготовить черновики'}</button><label>Письмо<textarea rows={8} key={materialChannel.id+'letter'+(material?.letter||'')} defaultValue={material?.letter||''} onBlur={e=>saveMaterial({letter:e.target.value})}/></label><button disabled={!material?.letter} onClick={()=>copyText(material?.letter||'')}>Копировать письмо</button><label>Пост<textarea rows={8} key={materialChannel.id+'post'+(material?.post||'')} defaultValue={material?.post||''} onBlur={e=>saveMaterial({post:e.target.value})}/></label><button disabled={!material?.post} onClick={()=>copyText(material?.post||'')}>Копировать пост</button>{!!material?.versions?.length&&<details><summary>Предыдущие версии</summary>{material.versions.map((v,i)=><div key={i}><p>{v.letter}</p><p>{v.post}</p></div>)}</details>}</>}</section><section><h2>Следующее действие</h2><p>{materialChannel?.contact||'Контакт не подтверждён'}</p><p>Обращение: {c.actions.find(a=>a.channelId===materialChannel?.id)?.date||'нет даты'}</p>{materialChannel&&safeLink(materialChannel.id)&&<><a href={safeLink(materialChannel.id)} target='_blank' rel='noreferrer'>{safeLink(materialChannel.id)}</a><button onClick={()=>copyText(safeLink(materialChannel.id))}>Копировать ссылку</button></>}<p>Отправка выполняется только вами вручную.</p><button disabled={!material?.letter} onClick={()=>saveMaterial({sent:!material?.sent})}>{material?.sent?'Отменить отметку':'Отметить отправленным'}</button>{material?.sent&&<em>Отправлено вручную</em>}</section></div>}
            {btn(4,'К результатам',true)}
          </>
        ) : (
          <>
            <div className='campaign-select'><label>Мероприятие <select value={c.campaignId} onChange={e=>go(4,list.findIndex(x=>x.campaignId===e.target.value))}>{list.map(x=><option value={x.campaignId} key={x.campaignId}>{x.params.title||x.params.eventType}</option>)}</select></label></div>
            <Analytics campaign={c} stats={stats} example={false} advice={adviceCard(c)} onCreate={()=>go(5)} onRefresh={refresh} onExpense={expenses=>update({expenses})}/>

          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
