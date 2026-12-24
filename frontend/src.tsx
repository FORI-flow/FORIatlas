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
  Menu,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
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
};
type Fields = typeof initial;
const blank: Fields = {...initial,title:'',topic:'',audience:'',venue:'',available:'',goal:'50'};
type Material = {letter:string;post:string;sent:boolean;tone:string;versions?:{letter:string;post:string}[]};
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
type Stat = { positionId: string; clicks: number; signups: number | null; days?:{date:string;clicks:number}[] };
const names = [
  "Обзор",
  "Мероприятия",
  "Календарь",
  "Каналы продвижения",
  "Аналитика",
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
function App() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [sessionMode,setSessionMode]=useState('demo');
  const [realCabinet,setRealCabinet]=useState(false);
  const [search,setSearch]=useState('');
  const [activeChannel,chooseChannel]=useState('');
  const [newDay,setNewDay]=useState('');
  const [newExcluded,setNewExcluded]=useState('');
  const [ownName,setOwnName]=useState('');
  const [draftStatus,setDraftStatus]=useState('');
  const [selectedMap,setSelectedMap]=useState('');
  const submitting=useRef(false);
  const [loaded, ready] = useState(false);
  const [list, setList] = useState<Campaign[]>([]),
    [index, idx] = useState(0),
    c = list[index];
  const [page, set] = useState(0),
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
      setList(await loadPlans());
      const saved=await api('draft'); if(saved?.fields){form({...blank,...saved.fields});setSlots(saved.slots||[]);}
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
    setList(old=>old.map(x=>x.campaignId===next.campaignId?next:x));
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
    if(p===7)chooseChannel('');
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
    if (page === 4 && c) {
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
    <div role="status" aria-live="polite">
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
  const events = (
    <section>
      <h2>Текущие мероприятия</h2>
      <input aria-label='Поиск мероприятий' placeholder='Поиск по названию' value={search} onChange={e=>setSearch(e.target.value)}/>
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
          <button onClick={() => go(x.stage||2, i)}>Продолжить</button>
        </div>
      ))}
      {!list.length && <div className='empty-state'><h2>Подготовьте первую кампанию</h2><p>Выберите дату, найдите до двух каналов, получите план и отдельные ссылки.</p><button className='primary' onClick={()=>{form(initial);setSlots([]);go(5)}}>Открыть пример</button><button onClick={()=>{form(blank);setSlots([]);go(5)}}>Создать с нуля</button></div>}
    </section>
  );
  return (
    <>
      <aside inert={busy} className={open ? "show" : ""}>
        <button className="brand" onClick={() => go(0)}>
          FORI <strong>Atlas</strong>
        </button>
        <small>ОСП МФТИ</small>
        <nav>
          {icons.map((Icon, i) => (
            <button
              key={i}
              className={page === i ? "active" : ""}
              onClick={() => go(i)}
            >
              <Icon size={18} />
              {names[i]}
            </button>
          ))}
        </nav>
        <footer>
          <em>АБ</em>
          <div>
            Организатор<small>Команда МФТИ</small>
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
          <span>Офис студенческого предпринимательства</span>
          <div className='row'><em>{sessionMode==='demo'?'Демо · тестовые данные':'Закрытый кабинет'}</em>{sessionMode==='demo'&&<button onClick={()=>{if(window.confirm('Сбросить только ваше демо?'))run(async()=>{await api('reset',{});setList([]);form(blank);setSlots([]);set(0)})}}>Сбросить демо</button>}{realCabinet&&sessionMode==='demo'&&<button onClick={()=>{const password=window.prompt('Пароль кабинета');if(password)run(async()=>{await api('login',{password});location.reload()})}}>Войти</button>}</div>
        </header>
        <div className="row title">
          <h1>
            {page === 0
              ? "Рабочее пространство"
              : page === 2
                ? "Когда лучше провести мероприятие?"
                : page === 3
                  ? "Где найти вашу аудиторию?"
                  : page === 4
                    ? "Результаты кампании"
                    : names[page]}
          </h1>
          {page < 2 && (
            <button className="primary" onClick={() => go(5)}>
              <Plus size={18} />
              Создать мероприятие
            </button>
          )}
        </div>
        {page !== 5 && alert}
        {(page>=2&&page<=3||page>=5||page===4)&&c&&<div className='steps' aria-label='Этап кампании'>{['Событие','Дата','Каналы','План','Материалы','Результаты'].map((name,i)=><span key={name} className={([5,2,3,6,7,4][i]===page?'current':'')}>{i+1}. {name}</span>)}</div>}
        {c && page > 1 && page !== 5 && (
          <div className="row info">
            <b>
              {c.params.title || c.params.eventType} · {fmt(c.selectedDate)}
            </b>
            <em>
              {c.recommendations.mode === "rules"
                ? "Режим правил · без ИИ"
                : c.recommendations.mode === "ai"
                  ? "ИИ · ранжирование каналов"
                  : "Режим неизвестен"}
            </em>
            {btn(1, "Сменить мероприятие")}
          </div>
        )}
        {page === 0 ? (
          <>
            <div className="grid">
              {events}
              <Calendar
                date={c?.selectedDate || "2027-01-01"}
                marks={list.map((x) => x.selectedDate)}
                select={(s) =>
                  go(
                    2,
                    list.findIndex((x) => x.selectedDate === s),
                  )
                }
              />
            </div>
            <section>
              <h2>Ближайшие действия</h2>
              {c?.actions.length ? (
                c.actions.map((a, i) => (
                  <div className="line" key={i}>
                    <strong>{fmt(a.date)}</strong>
                    <div>
                      {a.title}
                      <small>{c.params.title || c.params.eventType}</small>
                    </div>
                    {btn(6, "Открыть план")}
                  </div>
                ))
              ) : (
                <p>Пока нет запланированных действий.</p>
              )}
            </section>
          </>
        ) : page === 1 ? (
          events
        ) : page === 5 ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(create);
            }}
          >
            <section><div className='row'><button type='button' className={!f.fixedDate?'primary':''} onClick={()=>form({...f,fixedDate:false})}>Подобрать дату</button><button type='button' className={f.fixedDate?'primary':''} onClick={()=>form({...f,fixedDate:true})}>Дата известна</button><button type='button' onClick={()=>{form(initial);setSlots([])}}>Заполнить пример</button><small>{draftStatus}</small></div></section>
            <section className="fields">
              {(
                Object.entries({
                  title: "Название",
                  topic: "Тематика",
                  city: "Город",
                  eventType: "Тип мероприятия",
                  audience: "Аудитория",
                  format: "Формат",
                  venue: "Место проведения",
                  start: f.fixedDate?'Дата мероприятия':'Начало периода',
                  ...(f.fixedDate?{}:{end:'Конец периода'}),
                  budget: "Бюджет, ₽",
                  cost: "Стоимость площадки, ₽",
                  registrationUrl:'Ссылка регистрации (необязательно)',
                  own: "Собственные каналы через запятую",
                  goal: "Цель, участников",
                }) as [keyof Fields, string][]
              ).map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    required={
                      ![
                        "excluded",
                        "own",
                        "city",
                        "title",
                        "topic",
                        "format",
                        "registrationUrl",
                      ].includes(k)
                    }
                    type={
                      k==='goal'?'number':k==='registrationUrl'?'url':typeof f[k] === "number"
                        ? "number"
                        : ["start", "end"].includes(k)
                          ? "date"
                          : "text"
                    }
                    min={k==='goal'?1:typeof f[k] === 'number'?0:undefined}
                    value={String(f[k])}
                    onChange={(e) =>
                      form({
                        ...f,
                        [k]:
                          typeof f[k] === "number"
                            ? Number(e.target.value)
                            : e.target.value,
                      })
                    }
                  />
                </label>
              ))}
            </section>
            {!f.fixedDate&&<section><h2>Доступные дни</h2><p>Добавьте свободные даты площадки. Выберите недоступные дни отдельно.</p><div className='row'><input aria-label='Свободный день' type='date' min={f.start} max={f.end} value={newDay} onChange={e=>setNewDay(e.target.value)}/><button type='button' disabled={!newDay||newDay<f.start||newDay>f.end} onClick={()=>{form({...f,available:[...new Set([...f.available.split(',').map(x=>x.trim()).filter(Boolean),newDay])].sort().join(', ')});setNewDay('')}}>Добавить день</button></div><div className='chips'>{f.available.split(',').map(x=>x.trim()).filter(Boolean).map(d=><button type='button' key={d} onClick={()=>form({...f,available:f.available.split(',').map(x=>x.trim()).filter(x=>x!==d).join(', ')})}>{fmt(d)} ×</button>)}</div><div className='row'><input aria-label='Недоступный день' type='date' value={newExcluded} onChange={e=>setNewExcluded(e.target.value)}/><button type='button' disabled={!newExcluded} onClick={()=>{form({...f,excluded:[...new Set([...f.excluded.split(',').map(x=>x.trim()).filter(Boolean),newExcluded])].sort().join(', ')});setNewExcluded('')}}>Исключить день</button></div><div className='chips'>{f.excluded.split(',').map(x=>x.trim()).filter(Boolean).map(d=><button type='button' key={d} onClick={()=>form({...f,excluded:f.excluded.split(',').map(x=>x.trim()).filter(x=>x!==d).join(', ')})}>{fmt(d)} ×</button>)}</div></section>}
            <section>
              <h2>Время доступности площадки</h2>
              <p>
                Местное время. Если часы неизвестны, оставьте список пустым.
              </p>
              {slots.map((slot, i) => (
                <div className="line slots" key={i}>
                  {(["date", "start", "end"] as const).map((k) => (
                    <label key={k}>
                      {k === "date"
                        ? "Свободная дата"
                        : k === "start"
                          ? "С"
                          : "До"}
                      <input
                        type={k === "date" ? "date" : "time"}
                        required
                        value={slot[k]}
                        onChange={(e) =>
                          setSlots(
                            slots.map((v, j) =>
                              j === i ? { ...v, [k]: e.target.value } : v,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSlots(slots.filter((_, j) => j !== i))}
                  >
                    Убрать интервал
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setSlots([
                    ...slots,
                    {
                      date: f.fixedDate?f.start:(f.available.split(',')[0].trim()||f.start),
                      start: "",
                      end: "",
                    },
                  ])
                }
              >
                Добавить интервал
              </button>
            </section>
            <p>Собственные каналы необязательны. Укажите только доступные вам каналы.</p>
            <p>Регистрация тестовая. Кампания сохранится на сервере.</p>
            <div>{alert}</div>
            <button disabled={busy} className="primary">
              {f.fixedDate?'Проверить дату и подобрать каналы':'Подобрать даты'}
            </button>
          </form>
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
            {c.recommendations.warnings.map((x) => (
              <p key={x}>{x}</p>
            ))}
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
                    {/^https?:\/\//.test(ref.source) && <a href={ref.source} target="_blank" rel="noreferrer">Источник события ↗</a>}
                  </details>
                ))}
              </section>
            )}
            {!!c.recommendations.sources?.length && (
              <section>
                <h2>Источники событий</h2><small>В демо ссылки иллюстративные, не подтверждают внешнее мероприятие.</small>
                {c.recommendations.sources.filter(url => /^https?:\/\//.test(url)).map(url => (
                  <div className="line" key={url}>
                    <a href={url} target="_blank" rel="noreferrer">{url}</a>
                  </div>
                ))}
              </section>
            )}
            <button className='primary' onClick={()=>run(async()=>{await persist({...c,stage:3});go(3)})}>Утвердить дату</button>
          </>
        ) : page === 3 ? (
          <>
            <div className='channels-layout'><ChannelMap channels={c.recommendations.channels} selected={selectedMap} onSelect={id=>{setSelectedMap(id);document.getElementById('channel-'+id)?.scrollIntoView({block:'center',behavior:'smooth'})}}/>
            <section>
              <h2>Каналы продвижения · {c.selectedChannelIds.length} из 2</h2>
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
                    disabled={!c.selectedChannelIds.includes(x.id)&&c.selectedChannelIds.length>=2}
                    onChange={(e) =>
                      update({
                        selectedChannelIds: e.target.checked
                          ? [...c.selectedChannelIds, x.id]
                          : c.selectedChannelIds.filter((id) => id !== x.id),
                      })
                    }
                  />
                  <div>
                    <b>{x.name}</b>
                    <small>
                      {x.reason} ·{" "}
                      {x.date ? fmt(x.date) : "Дата размещения не задана"}
                    </small>
                  </div>
                  <small>{x.city||'Город не указан'} · {x.type||'Тип не указан'} · {x.cost===undefined?'Стоимость неизвестна':x.cost+' ₽'}</small>{x.audience&&<small>Аудитория: {x.audience}</small>}{x.contact&&<small>Контакт: {x.contact}</small>}{x.risk&&<small>{x.risk}</small>}{x.verifiedAt&&<small>Проверено: {x.verifiedAt}</small>}
                  {x.evidence && <small>{x.evidence}</small>}
                  {x.url && /^https?:\/\//.test(x.url) && (
                    <a href={x.url} target="_blank" rel="noreferrer">
                      Источник ↗
                    </a>
                  )}
                </div>
              ))}
            </section>
            </div><section><h2>Добавить свой канал</h2><div className='row'><input placeholder='Название канала' value={ownName} onChange={e=>setOwnName(e.target.value)}/><button disabled={!ownName.trim()} onClick={()=>{const x={id:crypto.randomUUID(),name:ownName.trim(),reason:'Свой канал организатора',date:null,url:null};update({recommendations:{...c.recommendations,channels:[...c.recommendations.channels,x]}});setOwnName('')}}>Добавить</button></div></section>
            <button className='primary' disabled={!channels.length} onClick={()=>run(async()=>{const actions=buildActions(c,channels);await persist({...c,actions,stage:6});edit(actions);set(6)})}>Сформировать план</button>
          </>
        ) : page === 6 ? (
          <>
            <section>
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
            <div className="row">
              <button
                className="primary"
                disabled={draft.some((a) => !a.date || !a.title.trim())}
                onClick={() => {update({actions:draft,stage:6});}}
              >
                Сохранить план
              </button>
              {btn(3, "Сменить каналы")}
              <button className='primary' disabled={!channels.length||draft.some(a=>!a.title.trim()||!a.date)} onClick={()=>run(async()=>{if(draft.some(a=>c.recommendations.promotionStart&&a.date<c.recommendations.promotionStart))throw Error('Проверьте сроки задач');await persist({...c,actions:draft,stage:7});set(7)})}>Подготовить материалы</button>
            </div>
          </>
        ) : page === 7 ? (
          <>
            {!channels.length ? <section><p>Выберите канал перед подготовкой материалов.</p>{btn(3,'К каналам',true)}</section>:<div className='materials-layout'><section><h2>Выбранные каналы</h2>{channels.map(x=><button className={materialChannel?.id===x.id?'primary':''} key={x.id} onClick={()=>chooseChannel(x.id)}>{x.name}</button>)}</section><section><h2>Письмо и публикация</h2>{materialChannel&&<><label>Тон<select value={material?.tone||'neutral'} onChange={e=>saveMaterial({tone:e.target.value})}><option value='neutral'>Нейтральный</option><option value='friendly'>Дружелюбный</option><option value='formal'>Деловой</option></select></label><button className='primary' onClick={()=>run(async()=>{let next=c;if(!safeLink(materialChannel.id)){const out=await api('links',{campaignId:c.campaignId,positionId:materialChannel.id,registrationUrl:sessionMode==='demo'?'demo':c.params.registrationUrl||'demo'});next=await persist({...c,links:{...c.links,[materialChannel.id]:out.url}})}const out=await api('materials',{campaignId:c.campaignId,channelId:materialChannel.id,tone:material?.tone||'neutral'});const old=material||{letter:'',post:'',sent:false,tone:'neutral'};await persist({...next,materials:{...next.materials,[materialChannel.id]:{...old,letter:out.letter,post:out.post,versions:[...(old.versions||[]),...(old.letter||old.post?[{letter:old.letter,post:old.post}]:[])]}}});msg(out.reason)})}>{material?.letter?'Новая версия':'Подготовить черновики'}</button><label>Письмо<textarea rows={8} key={materialChannel.id+'letter'+(material?.letter||'')} defaultValue={material?.letter||''} onBlur={e=>saveMaterial({letter:e.target.value})}/></label><button disabled={!material?.letter} onClick={()=>copyText(material?.letter||'')}>Копировать письмо</button><label>Пост<textarea rows={8} key={materialChannel.id+'post'+(material?.post||'')} defaultValue={material?.post||''} onBlur={e=>saveMaterial({post:e.target.value})}/></label><button disabled={!material?.post} onClick={()=>copyText(material?.post||'')}>Копировать пост</button>{!!material?.versions?.length&&<details><summary>Предыдущие версии</summary>{material.versions.map((v,i)=><div key={i}><p>{v.letter}</p><p>{v.post}</p></div>)}</details>}</>}</section><section><h2>Следующее действие</h2><p>{materialChannel?.contact||'Контакт не подтверждён'}</p><p>Обращение: {c.actions.find(a=>a.channelId===materialChannel?.id)?.date||'нет даты'}</p>{materialChannel&&safeLink(materialChannel.id)&&<><a href={safeLink(materialChannel.id)} target='_blank' rel='noreferrer'>{safeLink(materialChannel.id)}</a><button onClick={()=>copyText(safeLink(materialChannel.id))}>Копировать ссылку</button></>}<p>Отправка выполняется только вами вручную.</p><button disabled={!material?.letter} onClick={()=>saveMaterial({sent:!material?.sent})}>{material?.sent?'Отменить отметку':'Отметить отправленным'}</button>{material?.sent&&<em>Отправлено вручную</em>}</section></div>}
            {btn(4,'К результатам',true)}
          </>
        ) : (
          <>
            <section>
              <h2>Результаты кампании</h2><div className='metrics'><div><small>Каналы</small><strong>{channels.length}</strong></div><div><small>Переходы</small><strong>{stats.length?stats.reduce((n,x)=>n+x.clicks,0):'—'}</strong></div><div><small>Регистрации</small><strong>{stats.length&&stats.every(x=>x.signups!==null)?stats.reduce((n,x)=>n+(x.signups||0),0):'—'}</strong></div><div><small>Факт расходов, ₽</small><strong>{c.expenses??'—'}</strong></div></div><label>Фактические расходы (не бюджет)<input key={c.expenses} type='number' min='0' defaultValue={c.expenses??''} onBlur={e=>{if(e.target.value!==''&&Number(e.target.value)>=0)update({expenses:Number(e.target.value)})}}/></label><small>Подтверждённые регистрации доступны только по тестовой ссылке. Внешняя интеграция не подключена.</small>
              {!stats.length && <p>Статистики пока нет.</p>}
              {stats.map((x) => (
                <div className="line" key={x.positionId}>
                  <div>
                    {c.recommendations.channels.find(
                      (y) => y.id === x.positionId,
                    )?.name || x.positionId}
                  </div>
                  <b>Переходы — {x.clicks}</b>
                  <b>Регистрации — {x.signups ?? '—'}</b><small>{x.days?.map(d=>fmt(d.date)+': '+d.clicks).join(' · ')||'Нет переходов по дням'}</small>
                </div>
              ))}
            </section>
            <div className="row">
              <button onClick={refresh}>Обновить</button>
              {btn(7, "К материалам")}
            </div>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
