import "./desk.css";
import Trend from "./Trend";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Plus,
  RefreshCw,
  Download,
  Link2,
  Mail,
  Users,
  Copy,
  CalendarDays,
  ArrowRight,
  Sparkles,
  BarChart3,
  CheckCircle2,
  Send,
  ChevronLeft,
  ExternalLink,
  X, ArrowUp, LayoutDashboard, Settings, ListChecks, Megaphone, ChevronDown, MessageCircle, PanelRightClose,
} from "lucide-react";
const kinds = {
  telegram: "Telegram",
  email: "Письмо вузу",
  vk: "VK",
  site: "Сайт",
  other: "Другое",
};
type Kind = keyof typeof kinds;
const states = {
  draft: "Черновик",
  ready: "Готово",
  sent: "Отправлено",
  published: "Опубликовано",
};
type Status = keyof typeof states;
type Ch = {
  id: string;
  type: Kind;
  name: string;
  contact: string;
  evidence: string;
};
type Placement = {
  id: string;
  channelId: string;
  date: string;
  text: string;
  status: Status;
  proof: string;
  reason: string;
  link?: string;
  target?: string;
  illustrativeTarget?: string;
  revision?: number;
  history?: Array<{
    text: string;
    date: string;
    status: Status;
    proof: string;
    link?: string;
    target?: string;
    revision?: number;
  }>;
};
type Row = {
  placementId: string;
  channelId: string;
  channel: string;
  type: Kind;
  date: string;
  status: Status;
  confirmed: boolean;
  clicks: number;
  share: number | null;
  signups: number | null;
  conversion: number | null;
  registrationSource: string;
  days: { date: string; clicks: number }[];
  linkVersions: number;
};
type Results = {
  signupDays?: { date: string; clicks: number }[] | null;
  rows: Row[];
  clicks: number;
  signups: number | null;
  knownPlacements: number;
  placements: number;
  confirmed: number;
  days: { date: string; clicks: number }[];
  timezone: string;
};
type Campaign = {
  eventDate?: string;
  venue?: string;
  tasks?: { title: string; due: string; done: boolean }[];
  campaignId: string;
  goal?: number | null;
  title: string;
  description: string;
  audience: string;
  start: string;
  end: string;
  budget: number | null;
  registrationUrl: string;
  demoPreviewUrl?: string;
  channels: Ch[];
  placements: Placement[];
  version?: number;
  demo?: boolean;
  demoBaseline?: Record<string, [string,number,number][]>;
  summary?: Results;
  warnings?: string[];
};
type Review = {
  mode: string;
  message: string;
  suggestion: string;
  suggestionMode: string;
  fit: string;
  link: string;
};
type Archive = {
  campaignId: string;
  title: string;
  kind: "event" | "campaign";
  archivedAt: string;
};
type Preview = {
  warnings: string[];
  targets: { id: string; target: string; utm: Record<string, string> }[];
};
type Directory = {
  start?: string;
  deadline?: string | null;
  id: string;
  title: string;
  review?: string;
  channels?: { name: string; url?: string; type?: string; evidence?: string }[];
};
const req = async (path: string, data?: unknown) => {
  const r = await fetch("/api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(60000),
  });
  if (r.status === 429)
    throw Error("Слишком много запросов. Повторите через минуту.");
  const out = await r.json();
  if (!r.ok || out?.ok === false) throw Error(out?.error || "Ошибка сервера");
  return out;
};
const msk = () =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Europe/Moscow",
  }).format(new Date());
