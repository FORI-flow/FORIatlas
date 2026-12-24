# ПРОЕКТ API v0.2 · не согласован с командой

Примеры запроса, ответа и сохранённой кампании приведены в [ожиданиях фронтенда](../docs/FORIatlas-API-v0.2.md). Ниже описано поведение локального Python-сервера. JSON UTF-8, POST c Content-Type application/json до 1 000 000 байт, успех 200. Ошибка JSON вида `{"error":"invalid dates or budget"}`. 400 для невалидного тела, параметров и неизвестного кода при отправке, 404 для отсутствующего плана или ссылки, 410 для отключённого внешнего адреса, 429 при превышении лимита, 500 для ошибки хранилища.

## GET /api/health

`{"ok":true,"version":"0.2","modelConfigured":false}`. Проверяет SQLite. modelConfigured говорит только о заданной переменной окружения.

## POST /api/plan

```ts
type DateISO = string // YYYY-MM-DD
type Slot = {start:string, end:string} // HH:mm местное, начало раньше конца
type Venue = {id:string, name?:string, cost:number, availableDates:DateISO[],
              availableTimes?: Record<DateISO, Slot[]> | null}
type PlanRequest = {
  eventType:string, start:DateISO, end?:DateISO, audience:string, budget:number,
  city?:string|null, title?:string|null, topic?:string|null, format?:string|null,
  goal?:string|null, ownChannels?:string[], venues?:Venue[],
  constraints?:{excludedDates?:DateISO[]}
}
type Action = {date:DateISO, title:string, editable:boolean}
type PlanResponse = {
  mode:"rules"|"ai",
  recommendedDates:{date:DateISO,time:string|null,venueId:string,
                    reason:string,conflicts:string[]}[],
  channels:{id:string,name:string,reason:string,date:DateISO|null,url:string|null,
            eventId?:string,source?:string}[],
  actions:Action[], sources:string[], warnings:string[]
}
type Plan = {campaignId:string, params:PlanRequest, recommendations:PlanResponse,
             selectedDate:DateISO, selectedChannelIds:string[],
             actions:Action[], links:Record<string,string>}
```

Однодневный запрос допускает отсутствие end. Максимальная разница дат 365 дней. Бюджет и стоимость в рублях, учитывается только стоимость площадки. Отрицательный бюджет, неподдерживаемые constraints, повторные id площадок, окна вне доступных дат, пустые или пересекающиеся интервалы отклоняются. Площадка без подтверждённой цены или дороже бюджета исключается. Выбирается одна площадка на день по стоимости и id. Время — начало первого окна или null. Продолжительность события пока не задана. Совпадение с карточкой по дню, городу (включая онлайн) и аудитории даёт предупреждение и ID в conflicts. Сначала дни с меньшим числом совпадений. Используются только review=false/0/no. Сопоставление аудитории текстовое, без семантического поиска.

Собственные каналы берутся из запроса, импортированные только из channels подходящих карточек. id стабилен по нормализованному имени и при наличии ID карточки. Для совместимости v0.1 импортированные каналы сохраняют eventId и source. Ссылка на источник события не подставляется вместо URL канала. Нет кандидатов — пустые массивы и предупреждения. title, topic, format и goal сохраняются как контекст. Тип учитывается при ранжировании моделью. Даты действий — предложения за 7 и 3 дня и в день мероприятия. При смене даты фронтенд сдвигает только нетронутый шаблон. Изменённые вручную сроки нужно проверить самостоятельно.

## Кампании и аналитика

- POST /api/plans принимает Plan, возвращает `{"ok":true}`. Создаёт или полностью обновляет по campaignId. Отправлять последнее полное состояние. Проверяются доступные даты и время, ID, действия и принадлежность ссылок. Сервер хранит снимок рекомендаций клиента. Параллельное редактирование без разрешения конфликтов.
- GET /api/plans возвращает Plan[] от последних изменений. GET /api/plans/{campaignId} возвращает Plan. В links сохраняются относительные пути.
- POST /api/links принимает `{"campaignId":"test","positionId":"A","registrationUrl":"demo"}`, возвращает `{"code":"…","url":"http://127.0.0.1:8000/r/…"}`. Одна позиция — один канал, повтор возвращает тот же код. Для Vite открывать путь на текущем домене.
- GET /r/{code} даёт 302 на /register?code=… . Учитываются обычные переходы, каждый новый GET может увеличить счётчик. Отсев HEAD, технических агентов и превью эвристический. GET /register раздаёт React.
- POST /api/register принимает `{"code":"…","submissionId":"test-1"}`, возвращает `{"ok":true}`. Только тестовая отправка, уникальная пара код и submissionId.
- GET /api/stats?campaignId=test возвращает `[{"positionId":"A","clicks":1,"signups":1},{"positionId":"B","clicks":1,"signups":0}]`. signups имеет тип number|null.
- Локальное расширение для проверки null выключено по умолчанию. Только при заданном на сервере ATLAS_REGISTRATION_URL разрешается передать точный соответствующий HTTPS URL в registrationUrl. Для этой позиции signups всегда null и тестовые отправки запрещены. Интерфейс создаёт только demo. Внешнюю интеграцию не подключали.

## Дополнение к проекту v0.2 от 24 декабря

В POST /api/plan сохранились поля запроса. Для чтения старых сохранённых кампаний новые поля ответа необязательны.

- Канал из карточки содержит eventId, source (источник карточки), url (страница канала), type, evidence и placement_permission со значением not_verified. Поле date остаётся null. Для старых каналов без URL, типа и подтверждающего текста эти поля могут быть null. Кандидат не гарантирует публикации. Фронтенд оставляет внешние каналы невыбранными при создании плана. Собственные каналы задаёт организатор.
- Массив eventReferences содержит id, title, city, start, end, deadline, description, dateNotes, source и secondSource карточек с совпадающей аудиторией и допустимым review. Это контекст для проверки кандидатов. Пересечения по дням в recommendedDates дополнительно учитывают город. start и end относятся к мероприятию. deadline — значение отдельной колонки CSV или null, область действия нужно смотреть в описании. В dateNotes находятся пары date (ISO) и context (исходный фрагмент), только для явно полных дат. Время, разные треки и сокращённые даты остаются в тексте. Ни эти заметки, ни срок подачи заявок не изменяют дату события, сроки размещения или действия организатора.
- Контакты не используются. Ни проверка синтаксиса ссылки, ни наличие страницы организации не подтверждают права на размещение. Внешние источники не проверялись по сети.
