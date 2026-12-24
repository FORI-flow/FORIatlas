# FORIatlas MVP v0.4

Reference-led redesign, retaining the existing v0.3 backend and data. Workspace follows organizer task -> date -> channels -> plan -> materials -> analytics. The overview focuses on the current event, upcoming tasks and calendar; form separates required fields and optional settings. Analytics shows actual tracking counts, not fabricated reach or forecast. Demo data remains clearly labeled.

## Telegram import

In Base of events, paste a public announcement and its public source URL (`https://t.me/channel/123`). Preview extracts an explicit full date, time if unambiguous and first title line by rules. If the year or date is uncertain, it is not guessed. The organizer confirms title, date, city, audience and source. Duplicate sources are deduplicated and records are isolated per session. A confirmed record is included in future date-conflict and channel recommendations, but external placement permission, price and audience size remain unverified. No private chat access, joining, scraping or sending. The source folder invitation is not a public feed and must not be added as a channel URL.

Potential next step: forward public posts to a restricted Telegram bot with an owner-controlled webhook and human review; consuming only incoming authorized messages avoids persistent polling. Telegram Bot API requires membership for channel updates: https://core.telegram.org/bots/faq. This integration is not yet implemented. LLM runs only when requested, not continuously.

## Verification

18 backend tests, including preview, invalid URL, confirmation, duplicate, session isolation and conflict incorporation. Local browser test: 7 main screens, 5 clicks and 1 registration, zero JS errors, mobile width 390. Also tested preview and save a synthetic Telegram post, and captured overview/cards/channels/analytics/import screens. Actual user tests remain separate.
