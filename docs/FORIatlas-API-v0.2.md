# FORIatlas · ПРОЕКТ API v0.2 · не согласовано с командой

Ожидания фронтенда для стыковки с сервером. Примеры синтетические. Базовые правила статистики и регистрации сохраняются из [v0.1](FORIatlas-API-v0.1.md).

## POST /api/plan

Пример тела запроса

```json
{
  "eventType":"Семинар","start":"2027-01-18","end":"2027-01-28",
  "audience":"Студенты","budget":0,
  "city":"Долгопрудный","title":"Пицца-питч МФТИ","topic":"Предпринимательство",
  "format":"Очный","goal":"Собрать 50 участников","ownChannels":["ОСП"],
  "venues":[{"id":"room","name":"МФТИ","cost":0,
    "availableDates":["2027-01-25","2027-01-28"],
    "availableTimes":{"2027-01-25":[{"start":"12:00","end":"17:00"}]}}],
  "constraints":{"excludedDates":[]}
}
```

city, title, topic, format, goal принимают строку или null. ownChannels — массив строк, по умолчанию []. Если время неизвестно, availableTimes равно null. Иначе ключи — доступные даты с известными интервалами. Часы местные, HH:mm. Форма передаёт одну площадку.

Пример ответа

```json
{
  "mode":"rules",
  "recommendedDates":[{"date":"2027-01-25","time":"12:00","venueId":"room","reason":"Площадка свободна","conflicts":[]}],
  "channels":[{"id":"osp","name":"ОСП","reason":"Свой канал","date":null,"url":null}],
  "actions":[{"date":"2027-01-20","title":"Согласовать анонс","editable":true}],
  "warnings":[],"sources":[]
}
```

Один вариант на дату. Неизвестное time равно null. Для канала date — дата размещения или null, url — проверенная ссылка или null. Нет каналов — []. Стабильный уникальный id канала используется как positionId.

## Кампании

POST /api/plans принимает полное состояние. Повторный запрос с тем же campaignId обновляет запись. Успех — HTTP 200/201 с JSON или 204. Ошибка — HTTP 4xx/5xx с полем error. Пример структуры в TypeScript

```ts
type Plan = {
  campaignId: string
  params: PlanRequest
  selectedDate: string
  selectedChannelIds: string[]
  actions: {date:string, title:string, editable:boolean}[]
  recommendations: PlanResponse
  links: Record<string,string>
}
```

params и recommendations — полный исходный запрос и ответ /api/plan выше. actions — редактируемая копия. links связывает positionId со ссылкой /r/{code} или её полным URL. Фронтенд открывает путь на текущем домене. Создание, выбор даты, выбор каналов и создание ссылки сохраняются автоматически. Изменения действий сохраняет кнопка «Сохранить план».

GET /api/plans возвращает JSON-массив полных планов или кратких записей с campaignId. Для кратких записей фронтенд запрашивает GET /api/plans/{campaignId}, который возвращает полный Plan. Пустой список — []. Повторная генерация рекомендаций при чтении не требуется.

## Переход и регистрация

POST /api/links принимает campaignId, positionId, registrationUrl со значением demo. Возвращает code и url. GET /r/{code} учитывает клик и перенаправляет на /register?code=... . Сервер должен раздавать index.html по /register. В dev Vite проксирует /api и /r/. Форма регистрации не запрашивает планы.

POST /api/register принимает code и submissionId. Повтор пары не увеличивает счётчик. GET /api/stats?campaignId=... возвращает массив с positionId, clicks и signups. Неизвестное значение signups равно null.
