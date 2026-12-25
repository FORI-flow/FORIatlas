import { useState } from "react";
import { Sparkles, ArrowUpRight, Plus, CalendarDays } from "lucide-react";
import type { DirectoryEvent, Campaign } from "./src";
export type Candidate = { name: string; url?: string; type?: string };
type Common = { events: DirectoryEvent[] };
const date = (v?: string | null) =>
  v ? new Date(v + "T12:00Z").toLocaleDateString("ru-RU") : "Уточнить дату";
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(
    new Date(),
  );
const labels: Record<string, string> = {
  official_event_site: "Сайт события",
  official_social: "Соцсеть",
  official_organizer_news: "Новости",
  official_registration_platform: "Регистрация",
  press_media_section: "Медиа",
  telegram: "Telegram",
  community: "Сообщество",
  online: "Онлайн",
};
export function DirectoryChannels({
  events,
  choose,
  api,
}: Common & {
  choose: (ch: Candidate) => void;
  api: (p: string, data: unknown) => Promise<any>;
}) {
  const [q, query] = useState(""),
    [kind, type] = useState(""),
    [audience, setAudience] = useState(""),
    [limit, more] = useState(8);
  const [pick, setPick] = useState<{
    keys: string[];
    mode: string;
    considered: number;
  } | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const items = Array.from(
    new Map(
      events
        .filter((e) => e.review === "false")
        .flatMap((e) =>
          (e.channels || []).map(
            (ch) =>
              [
                ch.url || ch.name,
                { ...ch, event: e, key: ch.url || ch.name },
              ] as const,
          ),
        ),
    ).values(),
  );
  const visible = items.filter(
    (ch) =>
      (!kind || ch.type === kind) &&
      [ch.name, ch.city, ch.event.city, ch.event.audience, ch.event.title]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const shown = pick
    ? visible
        .filter((c) => pick.keys.includes(c.key))
        .sort((a, b) => pick.keys.indexOf(a.key) - pick.keys.indexOf(b.key))
    : visible.slice(0, limit);
  function reset() {
    setPick(null);
    setError("");
    more(8);
  }
  async function rank() {
    setBusy(true);
    setError("");
    try {
      setPick(
        await api("directory/shortlist", {
          audience,
          keys: visible.slice(0, 50).map((c) => c.key),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось подобрать каналы");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tool-sheet directory-sheet">
      <div className="tools-head">
        <h2>Каналы привлечения</h2>
        <small>
          {visible.length} из {items.length}
        </small>
      </div>
      <p>Это потенциальные источники, а не гарантированные рекламные площадки. Перед размещением уточните возможность и условия публикации у владельца.</p>
      <div className="tool-filters">
        <input
          aria-label="Поиск каналов"
          disabled={busy}
          placeholder="Канал, город или аудитория"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            reset();
          }}
        />
        <select
          aria-label="Тип источника"
          disabled={busy}
          value={kind}
          onChange={(e) => {
            type(e.target.value);
            reset();
          }}
        >
          <option value="">Все типы</option>
          {[...new Set(items.map((x) => x.type).filter(Boolean))].map((t) => (
            <option key={t} value={t}>
              {labels[t!] || t}
            </option>
          ))}
        </select>
      </div>
      <details className="tool-help">
        <summary>
          <Sparkles size={16} /> Подобрать каналы с ИИ
        </summary>
        <p>
          Сравним до восьми источников по тематике и аудитории. Условия
          публикации уточните у владельцев.
        </p>
        <div className="tool-filters">
          <input
            maxLength={140}
            disabled={busy}
            aria-label="Аудитория для подбора"
            placeholder="Например, студенты технических вузов"
            value={audience}
            onChange={(e) => {
              setAudience(e.target.value);
              reset();
            }}
          />
          <button
            className="primary"
            disabled={busy || !audience.trim() || !visible.length}
            onClick={rank}
          >
            {busy ? "Сравниваем…" : "Подобрать"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </details>
      {pick && (
        <div className="tools-head">
          <small>
            {pick.mode === "ai" ? "ИИ" : "По правилам"} · рассмотрено{" "}
            {pick.considered} · ориентир по аудитории
          </small>
          <button onClick={reset}>Все каналы</button>
        </div>
      )}
      {shown.map((ch) => (
        <div className="directory-channel tool-row" key={ch.key}>
          <div>
            <b>{ch.name}</b>
            <small>
              {labels[ch.type || ""] || "Канал"} · {ch.city || ch.event.city} ·{" "}
              {ch.event.title}
            </small>
            {pick && <p>{ch.event.audience}</p>}
          </div>
          <div className="row">
            {ch.url && (
              <a href={ch.url} target="_blank" rel="noreferrer">
                Источник <ArrowUpRight size={14} />
              </a>
            )}
            <button onClick={() => choose(ch)}>
              <Plus size={15} />В кампанию
            </button>
          </div>
        </div>
      ))}
      {!visible.length && (
        <p>Нет совпадений. Измените запрос или тип источника.</p>
      )}
      {!pick && limit < visible.length && (
        <button onClick={() => more(limit + 8)}>Показать ещё</button>
      )}
    </section>
  );
}

export function Events({
  events,
  list,
  go,
  calendar,
  advice,
  archive,
}: Common & {
  list: Campaign[];
  go: (p: number, i: number) => void;
  calendar: (date: string) => void;
  advice: (c: Campaign, i: number) => React.ReactNode;
  archive: (c: Campaign) => void;
}) {
  const [mine, show] = useState(list.length > 0),
    [filter, setFilter] = useState(""),
    [q, setQ] = useState("");
  const matches = (s: string) =>
    s.toLowerCase().includes(q.toLowerCase().trim());
  const owned = list
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c }) =>
        matches(c.params.title + " " + c.params.city) &&
        (!filter ||
          (filter === "active" ? (c.stage || 2) >= 3 : (c.stage || 2) < 3)),
    )
    .sort((a, b) => a.c.selectedDate.localeCompare(b.c.selectedDate));
  const publicRows = events
    .filter(
      (e) =>
        matches(e.title + " " + e.city + " " + e.audience) &&
        (!filter ||
          (filter === "check"
            ? e.review !== "false"
            : !!e.deadline && e.deadline >= today())),
    )
    .sort((a, b) =>
      filter === "due"
        ? a.deadline!.localeCompare(b.deadline!)
        : a.start.localeCompare(b.start),
    );
  return (
    <section className="tool-sheet">
      <div className="tool-tabs">
        <button
          aria-pressed={mine}
          onClick={() => {
            show(true);
            setFilter("");
          }}
        >
          Мои мероприятия · {list.length}
        </button>
        <button
          aria-pressed={!mine}
          onClick={() => {
            show(false);
            setFilter("");
          }}
        >
          События из календаря · {events.length}
        </button>
      </div>
      <div className="tool-filters">
        <input
          aria-label="Поиск мероприятий"
          placeholder="Название или город"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label="Фильтр событий"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Все</option>
          {mine ? (
            <>
              <option value="active">В работе</option>
              <option value="draft">Подготовка</option>
            </>
          ) : (
            <>
              <option value="due">Предстоящие дедлайны</option>
              <option value="check">Нужна проверка</option>
            </>
          )}
        </select>
      </div>
      {mine
        ? owned.map(({ c, i }) => {
            const next = c.actions
              .filter((a) => !a.done)
              .sort((a, b) => a.date.localeCompare(b.date))[0];
            return (
              <div key={c.campaignId} className="event-record">
                <div className="tool-row">
                  <div>
                    <b>{c.params.title || c.params.eventType}</b>
                    <small>
                      {date(c.selectedDate)} · {c.params.venues[0]?.name} ·{" "}
                      {c.actions.filter((a) => a.done).length} из{" "}
                      {c.actions.length} задач
                    </small>
                    {next && (
                      <p>
                        {next.date < today() ? "Просрочено" : "Далее"} ·{" "}
                        {date(next.date)} · {next.title}
                      </p>
                    )}
                  </div>
                  <div className="row">
                    <button onClick={() => go(c.stage || 2, i)}>
                      Продолжить
                    </button>
                    <button onClick={() => go(4, i)}>Результаты</button>
                  </div>
                </div>
                <details>
                  <summary>План и рекомендации ИИ</summary>
                  {advice(c, i)}
                  <div className="row">
                    <button onClick={() => go(2, i)}>Изменить дату</button>
                    <button onClick={() => archive(c)}>В архив</button>
                  </div>
                </details>
              </div>
            );
          })
        : publicRows.map((e) => (
            <div key={e.id} className="tool-row">
              <div>
                <b>{e.title}</b>
                <small>
                  {date(e.start)}
                  {e.end && e.end !== e.start ? " — " + date(e.end) : ""} ·{" "}
                  {e.city}
                  {e.deadline && " · дедлайн " + date(e.deadline)}
                </small>
                {e.review !== "false" && <em>Даты требуют проверки</em>}
              </div>
              <div className="row">
                <a href={e.source} target="_blank" rel="noreferrer">
                  Источник <ArrowUpRight size={14} />
                </a>
                {e.start && (
                  <button onClick={() => calendar(e.start)}>
                    <CalendarDays size={15} />В календаре
                  </button>
                )}
              </div>
            </div>
          ))}
      {!(mine ? owned : publicRows).length && (
        <p>
          {mine && !list.length
            ? "Создайте мероприятие, чтобы отслеживать задачи и сроки."
            : "Нет событий с такими параметрами."}
        </p>
      )}
    </section>
  );
}
