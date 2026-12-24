import http from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const file = ".demo.json";
const planFile = ".demo-plans.json";
const plans = existsSync(planFile)
  ? JSON.parse(readFileSync(planFile, "utf8"))
  : [];

const rows = existsSync(file) ? JSON.parse(readFileSync(file)) : [];
let count = 0;
setInterval(() => (count = 0), 60000).unref();
http
  .createServer(async (req, res) => {
    const { pathname: p, searchParams: q } = new URL(
      req.url,
      "http://localhost",
    );
    function send(data, status = 200) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    }
    function save() {
      writeFileSync(file, JSON.stringify(rows));
    }
    try {
      if (++count > 300) return send({ error: "Слишком много запросов" }, 429);
      if (
        (req.method === "GET" && ["/", "/register"].includes(p)) ||
        /^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(p)
      ) {
        const name = p.startsWith("/assets/") ? p : "index.html";
        res.setHeader(
          "Content-Type",
          name.endsWith("html")
            ? "text/html"
            : name.endsWith("js")
              ? "text/javascript"
              : name.endsWith("css")
                ? "text/css"
                : "font/woff2",
        );
        return res.end(readFileSync(join("dist", name)));
      }
      if (req.method === "GET" && p === "/api/plans")
        return send(plans.map(({ campaignId }) => ({ campaignId })));
      if (req.method === "GET" && p.startsWith("/api/plans/")) {
        const item = plans.find(
          (x) =>
            x.campaignId === decodeURIComponent(p.slice("/api/plans/".length)),
        );
        return item ? send(item) : send({ error: "Кампания не найдена" }, 404);
      }
      if (p.startsWith("/r/")) {
        const row = rows.find((x) => x.code === p.slice(3));
        if (!row) return send({ error: "Ссылка не найдена" }, 404);
        if (
          req.method === "GET" &&
          !/bot|preview|spider|crawler/i.test(req.headers["user-agent"] || "")
        ) {
          row.clicks++;
          save();
        }
        res.writeHead(302, {
          Location: "/register?code=" + row.code,
          "Cache-Control": "no-store",
        });
        return res.end();
      }
      if (p === "/api/stats" && req.method === "GET")
        return send(
          rows
            .filter((x) => x.campaignId === q.get("campaignId"))
            .map((x) => ({
              positionId: x.positionId,
              clicks: x.clicks,
              signups: x.ids.length,
            })),
        );
      if (
        req.method !== "POST" ||
        !req.headers["content-type"]?.startsWith("application/json")
      )
        return send({ error: "Требуется JSON" }, 400);
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > (p === "/api/plans" ? 512000 : 32000))
          return send({ error: "Слишком большой запрос" }, 413);
      }
      const b = JSON.parse(body),
        { campaignId, positionId, submissionId } = b;
      if (p === "/api/plans") {
        if (
          typeof campaignId !== "string" ||
          !campaignId ||
          !b.params?.venues?.length ||
          !Array.isArray(b.actions) ||
          !Array.isArray(b.selectedChannelIds) ||
          !b.recommendations?.recommendedDates?.some(
            (d) => d.date === b.selectedDate,
          ) ||
          !b.links
        )
          return send({ error: "Неверные данные кампании" }, 400);
        const next = [b, ...plans.filter((x) => x.campaignId !== campaignId)];
        writeFileSync(planFile, JSON.stringify(next));
        plans.splice(0, plans.length, ...next);
        return send({ ok: true, campaignId });
      }
      if (
        p === "/api/links" &&
        b.registrationUrl === "demo" &&
        campaignId &&
        positionId
      ) {
        let row = rows.find(
          (x) => x.campaignId === campaignId && x.positionId === positionId,
        );
        if (!row) {
          row = {
            campaignId,
            positionId,
            code: randomUUID(),
            clicks: 0,
            ids: [],
          };
          rows.push(row);
          save();
        }
        return send({ code: row.code, url: "/r/" + row.code });
      }
      if (p === "/api/register" && submissionId) {
        const row = rows.find((x) => x.code === b.code);
        if (row) {
          if (!row.ids.includes(submissionId)) {
            row.ids.push(submissionId);
            save();
          }
          return send({ ok: true });
        }
      }
      if (p === "/api/plan") {
        const v = b.venues[0],
          dates = v.availableDates
            .filter(
              (d) =>
                d >= b.start &&
                d <= b.end &&
                v.cost <= b.budget &&
                !b.constraints.excludedDates.includes(d),
            )
            .sort(
              (a, b) =>
                Number(a === "2027-01-21") - Number(b === "2027-01-21") ||
                a.localeCompare(b),
            );
        const date = dates[0];
        return send({
          mode: "rules",
          recommendedDates: dates.map((d) => ({
            date: d,
            time: v.availableTimes?.[d]?.[0]?.start ?? null,
            venueId: v.id,
            conflicts: d === "2027-01-21" ? ["День карьеры"] : [],
            reason: "Площадка свободна, расходы в пределах бюджета",
          })),
          channels: [
            ...(date && b.audience === "Студенты"
              ? [
                  {
                    id: "osp",
                    name: "ОСП МФТИ",
                    reason: "Студенты с проектами в сфере технологий",
                    url: "https://mipt.ru/",
                    date,
                  },
                  {
                    id: "hse",
                    name: "Бизнес-клуб ВШЭ",
                    reason: "Студенческое сообщество предпринимателей",
                    url: "https://www.hse.ru/",
                    date,
                  },
                ]
              : []),
            ...(b.ownChannels ?? []).map((name) => ({
              id: "own-" + encodeURIComponent(name),
              name,
              reason: "Собственный канал мероприятия",
              url: null,
              date: null,
            })),
          ],
          actions: date
            ? [
                {
                  date,
                  title: "Проверить время и подтвердить площадку",
                  editable: true,
                },
              ]
            : [],
          sources: [],
          warnings: [
            "Каналы вузов приведены для примера. Время требует подтверждения.",
          ],
        });
      }
      send({ error: "Проверьте параметры" }, 400);
    } catch {
      send({ error: "Не удалось обработать запрос" }, 400);
    }
  })
  .listen(Number(process.env.PORT || 8787), "127.0.0.1");
