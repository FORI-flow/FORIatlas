import Trend from "./Trend";
import { useEffect, useRef, useState } from "react";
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
  screen,
  demo,
  directory,
  seed,
  onCalendar,
  onScreen,
  onList,
  onArchiveChange,
}: {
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
    [draft, setDraft] = useState<Campaign | null>(null),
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
        req("campaigns/draft"),
        req("archives"),
      ]);
      setList(l);
      setDraft(d);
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
        if (
          !d ||
          window.confirm(
            "Заменить текущий черновик новой кампанией с выбранным каналом?",
          )
        )
          begin(p, true);
      }
      setArchives(a);
      if (screen === 12 && l.length && view === "list") {
        const first =
          l.find((c: Campaign) => c.start <= today && c.end >= today) || l[0];
        await fetchResults(first, "", "");
        setFrom("");
        setTo("");
        setItem(first);
        setView("results");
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
          setDraft(snapshot);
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
    if (
      !item.title.trim() ||
      !item.audience.trim() ||
      !item.placements.length
    ) {
      setError("Укажите название, аудиторию и добавьте канал.");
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
      setLinks(true);
      window.scrollTo(0, 0);
      setDraft(null);
      setDirty(false);
      setPreview(null);
      setList((old) => [
        out,
        ...old.filter((x) => x.campaignId !== out.campaignId),
      ]);
      setNote("План сохранён. У каждого размещения своя ссылка.");
    });
  };
  const goList = async () => {
    if (timer.current) clearTimeout(timer.current);
    if (item && dirty) {
      await queue.current.catch(() => {});
      try {
        const d = field(item);
        await req("campaigns/draft", d);
        setDraft(d);
      } catch {
        setError("Черновик не сохранился. Останьтесь на странице.");
        return;
      }
    }
    onList();
  };
  const fetchResults = async (p: Campaign, a = from, b = to) => {
    const res: Results = await req(
      "campaigns/" +
        p.campaignId +
        "/results?" +
        new URLSearchParams({ start: a, end: b }),
    );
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
  const openResults = (p: Campaign) =>
    run(async () => {
      if (dirty && view === "edit") {
        setNote("Сначала сохраните изменения.");
        return;
      }
      setNote("");
      if (p.campaignId !== item?.campaignId) {
        await fetchResults(p, "", "");
      } else await fetchResults(p, appliedFrom, appliedTo);
      setName("");
      setReviews({});
      setPreview(null);
      setPublicAI(false);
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
        "Убрать кампанию в архив? Ссылки и статистика сохранятся.",
      )
    )
      return;
    run(async () => {
      await req("archive", { campaignId: id, archived: true });
      setList(await req("campaigns"));
      setArchives(await req("archives"));
      setNote("Кампания в архиве. Можно восстановить.");
    });
  };
  const restoreCampaign = (a: Archive) =>
    run(async () => {
      await req("archive", { campaignId: a.campaignId, archived: false });
      setList(await req("campaigns"));
      setArchives(await req("archives"));
      setNote("Восстановлено.");
      if (a.kind === "event") onArchiveChange();
    });
  const resultQuery = () =>
    new URLSearchParams({
      start: appliedFrom,
      end: appliedTo,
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
          new URLSearchParams({ start, end }),
      );
      setPast({ stats, from: start, to: end });
    });
  const tabs = item && (
    <>
      <div className="page-name">
        <h1>{item.version ? item.title : "Новая кампания"}</h1>
        {item.version && (
          <small>
            {new Date(item.start + "T12:00Z").toLocaleDateString("ru-RU")} —{" "}
            {new Date(item.end + "T12:00Z").toLocaleDateString("ru-RU")}
          </small>
        )}
      </div>
      <div className={"atlas-tabs " + (dirty && links ? "pending" : "")}>
        <button onClick={goList}>
          <ChevronLeft size={16} />К списку
        </button>
        <button
          hidden={!item.version}
          aria-pressed={view === "edit" && !links}
          onClick={() => {
            setAdvice(null);
            setView("edit");
            setLinks(false);
          }}
        >
          Настройка
        </button>
        <button
          hidden={!item.version}
          disabled={!item.version}
          aria-pressed={view === "edit" && links}
          onClick={() => {
            setAdvice(null);
            setView("edit");
            setLinks(true);
          }}
        >
          Ссылки и размещения
        </button>
        <button
          hidden={!item.version}
          disabled={!item.version || dirty || busy}
          aria-pressed={view === "results"}
          onClick={() => openResults(item)}
        >
          Результаты
        </button>
        {view === "edit" && links && dirty && (
          <button className="primary" disabled={busy} onClick={() => save()}>
            Сохранить
          </button>
        )}
      </div>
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
          <div className="row campaign-head">
            <h1>
              {screen === 10
                ? "Обзор"
                : screen === 11
                  ? "Кампании"
                  : "Аналитика"}
            </h1>
            <button className="primary" onClick={() => begin(create())}>
              <Plus size={18} /> Создать кампанию
            </button>
          </div>
          {draft && (
            <section className="campaign-draft">
              <b>Несохранённый черновик: {draft.title || "Без названия"}</b>
              <button onClick={() => begin(draft, true)}>
                Продолжить черновик
              </button>
            </section>
          )}
          {!list.length ? (
            <section className="starter">
              <div>
                <h2>
                  {screen === 12
                    ? "Создайте ссылки для сбора статистики"
                    : "Откуда приходят участники?"}
                </h2>
                <p>
                  Создайте кампанию и разместите отдельные ссылки в каждом
                  канале. Здесь появятся переходы и регистрации из подключённой
                  формы.
                </p>
                {demo ? (
                  <button onClick={() => begin(create(true))}>
                    Попробовать демо <ArrowRight size={16} />
                  </button>
                ) : (
                  <button onClick={() => begin(create(true, true))}>
                    Заполнить тест внешней формы
                  </button>
                )}
              </div>
              <div className="sample">
                <small>Пример кампании</small>
                <h3>ИИ-интенсив для студентов</h3>
                <div>
                  <Send size={16} />
                  Telegram клуба<span>Ссылка 01</span>
                </div>
                <div>
                  <Users size={16} />
                  Партнёр<span>Ссылка 02</span>
                </div>
                <div>
                  <Mail size={16} />
                  Рассылка вуза<span>Ссылка 03</span>
                </div>
              </div>
            </section>
          ) : screen === 10 && current ? (
            <section className="focus-campaign">
              <div className="row">
                <div>
                  <small>
                    {current.start <= msk() && current.end >= msk()
                      ? "Активная кампания"
                      : "Последняя кампания"}
                  </small>
                  <h2>{current.title}</h2>
                </div>
                <div className="row">
                  <button onClick={() => begin(current)}>
                    <Link2 size={16} />
                    Открыть
                  </button>
                  <button onClick={() => openResults(current)}>
                    Результаты <ArrowRight size={15} />
                  </button>
                </div>
              </div>
              <div className="overview-counts">
                <div>
                  Переходы<b>{current.summary?.clicks ?? 0}</b>
                </div>
                <div>
                  Регистрации<b>{current.summary?.signups ?? "Нет данных"}</b>
                </div>
                <div>
                  Размещения<b>{current.placements.length}</b>
                </div>
              </div>
              {current.summary?.days.length ? (
                <Trend
                  days={current.summary.days}
                  from={current.summary.days[0].date}
                  to={msk()}
                />
              ) : (
                <p>
                  Скопируйте ссылки и опубликуйте анонсы, чтобы увидеть первые
                  переходы.
                </p>
              )}
              <div className="tipline">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const out = await req("advice", {
                        campaignId: current.campaignId,
                        useAI: true,
                      });
                      setOverviewTip({ ...out, id: current.campaignId });
                    })
                  }
                >
                  <Sparkles size={16} />
                  ИИ · что проверить
                </button>
                {overviewTip?.id === current.campaignId && (
                  <p>
                    <em>{overviewTip.mode === "ai" ? "ИИ" : "По правилам"}</em>{" "}
                    {overviewTip.message}
                  </p>
                )}
              </div>
            </section>
          ) : (
            <section className="all-campaigns">
              <div className="row">
                <h2>Все кампании · {list.length}</h2>
                {demo && (
                  <button onClick={() => begin(create(true))}>
                    Попробовать демо
                  </button>
                )}
              </div>
              {list.map((p) => (
                <article className="campaign-list-row" key={p.campaignId}>
                  <div>
                    <small>
                      {p.start <= today && p.end >= today
                        ? "Активная кампания"
                        : p.start > today
                          ? "Запланирована"
                          : "Период завершён"}
                    </small>
                    <b>{p.title}</b>
                    <small>
                      {p.start} — {p.end} {p.demo && <em>Демо</em>}
                    </small>
                    <small>{nextAction(p)}</small>
                  </div>
                  <div>
                    <b>{p.placements.length}</b>
                    <small>Размещений</small>
                  </div>
                  <div>
                    <b>
                      {
                        p.placements.filter((x) => x.status === "published")
                          .length
                      }
                    </b>
                    <small>
                      Опубликовано · подтверждено {p.summary?.confirmed ?? 0}
                    </small>
                  </div>
                  <div>
                    <b>{p.summary?.clicks ?? 0}</b>
                    <small>Переходов</small>
                  </div>
                  <div className="row">
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () =>
                          begin(await req("campaigns/" + p.campaignId)),
                        )
                      }
                    >
                      Открыть
                    </button>
                    <button disabled={busy} onClick={() => openResults(p)}>
                      Результаты
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => archiveCampaign(p.campaignId)}
                    >
                      В архив
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}
          {(screen !== 10 || archives.length > 0) && (
            <section className="archive">
              <details open={archives.length > 0}>
                <summary>Архив ({archives.length})</summary>
                <p>
                  Скрытые мероприятия и кампании. Данные, ссылки и статистика
                  сохранены.
                </p>
                {archives.length ? (
                  archives.map((a) => (
                    <div className="line" key={a.campaignId}>
                      <div>
                        <b>{a.title}</b>
                        <small>
                          {a.kind === "event" ? "Мероприятие" : "Кампания"}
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
          {screen === 10 &&
            directory.some(
              (e) => e.review !== "true" && e.start && e.start >= today,
            ) && (
              <section>
                <div className="row">
                  <h2>События календаря</h2>
                  <button onClick={onCalendar}>
                    В календарь <ArrowRight size={16} />
                  </button>
                </div>
                {directory
                  .filter(
                    (e) => e.review !== "true" && e.start && e.start >= today,
                  )
                  .sort((a, b) => (a.start || "").localeCompare(b.start || ""))
                  .slice(0, 3)
                  .map((e) => (
                    <div className="line" key={e.id}>
                      <span>{e.title}</span>
                      <small>
                        {e.start &&
                          "Начало " +
                            new Date(e.start + "T12:00Z").toLocaleDateString(
                              "ru-RU",
                            )}
                        {e.deadline &&
                          " · дедлайн " +
                            new Date(e.deadline + "T12:00Z").toLocaleDateString(
                              "ru-RU",
                            )}
                      </small>
                    </div>
                  ))}
              </section>
            )}
        </>
      ) : item && view === "edit" ? (
        <>
          {tabs}
          {!links ? (
            <div className="setup">
              <section>
                <div className="row">
                  <h2>О мероприятии</h2>
                  {demo && <em>Демо · встроенная регистрация</em>}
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
              <section>
                <h2>Каналы продвижения</h2>
                <p>Первое размещение добавится вместе с каналом.</p>
                <div className="row presets">
                  {(
                    [
                      "Telegram клуба",
                      "Канал партнёра",
                      "Рассылка вуза",
                      "VK",
                    ] as const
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
                          Основание: {ch.evidence}. Требуется подтверждение
                          соответствия аудитории.
                        </small>
                      )}
                      {!item.placements.some(
                        (x) => x.channelId === ch.id && x.link,
                      ) && (
                        <button
                          onClick={() =>
                            edit({
                              channels: item.channels.filter(
                                (c) => c.id !== ch.id,
                              ),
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
                <details>
                  <summary>Дополнительно: каналы из каталога событий</summary>
                  {directory
                    .filter((e) => e.review !== "true")
                    .flatMap((e) =>
                      (e.channels || [])
                        .filter((ch) => !!ch.url)
                        .map((ch, i) => (
                          <div className="line" key={e.id + i}>
                            <div>
                              <b>{ch.name}</b>
                              <small>
                                {e.title} · способ/право размещения нужно
                                уточнить
                              </small>
                            </div>
                            <button
                              onClick={() =>
                                addChannel({
                                  id: id(),
                                  type: (ch.url || "").includes("t.me/")
                                    ? "telegram"
                                    : (ch.url || "").includes("vk.com/")
                                      ? "vk"
                                      : "site",
                                  name: ch.name,
                                  contact: ch.url || "",
                                  evidence: ch.evidence || "",
                                })
                              }
                            >
                              Добавить как канал
                            </button>
                          </div>
                        )),
                    )
                    .slice(0, 50)}
                </details>
              </section>
              <button
                className="primary"
                disabled={busy}
                onClick={() => save()}
              >
                {item.version ? "Сохранить изменения" : "Получить ссылки"}
              </button>
            </div>
          ) : (
            <>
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
                <div className="campaign-ai-opt">
                  <Sparkles size={18} />
                  <div>
                    <b>Анонсы</b>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={publicAI}
                        onChange={(e) => setPublicAI(e.target.checked)}
                      />
                      Разрешаю анализ публичного текста анонса ИИ (без контактов
                      и ссылок)
                    </label>
                    <small>Без разрешения доступны советы по правилам.</small>
                  </div>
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
                        <button
                          disabled={!x.link || busy || dirty}
                          onClick={() =>
                            run(async () => {
                              const out = await req("materials", {
                                campaignId: item.campaignId,
                                placementId: x.id,
                                text: x.text,
                                public: publicAI,
                              });
                              setReviews((old) => ({ ...old, [x.id]: out }));
                            })
                          }
                        >
                          <Sparkles size={15} />
                          Улучшить анонс
                        </button>
                      </div>{" "}
                      {rev && (
                        <div className="insight-panel">
                          <div className="ai-heading">
                            <Sparkles size={15} />
                            <b>{rev.mode === "ai" ? "ИИ" : "По правилам"}</b>
                          </div>
                          <p>{rev.message}</p>
                          <small>{rev.fit}</small>
                          <p>Редактируемая версия · Шаблон</p>
                          <textarea
                            value={rev.suggestion}
                            rows={4}
                            onChange={(e) =>
                              setReviews((old) => ({
                                ...old,
                                [x.id]: { ...rev, suggestion: e.target.value },
                              }))
                            }
                          />
                          <button
                            onClick={() =>
                              updatePlacement(x.id, { text: rev.suggestion })
                            }
                          >
                            Применить версию
                          </button>
                        </div>
                      )}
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
            <h2 className="sr-only">Результаты кампании</h2>
            <section className="filters">
              <div className="campaign-fields">
                {list.length > 1 && (
                  <label>
                    Кампания
                    <select
                      className="selector"
                      aria-label="Кампания"
                      value={item.campaignId}
                      onChange={(e) => {
                        const p = list.find(
                          (x) => x.campaignId === e.target.value,
                        );
                        if (p) openResults(p);
                      }}
                    >
                      {list.map((x) => (
                        <option value={x.campaignId} key={x.campaignId}>
                          {x.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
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
                  {pendingPeriod ? "Применить фильтр" : "Обновить статистику"}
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
            <section className="report">
              <div className="campaign-metrics">
                <section>
                  <small>Переходы</small>
                  <h2>{result.clicks}</h2>
                </section>
                <section>
                  <small>Регистрации {demo ? "· тестовые" : ""}</small>
                  <h2>
                    {result.signups ?? "Нет данных"}
                  </h2>
                  {item.goal && <small>Цель кампании: {item.goal}</small>}
                </section>
                <section>
                  <small>Размещения</small>
                  <h2>{result.placements}</h2>
                </section>
              </div>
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
                  · {shownCount} за {firstDay} — {lastDay} ·{" "}
                  <span>
                    {baseline} за {past.from} — {past.to}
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
              {shownDays.length || past ? (
                <Trend
                  metric={comparingRegistrations ? "Регистрации" : "Переходы"}
                  days={shownDays}
                  from={firstDay}
                  to={lastDay}
                  previous={
                    past
                      ? {
                          ...past,
                          days: comparingRegistrations
                            ? past.stats.signupDays || []
                            : past.stats.days,
                        }
                      : undefined
                  }
                />
              ) : (
                <p>
                  {comparingRegistrations
                    ? "За этот период регистраций нет."
                    : "Переходов пока нет. Скопируйте отдельные ссылки и разместите материалы."}
                </p>
              )}
            </section>
            <section className="sources">
              <div className="row">
                <h2>Каналы</h2>{" "}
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
                const group = result.rows.filter((x) => x.channelId === cid),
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
                              ? Math.round((counted / shownCount) * 1000) / 10
                              : null,
                          )}
                        </span>
                        <span>
                          {group.every((r) => r.signups !== null)
                            ? group.reduce((a, r) => a + (r.signups || 0), 0)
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
                                  {x.status === "published" && !x.confirmed && (
                                    <small>Размещение не подтверждено</small>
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
                Повторные переходы учитываются. Пересылка сохраняет код ссылки.
                Возможны клики ботов. Данные о регистрациях доступны для{" "}
                {result.knownPlacements} из {result.placements} размещений.
              </small>
            </section>
            <section className="insight-panel">
              <div className="row">
                <h2>
                  <Sparkles size={18} /> ИИ · следующий шаг
                </h2>
                <button
                  onClick={() =>
                    run(async () =>
                      setAdvice(
                        await req("advice", {
                          campaignId: item.campaignId,
                          start: appliedFrom,
                          end: appliedTo,
                          useAI: true,
                          metric: comparingRegistrations ? "signups" : "clicks",
                          compareFrom: past?.from,
                          compareTo: past?.to,
                        }),
                      ),
                    )
                  }
                  disabled={busy}
                >
                  Разобрать результаты
                </button>
              </div>
              {advice ? (
                <>
                  <em>
                    {advice.mode === "ai"
                      ? "ИИ · выбор действия"
                      : "По правилам"}
                  </em>
                  <p>{advice.message}</p>
                </>
              ) : (
                <p>
                  {result.clicks
                    ? "Выберите следующее действие по данным за период."
                    : "Данных пока недостаточно. Опубликуйте анонс, затем проверьте переходы."}
                </p>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
