# FORIatlas · локальная интеграция

Рабочий проект API v0.2. Согласование с командой открыто. Python 3.9+ со стандартной библиотекой и SQLite, Node 24 с npm для сборки React. Запуск из корня checkout на macOS или Linux

```sh
./backend/scripts/start.sh
```

Скрипт подхватывает изолированный Node из .local/node при наличии. Иначе используется системный Node. Если нет Vite, устанавливает зависимости по lock-файлу. Собирает с ATLAS_API и запускает Python на http://127.0.0.1:8000. Остановка Ctrl+C. Для изменения порта экспортировать ATLAS_PORT. Переменные .env.example читаются через окружение, автоматически файл не загружается. При изменении lock-файла повторить npm ci --ignore-scripts в frontend.

В режиме разработки запустить python3 backend/app/server.py, затем в frontend с Node в PATH выполнить ATLAS_API=http://127.0.0.1:8000 npm run dev. Открывать адрес Vite. При прямом запуске Python без сборки доступен API, для /register нужна сборка или Vite.

## Данные

Для первого запуска CSV не нужен. Рабочие файлы, SQLite, модель и результаты сравнения исключены из Git. Для реальных рекомендаций получите разрешённую выгрузку у владельца данных по закрытому каналу. Из корня проекта укажите путь к CSV на своём компьютере. Сохраните прежний backend/data/events.json отдельно, если он нужен. Успешный импорт заменяет каталог целиком. Он не меняет планы и статистику в SQLite. При ATLAS_EVENTS сервер читает указанный файл вместо стандартного каталога. Уберите эту переменную при работе с импортом.

```sh
python3 backend/app/importer.py "/путь/к/выгрузке.csv"
python3 backend/scripts/check_import.py 8000
```

Проверьте счётчики accepted/rejected и backend/data/import-report.json. Для второй команды запустите приложение и дождитесь успешного GET /api/health. Она сравнивает даты и аудитории карточек с ними же, проверяя фильтр review. Это технический тест. Для оценки качества требуются независимые размеченные задания.

CSV в UTF-8 с разделителем ; и обязательными id,title,city,start,end,audience,source. Даты YYYY-MM-DD или ДД.ММ.ГГГГ. Дополнительно description,topic,review,checked,deadline,secondSource,channels. В подбор проходят только записи с явным review=false, 0 или no. Формат channels описан ниже. Поле contact не используется. Уникальность по id либо названию, городу и дате начала. При ошибке строки или пустой партии рабочая база не заменяется. Отчёт backend/data/import-report.json, карточки backend/data/events.json. Ссылки проверяются синтаксически. Факты и условия публикации подтверждаются отдельно.

Площадки и интервалы берутся отдельно из params.venues каждой кампании. Отдельного справочника подтверждённых площадок пока нет. Планы и аналитика сохраняются в backend/data/analytics.sqlite3. Для тестов указать другой ATLAS_DB. Никаких персональных данных. Доступ общий для всех, кто видит сервер. Использовать только локально или в закрытой тестовой среде. Общий лимит 300 GET/POST за 60 секунд, включая статику. Лимит не заменяет авторизацию.

## Проверки

```sh
PYTHONPATH=backend/app python3 -m unittest discover -s backend/tests -v
```

Приёмка без приватных файлов требует Chrome, графическую сессию и Node 24 в PATH. Команды из корня, порт 18126 должен быть свободен.

```sh
mkdir -p .local
npm install --prefix .local --ignore-scripts --no-save playwright-core@1.66.1
ATLAS_PORT=18126 ATLAS_EVENTS="$PWD/backend/tests/synthetic-events.json" ATLAS_MODEL="" ATLAS_DB="$PWD/.local/browser.sqlite" ./backend/scripts/start.sh
# В другом терминале из корня
curl -fsS http://127.0.0.1:18126/api/health && node backend/tests/browser.mjs
```

Для Vite дополнительно запустить из frontend команду ATLAS_API=http://127.0.0.1:18126 npm run dev -- --host 127.0.0.1 --port 18127 --strictPort и повторить тест с TEST_VITE=1. Тест создаёт синтетические кампании в отдельном файле и дважды подтверждает A с одним submissionId. Браузер работает в отдельном профиле.

## Ollama и Codespaces

