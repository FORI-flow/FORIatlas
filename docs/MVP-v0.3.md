# FORIatlas MVP v0.3 — инструкция и границы

Новая реализация использует существующие React/TypeScript/Vite, Python planner, импортёр и расчёт правил. Старый `backend/app/server.py` оставлен для исторических тестов, **не публиковать** его: в старом API нет разделения кампаний по владельцу.

## Локальный запуск
Node 24/npm, Python 3.12. Из корня: `./backend/scripts/start-mvp.sh`. Открыть http://127.0.0.1:8000. /api/health возвращает состояние БД.
Для постоянной локальной сессии задать случайный SESSION_SECRET. Опционально ATLAS_AI_PROVIDER=ollama, ATLAS_MODEL=<установленная модель>. Без модели интерфейс явно показывает режим правил. Использовать только демоданные; реальный кабинет закрыт, если ATLAS_OWNER_PASSWORD не задан.

## Развёртывание
1. Приватный репозиторий; рабочая ветка → проверка CI → main. Не добавлять рабочие данные и секреты.
2. Создать Neon Free, обычный Postgres, взять TLS DATABASE_URL из консоли (не передавать в чат и не сохранять в Git).
3. Render Web Service Free, Dockerfile, /api/health, выбрать проверенный main, ключи DATABASE_URL, SESSION_SECRET, BASE_URL с фактическим HTTPS-адресом, DEMO_MODE=true. Секреты в Settings → Environment, не в клиенте. Не включать платный план или автоматические списания. Если нет DATABASE_URL, SQLite только для локального теста; на Render диск непостоянный.
4. Cloudflare Workers AI подключается только при проверенном бесплатном тарифе, разрешённой текстовой модели и серверном API-токене. Иначе ATLAS_AI_PROVIDER=rules. Адаптер доступен, успешный вызов не подтверждён.
5. Перезапустить, проверить кампанию в другой браузерной сессии, health, две ссылки, пять переходов и одну регистрацию. Для отката — Redeploy ранее проверенного коммита, БД сохраняется отдельно.
6. Free условия проверены 24.12.2026: [Render](https://render.com/docs/free) 750 часов на workspace/месяц, засыпает после 15 минут; [Neon](https://neon.com/pricing) бесплатный Postgres при лимитах; [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) бесплатная ежедневная квота и не все модели доступны. Проверить spend limit и фактическую доступность при настройке.

## Контракт
Все приватные маршруты используют HttpOnly cookie с изолированной демосессией, в реальном кабинете единый владелец MVP. GET /api/session, POST /api/reset (только демо), GET/POST /api/draft, POST /api/login (если настроен пароль), GET /api/health. POST /api/plan, GET/POST /api/plans, GET/PATCH /api/plans/{id}. POST сохранения возвращает {ok,version}; следующая запись передаёт version, при конфликте 409; чужая кампания 404.
POST /api/links {campaignId,positionId,registrationUrl} возвращает {code,url}; ссылка на тот же канал повторно возвращает существующий код. GET /r/{code}: публичный учёт навигации и переход на тестовую форму /register. POST /api/register {code,submissionId}; одна регистрация на ID в кампании. GET /api/stats?campaignId=… возвращает список {positionId,clicks,signups,days}; signups=null для внешней формы без интеграции.
POST /api/materials {campaignId,channelId,tone} выдаёт {letter,post,mode,reason}. Пользователь редактирует и сохраняет тексты/версии/отметки отправки через планы. Материалы не отправляются автоматически.
Демонабор: backend/tests/demo-events.json (все карточки синтетические; example.org иллюстративные, не реальные источники).

## Проверка
`PYTHONPATH=backend/app .venv/bin/python -m unittest discover -s backend/tests -v`
Сквозной браузерный тест: `PLAYWRIGHT_MODULE=/path/to/playwright TEST_BASE=http://127.0.0.1:8000 node backend/tests/browser_mvp.mjs`, чистая тестовая сессия; TEST_SHOTS указывает каталог скриншотов.

## Ограничения
Не утверждать, что модели и облачные сервисы подключены, пока это не подтверждено. В демо работают синтетические карточки, а не реальные контакты. Карта — схема координат без картографической подложки. Реальная интеграция регистрации не сделана, поэтому при внешнем URL регистрация неизвестна. Дизайн соответствует заявленным токенам и семи экранным сценариям, но сверка каждого слоя Figma не выполнена: лимит MCP Starter. Импортёр CSV сохранён как CLI; визуальный импорт в кабинете ещё не реализован.