const plus = (date: string, days: number) =>
  new Date(Date.parse(date + "T12:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
const id = () => crypto.randomUUID();
const field = (p: Campaign): Campaign => ({ ...p, summary: undefined });
const create = (example = false, real = false): Campaign => {
  const p: Campaign = {
    campaignId: id(),
    title: example
      ? real
        ? "Тест внешней формы · семинар"
        : "ИИ-интенсив для студентов"
      : "",
    audience: example ? "Студенты и начинающие предприниматели" : "",
    description: example
      ? "Попробуем инструменты ИИ на практических задачах."
      : "",
    start: msk(),
    end: plus(msk(), 7),
    goal: example && !real ? 100 : null,
    budget: null,
    registrationUrl: example && real ? "https://example.org/" : "",
    demoPreviewUrl: "https://example.org/reg",
    channels: example
      ? [
          {
            id: id(),
            type: "telegram",
            name: "Telegram студенческого клуба",
            contact: "",
            evidence: "",
          },
          {
            id: id(),
            type: "telegram",
            name: "Telegram партнёра",
            contact: "",
            evidence: "",
          },
          {
            id: id(),
            type: "email",
            name: "Рассылка вуза",
            contact: "",
            evidence: "",
          },
        ]
      : [],
    placements: [],
  };
  if (example)
    p.placements = p.channels.map((ch) => ({
      id: id(),
      channelId: ch.id,
      date: p.start,
      text: "",
      status: "draft",
      proof: "",
      reason: "Первое объявление · тестовый сценарий",
    }));
  return p;
};
function copyText(p: Placement) {
  const link = p.link || "";
  return (
    p.text
      .split(link || "\u0000")
      .join("")
      .trim() +
    "\n\n" +
    link
  );
}
const pct = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("ru-RU") + "%";
const nextAction = (p: Campaign) =>
  p.summary?.clicks
    ? "Сравнить каналы"
    : !p.placements.length
      ? "Подготовить размещения"
      : p.placements.some((x) => x.status === "draft")
        ? "Скопировать ссылки для публикации"
        : p.placements.some((x) => x.status === "ready")
          ? "Отправить готовые материалы"
          : p.placements.some((x) => x.status === "sent")
            ? "Проверить публикации"
            : "Посмотреть результаты";
const freshPlacement = (
  channelId: string,
  date: string,
  reason: string,
): Placement => ({
  id: id(),
  channelId,
  date,
  text: "",
  status: "draft",
  proof: "",
  reason,
});
export default function CampaignWorkspace({
  legacy,
  screen,
  demo,
  directory,
  seed,
  onCalendar,
  onScreen,
  onList,
  onArchiveChange,
}: {
  legacy: {
    id: string;
    title: string;
    date?: string;
    open: () => void;
    archive: () => void;
  }[];
  screen: number;
  demo: boolean;
  directory: Directory[];
  seed?: { name: string; url?: string; type?: string };
  onCalendar: () => void;
  onScreen: (screen: number) => void;
  onList: () => void;
  onArchiveChange: () => void;
}) {
  const today = msk();
  const [retryDraft, setRetryDraft] = useState(0);
  const [links, setLinks] = useState(false);

  const [archives, setArchives] = useState<Archive[]>([]);
  const [list, setList] = useState<Campaign[]>([]),
    [drafts,setDrafts]=useState<Campaign[]>([]),
    [item, setItem] = useState<Campaign | null>(null);
  const [view, setView] = useState<"list" | "edit" | "results">("list"),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [note, setNote] = useState(""),
    [error, setError] = useState("");
  useEffect(
    () => onScreen(view === "list" ? screen : view === "edit" ? 11 : 12),
    [view, screen, onScreen],
  );
  const [kind, setKind] = useState<Kind>("telegram"),
    [name, setName] = useState(""),
    [contact, setContact] = useState(""),
    [evidence, setEvidence] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null),
    [reviews, setReviews] = useState<Record<string, Review>>({}),
    [publicAI, setPublicAI] = useState(false);
  const [result, setResult] = useState<Results | null>(null),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [appliedFrom, setAppliedFrom] = useState(""),
    [appliedTo, setAppliedTo] = useState(""),
    [sort, setSort] = useState("clicks"),
    [advice, setAdvice] = useState<{ mode: string; message: string } | null>(
      null,
    );
  const [metric, setMetric] = useState<"clicks" | "signups">("clicks");
  const [past, setPast] = useState<{
    stats: Results;
    from: string;
    to: string;
  } | null>(null);
  const [overviewTip, setOverviewTip] = useState<{
    id: string;
    mode: string;
    message: string;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    queue = useRef<Promise<unknown>>(Promise.resolve()),
    locked = useRef(false);
  const run = async (fn: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      window.scrollTo(0, 0);
      setError(
        e instanceof Error ? e.message : "Не удалось выполнить действие",
      );
    } finally {
      setBusy(false);
      locked.current = false;
    }
  };
  const reload = () =>
    run(async () => {
      const [l, d, a] = await Promise.all([
        req("campaigns"),
        req("campaigns/drafts"),
        req("archives"),
      ]);
      setList(l);
      setDrafts(d);
      if (demo && new URLSearchParams(location.search).get("demo")==="ready") {
        const p:Campaign=await req("demo/ready",{});
        setList([p,...l.filter((x:Campaign)=>x.campaignId!==p.campaignId)]);
        await fetchResults(p,"","","");
        setItem(field(p));setView("results");setPane("Обзор");sessionStorage.setItem("desk",p.campaignId);
        setArchives(a);
        const url=new URL(location.href);url.searchParams.delete("demo");window.history.replaceState(null,"",url);
        return;
      }
      if (seed && screen === 11) {
        const p = create(),
          channelId = id();
        const type =
          seed.type === "telegram" || seed.url?.includes("t.me/")
            ? "telegram"
            : seed.url?.includes("vk.com/")
              ? "vk"
              : "site";
        p.channels = [
          {
            id: channelId,
            name: seed.name,
            type,
            contact: seed.url || "",
            evidence: "Из справочника",
          },
        ];
        p.placements = [
          freshPlacement(channelId, p.start, "Первое размещение"),
        ];
        begin(p,true);
      }
      setArchives(a);
      const saved = l.find(
        (x: Campaign) => x.campaignId === sessionStorage.getItem("desk"),
      );
      if (saved && !seed) {
        await fetchResults(saved, "", "");
        setItem(saved);
        setView("results");
        setPane("Обзор");
      }
    });
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    if (!item || !dirty || view !== "edit") return;
    let active = true;
    setNote("Сохраняем черновик…");
    timer.current = setTimeout(() => {
      const snapshot = field(item);
      queue.current = queue.current
        .catch(() => {})
        .then(() => req("campaigns/draft", snapshot))
        .then(() => {
          if (!active) return;

          setNote("Черновик сохранён");
        })
        .catch((e) => {
          if (active)
            setNote(
              "Черновик не сохранился. " +
                (e instanceof Error && e.message.startsWith("Слишком много")
                  ? e.message
                  : "Проверьте соединение."),
            );
        });
    }, 500);
    return () => {
      active = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [item, dirty, view, retryDraft]);
  useEffect(() => {
    if (
      note &&
      !note.includes("не сохранился") &&
      !note.startsWith("Проверьте конфликт")
    ) {
      const t = setTimeout(() => setNote(""), 2800);
      return () => clearTimeout(t);
    }
  }, [note]);
  const edit = (changes: Partial<Campaign>) => {
    setError("");
    setItem((old) => (old ? { ...old, ...changes } : old));
    setDirty(true);
    setPreview(null);
    setAdvice(null);
  };
  const updatePlacement = (pid: string, changes: Partial<Placement>) => {
    if (item)
      edit({
        placements: item.placements.map((x) =>
          x.id === pid ? { ...x, ...changes } : x,
        ),
      });
  };
  const begin = (p: Campaign, resumed = false) => {
    setName("");
    setEvidence("");
    setContact("");
    setLinks(!!p.version);
    setPane(p.version ? "Продвижение" : "Настройки");
    setItem(field(p));
    setView("edit");
    setDirty(resumed || (!p.version && !!p.title));
    setPreview(null);
    setReviews({});
    setPublicAI(false);
    setNote(resumed ? "Черновик восстановлен" : "");
    setError("");
    window.scrollTo(0, 0);
  };
  const save = async (confirmed = false) => {
    if (!item) return;
    if (name.trim()) {
      setError("Нажмите «Добавить канал» или очистите его название.");
      window.scrollTo(0, 0);
      return;
    }
    if (!item.title.trim() || !item.audience.trim()) {
      setError("Укажите название и аудиторию.");
      window.scrollTo(0, 0);
      return;
    }
    await run(async () => {
      if (timer.current) clearTimeout(timer.current);
      await queue.current;
      if (!confirmed && !demo) {
        const out: Preview = await req("campaigns/preview", field(item));
        setPreview(out);
        if (out.warnings.length) {
          setNote("Проверьте конфликт UTM и подтвердите итоговые адреса.");
          requestAnimationFrame(() =>
            document
              .querySelector(".long-url")
              ?.scrollIntoView({ block: "center" }),
          );
          return;
        }
      }
      const out: Campaign = await req("campaigns", {
        ...field(item),
        confirmUtm: confirmed,
      });
      setItem(field(out));
      const nextPane=item.version ? pane : out.placements.length ? "Продвижение" : "Обзор";
      setLinks(nextPane === "Продвижение");
      setPane(nextPane);
      setView(nextPane === "Обзор" ? "results" : "edit");
      setChannel("");
      setFrom("");
      setTo("");
      setAppliedFrom("");
      setAppliedTo("");
      setPast(null);
      setResult(out.summary!);
      sessionStorage.setItem("desk", out.campaignId);
      window.scrollTo(0, 0);
      setDrafts(old=>old.filter(x=>x.campaignId!==out.campaignId));
      setDirty(false);
      setPreview(null);
      setList((old) => [
        out,
        ...old.filter((x) => x.campaignId !== out.campaignId),
      ]);
      setNote(
        !out.placements.length
          ? "Мероприятие сохранено"
          : "План сохранён. У каждого размещения своя ссылка.",
      );
    });
  };
  const goList = async () => {
    if (timer.current) clearTimeout(timer.current);
    if (item && dirty) {
      await queue.current.catch(() => {});
      try {
        const d = field(item);
        await req("campaigns/draft", d);

      } catch {
        setError("Черновик не сохранился. Останьтесь на странице.");
        return;
      }
    }
    sessionStorage.removeItem("desk");
    onList();
  };
  const fetchResults = async (p: Campaign, a = from, b = to, key = channel) => {
    const res: Results = await req(
      "campaigns/" +
        p.campaignId +
        "/results?" +
        new URLSearchParams({ start: a, end: b, channel: key }),
    );
    const total=!a&&!b&&!key?res:await req("campaigns/"+p.campaignId+"/results");
    setList(old=>old.map(x=>x.campaignId===p.campaignId?{...x,summary:total}:x))
    setFrom(a);
    setTo(b);
    setResult(res);
    setPast(null);
    if (res.signups === null) {
      setMetric("clicks");
      if (sort === "signups") setSort("clicks");
    }
    setAppliedFrom(a);
    setAppliedTo(b);
    setAdvice(null);
  };
  const openResults = (p: Campaign, target = "Аналитика") =>
    run(async () => {
      if (dirty && view === "edit") {
        setNote("Сначала сохраните изменения.");
        return;
      }
      setNote("");
      if (p.campaignId !== item?.campaignId) {
        await fetchResults(p,"","","");
        setChannel("");setPost("");setTask("");setDue(today);typeQuestion("");setChatError("");setPendingQuestion("");setShowPrompts(false);setMetric("clicks");setSort("clicks");setContact("");setEvidence("");setKind("telegram");
      } else await fetchResults(p, appliedFrom, appliedTo);
      setName("");
      setReviews({});
      setPreview(null);
      setPublicAI(false);
      setDirectoryQuery("");setDirectoryType("all");
      setPane(target);
      sessionStorage.setItem("desk", p.campaignId);
      setItem(field(p));
      setView("results");
      window.scrollTo(0, 0);
    });
  const repeat = (x: Placement) => {
    if (!item) return;
    const date = plus(x.date > msk() ? x.date : msk(), 1);
    edit({
      placements: [
        ...item.placements,
        {
          ...freshPlacement(x.channelId, date, "Повторное размещение"),
          text: x.text,
        },
      ],
    });
    requestAnimationFrame(() =>
      document
        .querySelector(".placement-card:last-of-type")
        ?.scrollIntoView({ block: "center" }),
    );
  };
  const addChannel = (candidate?: Ch) => {
    if (!item) return;
    if (!candidate && !name.trim()) {
      setError("Введите название канала.");
      return;
    }
    const ch = candidate || {
      id: id(),
      type: kind,
      name: name.trim(),
      contact,
      evidence,
    };
    edit({
      channels: [...item.channels, ch],
      placements: [
        ...item.placements,
        freshPlacement(
          ch.id,
          item.start < msk() ? msk() : item.start,
          "Первое размещение",
        ),
      ],
    });
    if (!candidate) {
      setName("");
      setContact("");
      setEvidence("");
    }
    setError("");
  };
  const schedule = () =>
    run(async () => {
      if (!item) return;
      const out = await req("campaigns/schedule", {
        start: item.start,
        end: item.end,
      });
      if (!out.dates.length) {
        setError("Период набора закончился.");
        return;
      }
      const additions = item.channels.flatMap((ch) =>
        out.dates
          .filter(
            (d: { date: string }) =>
              !item.placements.some(
                (x) => x.channelId === ch.id && x.date === d.date,
              ),
          )
          .map((d: { date: string; reason: string }) =>
            freshPlacement(ch.id, d.date, d.reason),
          ),
      );
      edit({ placements: [...item.placements, ...additions] });
      setNote(
        "Расписание по правилам: начало набора и напоминание перед закрытием. Можно изменить даты.",
      );
    });
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNote("Скопировано. Статус размещения не изменён.");
    } catch {
      setNote("Выделите текст и скопируйте вручную.");
    }
  };
  const archiveCampaign = (id: string) => {
    if (locked.current) return;
    if (
      !window.confirm(
        "Убрать мероприятие в архив? Ссылки и статистика сохранятся.",
      )
    )
      return;
    run(async () => {
      await req("archive", { campaignId: id, archived: true });
      setList(await req("campaigns"));
      setArchives(await req("archives"));setDrafts(await req("campaigns/drafts"));
      setNote("Мероприятие в архиве. Можно восстановить.");
    });
  };
  const restoreCampaign = (a: Archive) =>
    run(async () => {
      await req("archive", { campaignId: a.campaignId, archived: false });
      setList(await req("campaigns"));
      setArchives(await req("archives"));setDrafts(await req("campaigns/drafts"));
      setNote("Восстановлено.");
      if (a.kind === "event") onArchiveChange();
    });
  const resultQuery = () =>
    new URLSearchParams({
      start: appliedFrom,
      end: appliedTo,
      channel,
      sort,
    }).toString();
  const totals = new Map<string, number>();
  for (const row of result?.rows || [])
    totals.set(
      row.channelId,
      (totals.get(row.channelId) || 0) +
        (sort === "signups" ? row.signups || 0 : row.clicks),
    );
  const totalFor = (key: string) => totals.get(key) || 0;
  const pendingPeriod = from !== appliedFrom || to !== appliedTo;
  function range(n: number) {
    const a = n ? plus(msk(), 1 - n) : "",
      b = n ? msk() : "";
    setFrom(a);
    setTo(b);
    if (item) void run(() => fetchResults(item, a, b));
  }
  const current =
    list.find((c) => c.start <= today && c.end >= today) || list[0];
  const firstDay =
    appliedFrom ||
    [item?.start, result?.days[0]?.date, result?.signupDays?.[0]?.date]
      .filter((v): v is string => !!v)
      .sort()[0] ||
    today;
  const lastDay = appliedTo || today;
  const span =
    Math.round((Date.parse(lastDay) - Date.parse(firstDay)) / 86400000) + 1;
  const comparingRegistrations =
    metric === "signups" && result?.signups != null;
  const shownDays = comparingRegistrations
    ? result?.signupDays || []
    : result?.days || [];
  const shownCount = comparingRegistrations
    ? result?.signups || 0
    : result?.clicks || 0;
  const baseline = comparingRegistrations
    ? past?.stats.signups
    : past?.stats.clicks;
  const compare = () =>
    run(async () => {
      if (!item || span < 1) return;
      setAdvice(null);
      if (past) {
        setPast(null);
        return;
      }
      const start = plus(firstDay, -span),
        end = plus(firstDay, -1);
      const stats = await req(
        "campaigns/" +
          item.campaignId +
          "/results?" +
          new URLSearchParams({ start, end, channel }),
      );
      setPast({ stats, from: start, to: end });
    });
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("Все статусы"),
    [channel, setChannel] = useState(""),
    [pane, setPane] = useState("Обзор"),
    [drawer, toggle] = useState(false),
    [question, typeQuestion] = useState(""),
    [task, setTask] = useState(""),
    [due, setDue] = useState(today),
    [post, setPost] = useState("");
  const [pendingQuestion,setPendingQuestion]=useState("");
  const [chatError,setChatError]=useState("");
  const [showPrompts,setShowPrompts]=useState(false);
  const [directoryQuery,setDirectoryQuery]=useState("");
  const [directoryType,setDirectoryType]=useState("all");
  const [expanded,setExpanded]=useState(false);
  const chatInput=useRef<HTMLTextAreaElement>(null);
  const navSlot=document.getElementById("desk-nav-slot"), eventSlot=document.getElementById("desk-event-slot"), assistantSlot=document.getElementById("desk-assistant-slot");
  useEffect(()=>{if(!drawer)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape"){toggle(false);setExpanded(false)}};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[drawer]);
  const records = [
    ...list.map((p) => ({
      id: p.campaignId,
      title: p.demoBaseline && !p.title.includes("учебный пример") ? p.title+" · учебный пример" : p.title,
      date: p.eventDate,
      status:
        p.end < today ? "Завершено" : p.start > today ? "Скоро" : "Идёт набор",
      stats: p.summary,
      open: () => openResults(p, "Обзор"),
      archive: () => archiveCampaign(p.campaignId),
    })),
    ...legacy.filter(x=>!list.some(p=>p.campaignId===x.id)).map((x) => ({ ...x, status: "План", stats: undefined, open:()=>{
      if(!window.confirm("Перенести сохранённый план в новый кабинет? Дата, задачи, существующие ссылки и статистика сохранятся. Исходная запись останется в резервной копии."))return;
      run(async()=>{try{const p:Campaign=await req("campaigns/"+x.id+"/convert",{confirmed:true});setList(old=>[p,...old.filter(a=>a.campaignId!==p.campaignId)]);setItem(field(p));await fetchResults(p,"","","");setPane("Обзор");setView("results");setDirty(false);sessionStorage.setItem("desk",p.campaignId);setNote("План перенесён. Существующие ссылки сохранены.");}catch(e){setError((e instanceof Error?e.message:"Не удалось перенести")+". Исходный план сохранён.");}})
    }, legacyOpen:x.open })),
  ].filter(
    (x) =>
      (filter === "Все статусы" || filter === x.status) &&
      x.title.toLowerCase().includes(query.toLowerCase()),
  );
  const channelsForm = item && (
    <section>
      <h2>Каналы продвижения</h2>
      <p>Первое размещение добавится вместе с каналом.</p>
      <div className="row presets">
        {(
          ["Telegram клуба", "Канал партнёра", "Рассылка вуза", "VK"] as const
        ).map((label, i) => (
          <button
            key={label}
            disabled={item.channels.some((c) => c.name === label)}
            onClick={() =>
              addChannel({
                id: id(),
                type: i === 2 ? "email" : i === 3 ? "vk" : "telegram",
                name: label,
                contact: "",
                evidence: "",
              })
            }
          >
            <Plus size={14} />
            {label}
          </button>
        ))}
      </div>
      <details className="custom">
        <summary>Свой канал</summary>
        <div className="campaign-fields">
          <label>
            Тип
            <select
              aria-label="Тип"
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind)}
            >
              {Object.entries(kinds).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Название канала
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Telegram Офиса"
            />
          </label>
          <label>
            Контакт или URL (необязательно)
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
            />
          </label>
          <label>
            Основание выбора (необязательно)
            <input
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </label>
        </div>
        <button onClick={() => addChannel()}>
          <Plus size={16} />
          Добавить канал
        </button>
      </details>
      <div className="channel-chips">
        {item.channels.map((ch) => (
          <div key={ch.id}>
            <b>{ch.name}</b>
            <small>{kinds[ch.type]}</small>
            {ch.evidence && (
              <small>
                Основание: {ch.evidence}. Требуется подтверждение соответствия
                аудитории.
              </small>
            )}
            {!item.placements.some((x) => x.channelId === ch.id && x.link) && (
              <button
                onClick={() =>
                  edit({
                    channels: item.channels.filter((c) => c.id !== ch.id),
                    placements: item.placements.filter(
                      (x) => x.channelId !== ch.id,
                    ),
                  })
                }
              >
                Убрать
              </button>
            )}
          </div>
        ))}
      </div>
      <details className="desk-directory">
        <summary>Справочник каналов · добавить в «{item.title}»</summary>
        <p>Потенциальные источники, не гарантированные рекламные площадки. Уточните условия размещения.</p>
        <div className="deskbar"><input type="search" aria-label="Поиск каналов" placeholder="Поиск по названию или событию" value={directoryQuery} onChange={e=>setDirectoryQuery(e.target.value)}/><select aria-label="Тип источника" value={directoryType} onChange={e=>setDirectoryType(e.target.value)}><option value="all">Все типы</option><option value="telegram">Telegram</option><option value="vk">VK</option><option value="site">Сайты</option></select></div>
        {Array.from(new Map(directory.filter(e=>e.review==="false").flatMap(e=>(e.channels||[]).filter(ch=>!!ch.url).map(ch=>[ch.url!,{ch,event:e.title,type:ch.url!.includes("t.me/")?"telegram":ch.url!.includes("vk.com/")?"vk":"site"}] as const))).values()).filter(({ch,event,type})=>(directoryType==="all"||directoryType===type)&&(ch.name+" "+event).toLowerCase().includes(directoryQuery.toLowerCase())).map(({ch,event,type})=><div className="line directory-candidate" key={ch.url}><div><b>{ch.name}</b><small>{event} · {kinds[type as Kind]}</small><a href={ch.url} target="_blank" rel="noreferrer">Источник ↗</a></div><button disabled={item.channels.some(x=>x.contact===ch.url)} onClick={()=>addChannel({id:id(),type:type as Kind,name:ch.name,contact:ch.url||"",evidence:ch.evidence||"Из справочника; размещение не подтверждено"})}>{item.channels.some(x=>x.contact===ch.url)?"Добавлено":"Добавить как канал"}</button></div>)}
      </details>
    </section>
  );
  const tasks = item?.tasks || [],
    all =
      list.find((p) => p.campaignId === item?.campaignId)?.summary || result;
  const remain =
    item?.goal && all?.signups != null
      ? Math.max(0, item.goal - all.signups)
      : null;
  const days = item
    ? 1 + (Date.parse(item.end) - Date.parse(today)) / 86400000
    : 0;
  const pace =
    remain == null
      ? "Укажите цель и подключите форму для учёта регистраций."
      : !remain
        ? "Цель достигнута."
        : days > 0
          ? "Осталось набрать " +
            remain +
            ". Нужно в среднем " +
            Math.ceil(remain / days) +
            " в день до конца набора. Это ориентир, не прогноз."
          : "Набор завершён. До цели не хватило " + remain + ".";
  function navigate(tab: string) {
    if (!item) return;
    if (tab === "Аналитика" || tab === "Обзор") return openResults(item, tab);
    setPane(tab);
    setLinks(tab === "Продвижение");
    setView("edit");
    setError("");
    window.scrollTo(0, 0);
  }
  const planning = item && (
    <section>
      <div className="row">
        <h2>
          Подготовка · {tasks.filter((t) => t.done).length} из {tasks.length}
        </h2>
        <button
          className="primary"
          disabled={!dirty || busy}
          onClick={() => save()}
        >
          Сохранить
        </button>
      </div>
      <p>
        {item.eventDate || "Дата пока не выбрана"} ·{" "}
        {item.venue || "Площадка не указана"}
      </p>
      <form
        className="deskbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (task.trim()) {
            edit({
              tasks: [...tasks, { title: task.trim(), due, done: false }],
            });
            setTask("");
          }
        }}
      >
        <input
          required
          placeholder="Новая задача"
          value={task}
          onChange={(e) => setTask(e.target.value)}
        />
        <input
          aria-label="Срок"
          type="date"
          required
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
        <button>Добавить задачу</button>
      </form>
      {tasks.map((t, i) => (
        <div className="line" key={i}>
          <label className="check">
            <input
              type="checkbox"
              checked={t.done}
              onChange={() =>
                edit({
                  tasks: tasks.map((a) =>
                    a === t ? { ...a, done: !a.done } : a,
                  ),
                })
              }
            />
            {t.title}
          </label>
          <span>{t.due}</span>
          <button onClick={() => edit({ tasks: tasks.filter((a) => a !== t) })}>
            Удалить
          </button>
        </div>
      ))}
      <h2>Календарь рядом с датой мероприятия</h2>
      {directory
        .filter(
          (x) =>
            x.start &&
            item.eventDate &&
            Math.abs(Date.parse(x.start) - Date.parse(item.eventDate)) <=
              259200000,
        )
        .map((x) => (
          <p key={x.id}>
            {x.start} · {x.title}{" "}
            {x.review !== "false" ? "· проверить дату" : ""}
          </p>
        ))}
      <button disabled={dirty} onClick={onCalendar}>
        Весь календарь
      </button>
    </section>
  );
  const rateFor=(x:Results)=>x.signups!==null&&x.clicks>0?x.signups/x.clicks*100:null;
  const fmtCount=(n:number|null)=>n===null?"—":n.toLocaleString("ru-RU");
  const dateLabel=(v:string)=>v.split("-").reverse().join(".");
  const deltaLabel=(now:number|null,before:number|null)=>now===null||before===null?null:(now-before>0?"+":"")+fmtCount(now-before);
  const overviewStart=item?[item.start,all?.days[0]?.date].filter((x):x is string=>!!x).sort()[0]:today;
  const nextTask=tasks.filter(t=>!t.done).sort((a,b)=>a.due.localeCompare(b.due))[0];
  const overview = item && all && (
    <div className="overview-dashboard">
      <div className="overview-heading"><div><h2>{item.title}</h2><p>{item.eventDate?"Мероприятие · "+dateLabel(item.eventDate):"Дата мероприятия пока не указана"}{item.venue?" · "+item.venue:""}</p></div><button className="primary" onClick={()=>navigate("Продвижение")}>{all.placements?"Управлять размещениями":"Создать первую ссылку"}</button></div>
      <section className="overview-panel"><div className="analytics-panel-head"><h2>Результаты продвижения</h2><small>За всё время · МСК</small></div>
      <div className="analytics-kpis overview-kpis"><div className="analytics-kpi"><span>Переходы</span><strong>{fmtCount(all.clicks)}</strong><small>По отдельным ссылкам</small></div><div className="analytics-kpi"><span>Регистрации {demo?"· тестовые":""}</span><strong>{fmtCount(all.signups)}</strong><small>{all.signups===null?"Нет подтверждённых данных":item.goal?"Цель: "+fmtCount(item.goal):"Подтверждённые заявки"}</small></div><div className="analytics-kpi"><span>Конверсия</span><strong>{pct(rateFor(all)===null?null:Math.round(rateFor(all)!*10)/10)}</strong><small>Регистрации / переходы</small></div><div className="analytics-kpi"><span>Размещения</span><strong>{fmtCount(all.placements)}</strong><small>Отдельные публикации</small></div></div>
      {all.placements>0&&<Trend metric="Переходы" days={all.days} from={overviewStart>today?today:overviewStart} to={today}/>}
      {!all.placements&&<div className="overview-empty">Добавьте канал и получите ссылку. Здесь появится статистика реального продвижения.</div>}
      </section>
      <div className="overview-detail-grid"><section className="overview-channels"><div className="analytics-panel-head"><h2>Источники переходов</h2><button className="analytics-link" onClick={()=>navigate("Аналитика")}>Все каналы <ArrowRight size={14}/></button></div>{all.clicks>0?<div className="leaders">{item.channels.map(ch=>({...ch,n:all.rows.filter(r=>r.channelId===ch.id).reduce((n,r)=>n+r.clicks,0)})).sort((a,b)=>b.n-a.n).slice(0,5).map(ch=><button key={ch.id} disabled={busy||dirty} onClick={()=>run(async()=>{await fetchResults(item,"","",ch.id);setChannel(ch.id);setPane("Аналитика");setMetric("clicks")})}><span>{ch.name}</span><progress max={all.clicks} value={ch.n}/><b>{fmtCount(ch.n)} · {(Math.round(1000*ch.n/all.clicks)/10).toLocaleString("ru-RU")}% </b></button>)}</div>:<p className="overview-empty">Переходов ещё нет. Скопируйте ссылки в публикации и проверяйте результаты.</p>}</section>
      <section className="overview-goal"><div className="analytics-panel-head"><h2>Цель и подготовка</h2><button className="analytics-link" onClick={()=>navigate("Планирование")}>План <ArrowRight size={14}/></button></div>{item.goal?<><div className="goal-number"><strong>{fmtCount(all.signups)}</strong><span> / {fmtCount(item.goal)} регистраций</span></div>{all.signups!==null&&<progress max={item.goal} value={Math.min(all.signups,item.goal)}/>}<p>{pace}</p></>:<><p>Цель регистраций не задана.</p><button className="analytics-link" onClick={()=>navigate("Настройки")}>Указать цель</button></>}<div className="next-task"><span>Следующее действие</span><b>{nextTask?.title||"Нет незавершённых задач"}</b>{nextTask&&<small>Срок: {nextTask.due}</small>}</div></section></div>
    </div>
  );
  type Message={q:string;a:string;mode:string;period:string}
  const [threads,setThreads]=useState<Record<string,Message[]>>({})
  const threadId=item?.version?item.campaignId:""
  const history=threads[threadId]||[]
  useEffect(()=>{
    if(!threadId)return
    let active=true
    req("campaigns/"+threadId+"/thread").then(data=>{
      if(active)setThreads(old=>old[threadId]?old:{...old,[threadId]:data})
    }).catch(()=>{if(active)setError("Не удалось загрузить переписку")})
    return ()=>{active=false}
  },[threadId])
  const assistantFrom=pane==="Аналитика"?appliedFrom:"", assistantTo=pane==="Аналитика"?appliedTo:"", assistantChannel=pane==="Аналитика"?channel:"";
  const period=(assistantFrom||assistantTo ? (assistantFrom||"Начало")+" — "+(assistantTo||"сегодня") : "Всё время")+" · "+(item?.channels.find(c=>c.id===assistantChannel)?.name||"Все каналы");
  const ask = (q: string) =>
    run(async () => {
      if (!item || !threadId || !q.trim() || dirty) return;
      setChatError("");setPendingQuestion(q.trim());typeQuestion("");setReviews({});
      try {
      let a = "",
        mode = "rules";
      if (/успе|цел|темп|сколько нужно/i.test(q)) a = pace;
      else if (/задач|план|сегодня|дальше|следующ/i.test(q)) {
        const next = tasks
          .filter((t) => !t.done)
          .sort((a, b) => a.due.localeCompare(b.due))[0];
        a = next
          ? "Ближайшая задача — " + next.title + " · " + next.due
          : "Проверьте публикации и добавьте срок следующего размещения в план.";
      } else if (/анонс|текст/i.test(q)) {
        const x =
          item.placements.find((x) => x.id === post) || item.placements[0];
        if (!x) a = "Сначала добавьте канал и сохраните размещение.";
        else {
          const r = await req("materials", {
            campaignId: item.campaignId,
            placementId: x.id,
            text: x.text,
            public: publicAI,
          });
          mode = r.mode;
          a = [r.message, r.fit, "Вариант по шаблону", r.suggestion].join("\n");
          setReviews({ [x.id]: r });
        }
      } else if (/подход|аудитор|подбер/i.test(q)) {
        const opts = directory
          .filter((d) => d.review === "false")
          .flatMap((d) => d.channels || []);
        if (!opts.length)
          a = "Нет проверенных источников. Добавьте канал вручную.";
        else {
          const r = await req("directory/shortlist", {
            audience: item.audience.slice(0, 140),
            keys: opts.slice(0, 50).map((c) => c.url || c.name),
          });
          mode = r.mode;
          a =
            "Для аудитории «" +
            item.audience +
            "» проверьте " +
            r.keys
              .map(
                (k: string) => opts.find((c) => (c.url || c.name) === k)?.name,
              )
              .join(", ") +
            ". Это гипотеза. Уточните условия перед размещением.";
        }
      } else if (!item.placements.length)
        a = "Нет размещений. Создайте первую ссылку в разделе «Продвижение».";
      else if (
        /продвиж|канал|результ|переход|регистрац|лучше|эффектив|статист|сравн|работает|трафик|откуда|клик|почему|динамик|источник|посетител|публикац/i.test(
          q,
        )
      ) {
        const r = await req("advice", {
          campaignId: item.campaignId,
          start: assistantFrom,
          end: assistantTo,
          channel: assistantChannel,
          useAI: true,
          metric: /канал|переход/i.test(q) ? "clicks" : metric,
          compareFrom: pane==="Аналитика"?past?.from:undefined,
          compareTo: pane==="Аналитика"?past?.to:undefined,
        });
        mode = r.mode;
        a = r.message;
      } else
        a =
          "Я могу помочь со статистикой, темпом набора, задачами и анонсом выбранного мероприятия. Уточните, что именно нужно проверить.";
      const updated=await req("campaigns/"+threadId+"/thread",{q,a,mode,period})
      setThreads(old=>({...old,[threadId]:updated}))
      typeQuestion("");
      } catch(e) {setChatError(e instanceof Error ? e.message : "Не удалось получить ответ. Повторите вопрос.");typeQuestion(q);} finally {setPendingQuestion("");}
    });
  const prompts = [
    "Как идёт продвижение?",
    "Какой канал работает лучше и почему?",
    "Успеваем набрать нужное количество участников?",
    "Что сделать сегодня, чтобы улучшить результат?",
    "Какие каналы подходят нашей аудитории?",
    "Улучши текст анонса для Telegram",
  ];
  const tabs = item && (
    <>
      {eventSlot && createPortal(<div className="desk-context"><button className="desk-back" aria-label="К списку" title="Мои мероприятия" disabled={busy} onClick={goList}><ChevronLeft size={17}/></button>{item.version&&list.length>1?<select className="eventSwitch" aria-label="Выбранное мероприятие" disabled={busy||dirty} value={item.campaignId} onChange={e=>{const target=list.find(x=>x.campaignId===e.target.value);if(target)openResults(target,pane==="Аналитика"?pane:"Обзор")}}>{list.map(x=><option key={x.campaignId} value={x.campaignId}>{x.campaignId===item.campaignId?item.title:x.title} · {x.eventDate||x.start}</option>)}</select>:<strong className="event-label">{item.title || "Новое мероприятие"}</strong>}</div>,eventSlot)}
      {item.version && assistantSlot && createPortal(<button className="desk-assistant-trigger" aria-pressed={drawer} aria-expanded={drawer} onClick={()=>toggle(!drawer)}><span className="assistant-symbol"><Sparkles size={14}/></span><span className="assistant-trigger-label">ИИ-помощник</span></button>,assistantSlot)}
      {item.version ? <>
        {navSlot && createPortal(<div className="desk-context-nav"><div className="nav-caption">Мероприятие</div>{[["Обзор",LayoutDashboard],["Аналитика",BarChart3],["Продвижение",Megaphone],["Планирование",ListChecks],["Настройки",Settings]].map(([t,Icon])=>{const label=t as string;const Glyph=Icon as typeof LayoutDashboard;return <button key={label} className={pane===label?"active":""} aria-pressed={pane===label} disabled={busy||(dirty&&["Обзор","Аналитика"].includes(label))} onClick={()=>navigate(label)}><Glyph size={17}/>{label}</button>})}</div>,navSlot)}
        <div className="desk-page-title"><h1>{pane}</h1>{links&&dirty&&<button className="primary" disabled={busy} onClick={()=>save()}>Сохранить</button>}</div>
        <div className="atlas-tabs desk-mobile-tabs">{["Обзор","Аналитика","Продвижение","Планирование","Настройки"].map(t=><button key={t} disabled={busy||(dirty&&["Обзор","Аналитика"].includes(t))} aria-pressed={pane===t} onClick={()=>navigate(t)}>{t}</button>)}</div>
      </> : <h1 className="new-event-title">Новое мероприятие</h1>}
      {item.demoBaseline && <div className="ready-demo-note" role="note"><strong>Учебные данные</strong><span>Вымышленная кампания: исходно 280 переходов и 70 тестовых регистраций. Новые действия по ссылкам добавляются к примеру. Это не результаты реального мероприятия.</span></div>}
      {drawer && item.version && (
        <div className={"assistantDesk"+(expanded?" assistant-expanded":"")} role="dialog" aria-label="ИИ-помощник">
          <div className="assistant-top"><div className="assistant-head-actions"><button className="assistant-icon" title="Показать вопросы" aria-label="Показать вопросы" onClick={()=>setShowPrompts(!showPrompts)}><MessageCircle size={17}/></button></div><b>ИИ-помощник</b><div className="assistant-head-actions"><button className="assistant-icon expand-assistant" aria-label={expanded?"Уменьшить панель":"Расширить панель"} onClick={()=>setExpanded(!expanded)}><PanelRightClose size={17}/></button><button className="assistant-icon" aria-label="Закрыть" onClick={()=>{toggle(false);setExpanded(false)}}><X size={19}/></button></div></div>
          <div className="assistant-context"><strong title={item.title}>{item.title}</strong><small>{pane} · {period}</small></div>
          <div className="thread" ref={el=>{if(el)el.scrollTop=el.scrollHeight}}>
            {!history.length&&!pendingQuestion&&<div className="assistant-welcome"><div className="assistant-orb"><Sparkles size={27}/></div><h3>Привет! Я ИИ-помощник Atlas</h3><span>Помогу понять статистику и выбрать следующий шаг по этому мероприятию.</span></div>}
            {history.map((h,i)=><div className="assistant-turn" key={i}><div className="assistant-user"><span>{h.q}</span></div><div className="assistant-answer"><span className="assistant-mini"><Sparkles size={13}/></span><div><small>{h.period} · {h.mode==="ai"?"ИИ":"По правилам"}</small><p>{h.a}</p></div></div></div>)}
            {pendingQuestion&&<div className="assistant-turn"><div className="assistant-user"><span>{pendingQuestion}</span></div><div className="assistant-thinking"><span className="assistant-mini"><Sparkles size={13}/></span>Анализирую данные…</div></div>}
            {chatError&&<div className="assistant-error" role="alert">{chatError}</div>}
          </div>
          {Object.keys(reviews).length>0&&!pendingQuestion&&<div className="assistant-review-actions">{Object.entries(reviews).map(([pid,rev])=><button key={pid} disabled={busy||dirty} onClick={()=>{if(window.confirm("Применить предложенный текст к выбранному размещению? Публикация не будет отправлена автоматически.")){updatePlacement(pid,{text:rev.suggestion});navigate("Продвижение");toggle(false)}}}>Применить вариант анонса</button>)}</div>}
          {(!history.length||showPrompts)&&!pendingQuestion&&<div className="assistant-suggestions"><small>С чего начнём?</small>{prompts.map(q=><button disabled={busy||dirty} key={q} onClick={()=>{setShowPrompts(false);ask(q)}}>{q}</button>)}</div>}
          {dirty?<div className="assistant-hint">Сохраните изменения мероприятия, чтобы помощник анализировал актуальные данные.</div>:<form className="assistant-composer" onSubmit={e=>{e.preventDefault();ask(question)}}>
            {!!item.placements.length&&<details className="assistant-options"><summary>Настроить анализ анонса</summary><select aria-label="Анонс для анализа" value={post} onChange={e=>setPost(e.target.value)}><option value="">Первый анонс</option>{item.placements.map((x,i)=><option key={x.id} value={x.id}>{i+1} · {item.channels.find(c=>c.id===x.channelId)?.name}</option>)}</select><label className="check"><input type="checkbox" checked={publicAI} onChange={e=>setPublicAI(e.target.checked)}/>Разрешаю анализ публичного текста моделью</label></details>}
            <div className="assistant-input-row"><textarea ref={chatInput} maxLength={1000} rows={2} placeholder="Задать вопрос" value={question} onChange={e=>typeQuestion(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();if(!busy&&question.trim())ask(question)}}}/><button className="assistant-send" aria-label="Спросить" disabled={busy||!question.trim()}><ArrowUp size={19}/></button></div>
          </form>}
          <div className="assistant-disclaimer">ИИ может ошибаться · проверяйте важные выводы</div>
        </div>
      )}
    </>
  );

  return (
    <div className={"campaign-workspace " + view} aria-busy={busy}>
      <div
        role="status"
        aria-live="polite"
        className={
          error
            ? "status-error"
            : note.startsWith("Скопировано")
              ? "copy-toast"
              : "status-success"
        }
      >
        {error || note || (busy ? "Загрузка…" : "")}
        {!error && note.startsWith("Черновик не сохранился") && (
          <button
            className="retry"
            disabled={busy}
            onClick={() => setRetryDraft((n) => n + 1)}
          >
            Повторить сохранение
          </button>
        )}
      </div>
      {view === "list" ? (
        <>
          <div className="row">
            <h1>Мои мероприятия</h1>
            <button
              className="primary"
              disabled={busy}
              onClick={() => begin(create())}
            >
              Создать мероприятие
            </button>
          </div>
          <div className="deskbar">
            <input
              type="search"
              placeholder="Поиск по названию"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Статус"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {["Все статусы", "Скоро", "Идёт набор", "Завершено", "План"].map(
                (s) => (
                  <option key={s}>{s}</option>
                ),
              )}
            </select>
{drafts.map(d=><button key={d.campaignId} disabled={busy} onClick={()=>begin(d,true)} aria-label="Продолжить черновик">Продолжить черновик · {d.title||"Без названия"}</button>)}
            {demo && <button className="primary" disabled={busy} onClick={()=>run(async()=>{
                const p:Campaign=await req("demo/ready",{});
                setList(old=>[p,...old.filter(x=>x.campaignId!==p.campaignId)]);
                await fetchResults(p,"","","");setItem(field(p));setView("results");setPane("Обзор");sessionStorage.setItem("desk",p.campaignId);
              })}>Готовый демо-план</button>}
            {demo && (
              <button onClick={() => begin(create(true))}>
                Попробовать демо
              </button>
            )}
          </div>
          <section className="register">
            <div className="record captions">
              {[
                "Мероприятие",
                "Дата",
                "Статус",
                "Переходы",
                "Регистрации",
                "Размещения",
                "",
              ].map((v) => (
                <span key={v}>{v}</span>
              ))}
            </div>
            {records.map((x) => (
              <div key={x.id} className="record">
                <b>{x.title}</b>
                <span>
                  {x.date ? x.date.split("-").reverse().join(".") : "Без даты"}
                </span>
                <span>{x.status}</span>
                {[x.stats?.clicks, x.stats?.signups, x.stats?.placements].map(
                  (n, i) => (
                    <span key={i}>
                      <small>
                        {["Переходы", "Регистрации", "Размещения"][i]}
                      </small>
                      {n ?? "Нет данных"}
                    </span>
                  ),
                )}
                <div>
                  <button disabled={busy} onClick={x.open}>
                    Открыть
                  </button>
                  {"legacyOpen" in x&&<button title="Открыть прежний редактор без переноса" disabled={busy} onClick={x.legacyOpen}>Старый план</button>}<button disabled={busy} onClick={x.archive}>
                    В архив
                  </button>
                </div>
              </div>
            ))}
            {!records.length && !busy && (
              <p>
                {query || filter !== "Все статусы"
                  ? "По этим условиям ничего нет"
                  : "Создайте мероприятие, получите ссылки для каналов и сравните переходы."}
              </p>
            )}
          </section>

          {(screen !== 10 || archives.length > 0) && (
            <section className="archive">
              <details open={archives.length > 0}>
                <summary>Архив ({archives.length})</summary>
                <p>
                  Скрытые мероприятия. Данные, ссылки и статистика сохранены.
                </p>
                {archives.length ? (
                  archives.map((a) => (
                    <div className="line" key={a.campaignId}>
                      <div>
                        <b>{a.title}</b>
                        <small>
                          {a.kind === "event" ? "План" : "Мероприятие"}
                        </small>
                      </div>
                      <button
                        disabled={busy}
                        onClick={() => restoreCampaign(a)}
                      >
                        Восстановить
                      </button>
                    </div>
                  ))
                ) : (
                  <p>Архив пуст.</p>
                )}
              </details>
            </section>
          )}
        </>
      ) : item && view === "edit" ? (
        <>
          {tabs}
          {pane === "Планирование" ? (
            planning
          ) : !links ? (
            <div className="setup">
              <section>
                <div className="row">
                  <h2>О мероприятии</h2>
                  {demo && <em>Демо · встроенная регистрация</em>}
                  <div className="campaign-fields">
                    <label>
                      Дата мероприятия
                      <input
                        type="date"
                        value={item.eventDate || ""}
                        onChange={(e) => edit({ eventDate: e.target.value })}
                      />
                    </label>
                    <label>
                      Площадка
                      <input
                        value={item.venue || ""}
                        onChange={(e) => edit({ venue: e.target.value })}
                      />
                    </label>
                  </div>
                </div>
                <div className="campaign-fields">
                  <label>
                    Название
                    <input
                      placeholder="Например, ИИ-интенсив"
                      value={item.title}
                      onChange={(e) => edit({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    Аудитория
                    <input
                      placeholder="Студенты 1–3 курсов"
                      value={item.audience}
                      onChange={(e) => edit({ audience: e.target.value })}
                    />
                  </label>
                  {demo ? (
                    <label className="campaign-span">
                      Адрес формы для примера (без перехода)
                      <input
                        placeholder="https://dod.com/reg"
                        type="url"
                        value={item.demoPreviewUrl ?? "https://example.org/reg"}
                        onChange={(e) =>
                          edit({ demoPreviewUrl: e.target.value })
                        }
                      />
                      <small>
                        В демо открывается тестовая форма Atlas. Этот адрес
                        нужен только для примера UTM.
                      </small>
                    </label>
                  ) : (
                    <label className="campaign-span">
                      HTTPS-адрес регистрации
                      <input
                        placeholder="https://dod.com/reg"
                        type="url"
                        value={item.registrationUrl}
                        onChange={(e) =>
                          edit({ registrationUrl: e.target.value })
                        }
                      />
                      <small>
                        Переходы считает Atlas. Регистрации доступны только при
                        подключённой форме.
                      </small>
                    </label>
                  )}
                  <label>
                    Начало продвижения
                    <input
                      type="date"
                      value={item.start}
                      onChange={(e) =>
                        edit({
                          start: e.target.value,
                          placements: item.placements.map((x) =>
                            !x.link && x.date === item.start
                              ? { ...x, date: e.target.value }
                              : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Окончание продвижения
                    <input
                      type="date"
                      value={item.end}
                      onChange={(e) => edit({ end: e.target.value })}
                    />
                  </label>
                  <details className="campaign-span">
                    <summary>
                      Описание, бюджет и цель{" "}
                      {item.goal ? "· " + item.goal + " регистраций" : ""}
                    </summary>
                    <div className="campaign-fields">
                      {" "}
                      <label className="campaign-span">
                        Краткое описание
                        <textarea
                          placeholder="Необязательно · что получат участники"
                          rows={2}
                          value={item.description}
                          onChange={(e) =>
                            edit({ description: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Бюджет, ₽ (необязательно)
                        <input
                          type="number"
                          min={0}
                          value={item.budget ?? ""}
                          onChange={(e) =>
                            edit({
                              budget:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        Цель по регистрациям (необязательно)
                        <input
                          type="number"
                          min={1}
                          placeholder="100"
                          value={item.goal ?? ""}
                          onChange={(e) =>
                            edit({
                              goal:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                  </details>{" "}
                </div>
                <small>Период продвижения по Москве.</small>
              </section>
              {!item.version && channelsForm}
              <button
                className="primary"
                disabled={busy}
                onClick={() => save()}
              >
                {item.version
                  ? "Сохранить изменения"
                  : item.channels.length
                    ? "Получить ссылки"
                    : "Создать мероприятие"}
              </button>
            </div>
          ) : (
            <>
              {channelsForm}
              <section className="links-list">
                <div className="row">
                  <h2>Размещения · {item.placements.length}</h2>
                  <button
                    disabled={busy || !item.channels.length}
                    onClick={schedule}
                  >
                    <CalendarDays size={16} />
                    Предложить расписание
                  </button>
                </div>

                <small>
                  Добавить размещение · открытие ссылки учитывается в статистике
                </small>
                <div className="row placement-add">
                  {item.channels.map((ch) => (
                    <button
                      key={ch.id}
                      onClick={() =>
                        edit({
                          placements: [
                            ...item.placements,
                            freshPlacement(
                              ch.id,
                              item.start < msk() ? msk() : item.start,
                              "Ручное размещение",
                            ),
                          ],
                        })
                      }
                    >
                      <Plus size={15} />
                      {ch.name}
                    </button>
                  ))}
                </div>
                {!item.placements.length && (
                  <p>
                    Добавьте каналы, затем предложите расписание или добавьте
                    размещение вручную.
                  </p>
                )}
                {item.placements.map((x, i) => {
                  const ch = item.channels.find((c) => c.id === x.channelId)!;
                  const rev = reviews[x.id];
                  const conflict = x.date < item.start || x.date > item.end;
                  return (
                    <article className="placement-card" key={x.id}>
                      <div className="row placement-title">
                        <div>
                          <span className="eyebrow">РАЗМЕЩЕНИЕ {i + 1}</span>
                          <h3>{ch?.name}</h3>
                          <small>
                            {x.reason || kinds[ch?.type]}{" "}
                            {x.revision && "· ссылка v" + x.revision}
                          </small>
                        </div>
                        <em>
                          {x.date} · {states[x.status]}
                        </em>
                      </div>
                      {x.link && (
                        <div className="link-preview">
                          <div className="copyline">
                            <code>{x.link}</code>
                            <button
                              disabled={dirty}
                              onClick={() => copy(x.link || "")}
                            >
                              <Copy size={15} />
                              Копировать ссылку
                            </button>
                          </div>

                          <code>
                            {x.target === "demo"
                              ? "Тестовая форма Atlas"
                              : x.target}
                          </code>
                          {x.illustrativeTarget && (
                            <details>
                              <summary>
                                Как выглядел бы адрес внешней формы с UTM
                              </summary>
                              <small>
                                Учебный пример, не реальная цель и не переход:
                              </small>
                              <code>{x.illustrativeTarget}</code>
                            </details>
                          )}
                          <div className="row">
                            {!dirty && (
                              <a
                                className="export-button"
                                href={x.link}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {demo
                                  ? "Тестовый переход"
                                  : "Открыть сохранённую ссылку"}{" "}
                                <ExternalLink size={14} />
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                      <div className="row placement-buttons">
                        <button
                          disabled={!x.link || dirty}
                          onClick={() => copy(copyText(x))}
                        >
                          <Copy size={15} />
                          Копировать анонс
                        </button>
                        <button onClick={() => repeat(x)}>
                          Повторить размещение
                        </button>
                      </div>{" "}
                      <details className="editor" open={!x.link}>
                        <summary>Текст, дата и статус</summary>
                        <div className="campaign-fields">
                          <label>
                            Дата размещения {i + 1}
                            <input
                              type="date"
                              value={x.date}
                              onChange={(e) =>
                                updatePlacement(x.id, { date: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Статус размещения {i + 1}
                            <select
                              aria-label={"Статус размещения " + (i + 1)}
                              value={x.status}
                              onChange={(e) =>
                                updatePlacement(x.id, {
                                  status: e.target.value as Status,
                                })
                              }
                            >
                              {Object.entries(states).map(([v, n]) => (
                                <option key={v} value={v}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {conflict && (
                          <p className="status-error">
                            Дата вне периода набора. Ручная правка сохранится;
                            проверьте расписание.
                          </p>
                        )}
                        <label>
                          Текст размещения {i + 1}
                          <textarea
                            id={"placement-" + x.id}
                            aria-label={"Текст размещения " + (i + 1)}
                            rows={4}
                            value={x.text}
                            placeholder="Шаблон появится при сохранении; можно написать свой текст"
                            onChange={(e) =>
                              updatePlacement(x.id, { text: e.target.value })
                            }
                          />
                        </label>
                        {x.status === "published" && (
                          <label>
                            URL публикации или подтверждение партнёра
                            <input
                              value={x.proof}
                              onChange={(e) =>
                                updatePlacement(x.id, { proof: e.target.value })
                              }
                            />
                          </label>
                        )}
                        {x.status === "published" && !x.proof && (
                          <p className="status-error">
                            Размещение не подтверждено
                          </p>
                        )}
                        {x.status === "sent" && ch.type !== "email" && (
                          <small>Размещение не подтверждено</small>
                        )}
                      </details>
                      {x.history?.length ? (
                        <details>
                          <summary>
                            История отправленных материалов и ссылок (
                            {x.history.length})
                          </summary>
                          {x.history.map((h, j) => (
                            <div key={j} className="history-entry">
                              <small>
                                {h.date} · {states[h.status]} · v{h.revision}
                              </small>
                              <p>{h.text}</p>
                              <code>{h.link}</code>
                            </div>
                          ))}
                        </details>
                      ) : null}
                    </article>
                  );
                })}
                {item.warnings?.map((w) => (
                  <p className="status-error" key={w}>
                    {w}
                  </p>
                ))}
              </section>
            </>
          )}{" "}
          {preview && preview.warnings.length > 0 && (
            <div className="insight-panel">
              <b>Конфликт меток: {preview.warnings.join(", ")}</b>
              <p>
                Существующие управляемые UTM будут заменены, обычные параметры
                сохранятся:
              </p>
              {preview.targets.map((x) => (
                <code className="long-url" key={x.id}>
                  {x.target}
                </code>
              ))}
              <button className="primary" onClick={() => save(true)}>
                Подтвердить итоговые URL
              </button>
            </div>
          )}
        </>
      ) : (
        item &&
        result && (
          <>
            {tabs}
            {pane === "Обзор" ? (
              overview
            ) : (
              <>
                <h2 className="sr-only">Результаты кампании</h2>
                <section className="filters">
                  <div className="campaign-fields">
                    <label>
                      Канал
                      <select
                        aria-label="Канал отчёта"
                        value={channel}
                        disabled={busy}
                        onChange={(e) => {
                          const key = e.target.value;
                          run(async () => {
                            await fetchResults(
                              item,
                              appliedFrom,
                              appliedTo,
                              key,
                            );
                            setChannel(key);
                          });
                        }}
                      >
                        <option value="">Все каналы</option>
                        {item.channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Период с
                      <input
                        type="date"
                        value={from}
                        onChange={(e) => setFrom(e.target.value)}
                      />
                    </label>
                    <label>
                      Период по
                      <input
                        type="date"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                      />
                    </label>
                    <div className="periods">
                      <button disabled={busy} onClick={() => range(1)}>
                        Сегодня
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            fetchResults(
                              item,
                              plus(today, -1),
                              plus(today, -1),
                            ),
                          )
                        }
                      >
                        Вчера
                      </button>{" "}
                      {[7, 30, 0].map((n) => (
                        <button
                          key={n}
                          aria-pressed={
                            !pendingPeriod &&
                            (n
                              ? from === plus(today, 1 - n) && to === today
                              : !from && !to)
                          }
                          disabled={busy}
                          onClick={() => range(n)}
                        >
                          {n ? n + " дней" : "Всё время"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      disabled={busy}
                      className={pendingPeriod ? "primary" : ""}
                      onClick={() => run(() => fetchResults(item))}
                    >
                      <RefreshCw size={15} />
                      {pendingPeriod
                        ? "Применить фильтр"
                        : "Обновить статистику"}
                    </button>
                    <a
                      className="export-button"
                      download
                      href={
                        "/api/campaigns/" +
                        item.campaignId +
                        "/results.csv?" +
                        resultQuery()
                      }
                    >
                      <Download size={15} /> Скачать CSV
                    </a>
                  </div>
                  <small>
                    {pendingPeriod
                      ? "Фильтр ещё не применён. CSV и совет используют показанный период."
                      : "Время московское"}
                  </small>
                </section>
                <section className="report analytics-report">
                  <div className="analytics-kpis campaign-metrics"><div className="analytics-kpi"><span>Переходы</span><strong>{fmtCount(result.clicks)}</strong><small>{past&&deltaLabel(result.clicks,past.stats.clicks)!==null?<><b className="kpi-delta">{deltaLabel(result.clicks,past.stats.clicks)}</b> к пред. периоду</>:"По отдельным ссылкам"}</small></div><div className="analytics-kpi"><span>Регистрации {demo?"· тестовые":""}</span><strong>{fmtCount(result.signups)}</strong><small>{result.signups===null?"Нет подтверждённых данных":past&&deltaLabel(result.signups,past.stats.signups)!==null?<><b className="kpi-delta">{deltaLabel(result.signups,past.stats.signups)}</b> к пред. периоду</>:"Подтверждённые заявки"}</small></div><div className="analytics-kpi"><span>Конверсия</span><strong>{pct(rateFor(result)===null?null:Math.round(rateFor(result)!*10)/10)}</strong><small>Регистрации / переходы</small></div><div className="analytics-kpi"><span>Размещения</span><strong>{fmtCount(result.placements)}</strong><small>В выбранном отчёте</small></div></div>
                  <div className="metric-switch">
                    <div>
                      <button
                        aria-pressed={!comparingRegistrations}
                        onClick={() => {
                          setMetric("clicks");
                          setSort("clicks");
                          setAdvice(null);
                        }}
                      >
                        Переходы
                      </button>
                      {result.signups !== null && (
                        <button
                          aria-pressed={comparingRegistrations}
                          onClick={() => {
                            setMetric("signups");
                            setSort("signups");
                            setAdvice(null);
                          }}
                        >
                          Регистрации
                        </button>
                      )}
                    </div>
                    {span > 0 && span <= 3660 && (
                      <button
                        disabled={busy || pendingPeriod}
                        aria-pressed={!!past}
                        onClick={compare}
                      >
                        {past
                          ? "Убрать сравнение"
                          : "Сравнить с предыдущим периодом"}
                      </button>
                    )}
                  </div>
                  {past && baseline != null && (
                    <div className="delta">
                      <b>
                        {shownCount > baseline ? "+" : ""}
                        {shownCount - baseline}
                      </b>{" "}
                      · {shownCount} за {dateLabel(firstDay)} – {dateLabel(lastDay)} ·{" "}
                      <span>
                        {baseline} за {dateLabel(past.from)} – {dateLabel(past.to)}
                      </span>
                      <small>
                        {past.from < item.start
                          ? "Часть сравнения до начала продвижения. "
                          : ""}
                        {lastDay === today
                          ? "Сегодняшний день ещё не завершён."
                          : ""}
                      </small>
                    </div>
                  )}
                  {!item.placements.length ? (
                    <button onClick={() => navigate("Продвижение")}>
                      Создать первую ссылку
                    </button>
                  ) : (
                    <>
                    <Trend
                      metric={
                        comparingRegistrations ? "Регистрации" : "Переходы"
                      }
                      days={shownDays}
                      from={firstDay}
                      to={lastDay}
                      previous={
                        past && (!comparingRegistrations || past.stats.signups!==null)
                          ? {
                              ...past,
                              days: comparingRegistrations
                                ? past.stats.signupDays || []
                                : past.stats.days,
                            }
                          : undefined
                      }
                    />
                    {past&&comparingRegistrations&&past.stats.signups===null&&<p className="chart-zero-note">За предыдущий период нет подтверждённых данных о регистрациях.</p>}
                    {!shownDays.length&&<p className="chart-zero-note">{comparingRegistrations?"За этот период регистраций нет.":"Переходов пока нет. Скопируйте отдельные ссылки и разместите материалы."}</p>}
                    </>
                  )}
                </section>
                <section className="sources">
                  <div className="row">
                    <h2>Источники трафика</h2>{" "}
                    <label>
                      <select
                        aria-label="Сортировка"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="clicks">По переходам</option>
                        {result.signups !== null && (
                          <option value="signups">По регистрациям</option>
                        )}
                        <option value="name">По каналу</option>
                        <option value="date">По дате размещения</option>
                      </select>
                    </label>
                  </div>
                  <div className="breakdown labels">
                    <span>Канал</span>
                    <span className="track" />
                    <span>Клики</span>
                    <span>{comparingRegistrations ? "Доля рег." : "Доля"}</span>
                    <span>Регистрации</span>
                  </div>
                  {[
                    ...new Set(
                      [...result.rows]
                        .sort((a, b) =>
                          sort === "name"
                            ? a.channel.localeCompare(b.channel)
                            : sort === "date"
                              ? a.date.localeCompare(b.date)
                              : totalFor(b.channelId) - totalFor(a.channelId),
                        )
                        .map((x) => x.channelId),
                    ),
                  ].map((cid) => {
                    const group = result.rows.filter(
                        (x) => x.channelId === cid,
                      ),
                      n = group.reduce((a, b) => a + b.clicks, 0),
                      counted = comparingRegistrations
                        ? group.reduce((a, b) => a + (b.signups || 0), 0)
                        : n;
                    return (
                      <details className="result-group" key={cid}>
                        <summary>
                          <span className="breakdown">
                            <b>
                              {group[0].channel}
                              {past && (
                                <small>
                                  Ранее ·{" "}
                                  {past.stats.rows
                                    .filter((r) => r.channelId === cid)
                                    .reduce(
                                      (a, r) =>
                                        a +
                                        (comparingRegistrations
                                          ? r.signups || 0
                                          : r.clicks),
                                      0,
                                    )}{" "}
                                  {comparingRegistrations ? "рег." : "перех."}
                                </small>
                              )}
                              <small>
                                {group.length === 1
                                  ? states[group[0].status]
                                  : "Размещений: " + group.length}
                              </small>
                            </b>
                            <span className="track">
                              <i
                                style={{
                                  width:
                                    (shownCount
                                      ? (100 * counted) / shownCount
                                      : 0) + "%",
                                }}
                              />
                            </span>
                            <strong>{n}</strong>
                            <span>
                              {pct(
                                shownCount
                                  ? Math.round((counted / shownCount) * 1000) /
                                      10
                                  : null,
                              )}
                            </span>
                            <span>
                              {group.every((r) => r.signups !== null)
                                ? group.reduce(
                                    (a, r) => a + (r.signups || 0),
                                    0,
                                  )
                                : "Нет данных"}
                            </span>
                          </span>
                        </summary>
                        <div className="campaign-table">
                          <table>
                            <thead>
                              <tr>
                                {[
                                  "Размещение",
                                  "Статус",
                                  "Переходы",
                                  "Доля переходов",
                                  "Регистрации",
                                  "Конверсия",
                                ].map((t) => (
                                  <th key={t}>{t}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {[...group]
                                .sort((a, b) =>
                                  sort === "date"
                                    ? a.date.localeCompare(b.date)
                                    : sort === "signups"
                                      ? (b.signups || 0) - (a.signups || 0)
                                      : b.clicks - a.clicks,
                                )
                                .map((x, i) => (
                                  <tr key={x.placementId}>
                                    <td data-label="Размещение">
                                      {item.placements.findIndex(
                                        (p) => p.id === x.placementId,
                                      ) + 1}{" "}
                                      · {x.date}
                                      <small>
                                        {
                                          item.placements.find(
                                            (p) => p.id === x.placementId,
                                          )?.link
                                        }
                                      </small>
                                      <small>
                                        {x.linkVersions > 1
                                          ? x.linkVersions + " версий ссылки"
                                          : ""}
                                      </small>
                                    </td>
                                    <td data-label="Статус">
                                      {states[x.status]}
                                      {x.status === "published" &&
                                        !x.confirmed && (
                                          <small>
                                            Размещение не подтверждено
                                          </small>
                                        )}
                                    </td>
                                    <td data-label="Переходы">{x.clicks}</td>
                                    <td data-label="Доля переходов">
                                      {pct(x.share)}
                                    </td>
                                    <td data-label="Регистрации">
                                      {x.signups ?? "Нет данных"}
                                      <small>{x.registrationSource}</small>
                                    </td>
                                    <td data-label="Конверсия">
                                      {pct(x.conversion)}
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    );
                  })}
                  <small>
                    Повторные переходы учитываются. Пересылка сохраняет код
                    ссылки. Возможны клики ботов. Данные о регистрациях доступны
                    для {result.knownPlacements} из {result.placements}{" "}
                    размещений.
                  </small>
                </section>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