Создавать среду только после проверки бесплатного остатка вычислений и хранения, защиты от платного перерасхода, машины 2 CPU / 8 GB. Не менять бюджет. Автостарт в devcontainer запускает приложение, без установки моделей. Оставить порт приложения приватным. Порт Ollama 11434 не пересылать. После проверки остановить Codespace и учесть оставшееся хранение.

Если разрешены ресурсы, использовать проверенный официальный дистрибутив https://ollama.com/download/linux. В отдельных терминалах

```sh
OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NUM_PARALLEL=1 ollama serve
ollama pull qwen3:1.7b
ATLAS_MODEL=qwen3:1.7b ATLAS_PORT=8001 ./backend/scripts/start.sh
```

Для сравнения с базовым сервером отправить одинаковые запросы на оба порта. При наличии 2–12 каналов модель получает тип, аудиторию и названия. Разрешена только полная перестановка индексов. Источники, даты и бюджет остаются под контролем правил. Тайм-аут сокета 15 секунд. При ошибке модели, невалидном ответе или занятости возвращается rules. Проверять фактический mode. На пяти размеченных случаях отдельно фиксировать ограничения, полноту, порядок каналов, задержку, ошибки и холодный старт. 4b только после отдельной проверки ресурсов.

## Обновлённая поставка и независимые задания

Этот раздел нужен только для сверки конкретной поставки. Поместите два полученных отдельно CSV под указанными именами в backend/data/originals. Если есть только карточки, выполните лишь первую команду. Не добавлять файлы базы, ожиданий, модели и рабочих результатов в Git. Импорт принимает как старый список имён, так и JSON-массив записей name, url, type, evidence и placement_permission=not_verified. Неполные объекты и неизвестные статусы отклоняются. Отдельная проверка check_batch.py сверяет эту конкретную поставку, включая все поля исходных кейсов.

```sh
python3 backend/app/importer.py backend/data/originals/FORI_Atlas_15_events_updated_2026-12-23.csv
python3 backend/scripts/evaluate.py --split backend/data/originals/FORI_Atlas_5_independent_test_cases_2026-12-24.csv
python3 backend/scripts/check_batch.py
```

Локальный запуск с установленной Ollama из корня checkout. В двух отдельных терминалах запустить команды ниже. Первая держит Ollama в foreground, вторая собирает интерфейс и запускает приложение. До открытия интерфейса проверить здоровье в третьем терминале командой `curl -fsS http://127.0.0.1:8000/api/health`. Остановка Ctrl+C в терминалах серверов. Процессы не являются постоянной службой.

```sh
./backend/scripts/ollama-local.sh serve
ATLAS_MODEL=qwen3:1.7b ./backend/scripts/start.sh
```

Команда `./backend/scripts/ollama-local.sh list` показывает загруженные модели. Для новой установки после проверки ресурсов использовать официальный Ollama и `./backend/scripts/ollama-local.sh pull qwen3:1.7b`. Если доступен локальный бинарник в .local/ollama, обёртка использует его и веса из этой папки. Обёртка задаёт 127.0.0.1:11434, отключает облачные модели и ограничивает параллельность.

Для повтора сравнения запустить два процесса Python в отдельных терминалах, затем запустить evaluate.py в третьем. Файлы текущего прогона planner.json и diagnostics.json в backend/data/evaluation будут обновлены. Предыдущие результаты при необходимости сохранить отдельно. Для браузерного теста использовать отдельную БД и собранный интерфейс.

```sh
ATLAS_PORT=18125 ATLAS_MODEL="" ATLAS_DB="$PWD/.local/latest-rules.sqlite" python3 backend/app/server.py
ATLAS_PORT=18126 ATLAS_MODEL=qwen3:1.7b ATLAS_DB="$PWD/.local/latest-browser.sqlite" python3 backend/app/server.py
python3 backend/scripts/evaluate.py
python3 backend/scripts/compare_results.py
curl -fsS http://127.0.0.1:18126/api/health && TEST_AI=1 node backend/tests/browser.mjs
```

Для отдельной проверки отказа остановить локальную Ollama и повторить последнюю строку с TEST_FALLBACK=1 вместо TEST_AI=1. Тест проверяет здоровье API до запуска Chrome. Методика сравнения и ограничения описаны в [отчёте](../docs/evaluation-local.md).
