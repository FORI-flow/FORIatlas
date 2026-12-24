# FORIatlas v0.4.1 — self-review
Date: 2026-12-24.

## Product
The organizer chooses an event on their own venue, compares available dates and known conflicts, picks up to two candidate acquisition/promotion channels, edits a promotion checklist and prepares drafts and individual registration links. Dates and hard constraints are deterministic. AI can rank the known channels and draft copy; an unavailable or rejected response is explicitly labeled rules/template. No automatic posting, guaranteed reach, prices or financial results.

## UX fixes
- Mobile header no longer covers the screen heading; checked widths at 390 px.
- Date confirmation follows the options, before the detailed evidence; evidence stays available.
- Plan summary, progress and next action above the editable checklist.
- The workspace explains the outcome and has separate new-event and sample routes.
- Drafts keep their actual AI/template mode after refresh.
- CSV event import: bounded 200 KB/50 cards, preview and explicit approval, format validation, skipped invalid rows and deduplicated sources; review=true kept but excluded from recommendations. Contact columns are not stored. The Telegram paste workflow remains separate.

## Evidence
22 Python tests passed on local test data. Full Chrome scenario (demo): create, dates, select channels, plan, two drafts and links, five clicks and one confirmed registration, reload, navigate, Telegram import and reviewed CSV import with synthetic sources. Mobile layout contains nine checked screens without overflow or title/header overlap; zero page errors. Automated elapsed time is not a participant usability measurement.

Dima reported handing over 15 event records and five independent cases. Their contents could not yet be acquired from the chat attachment, so actual validation and AI vs rules comparison are pending. This is not a claim that the real data are imported or that the project demonstrated conversion gains.

Cloudflare provider adapter supports both legacy and modern chat-completion envelopes, structured outputs, and safe numeric diagnostic logs. Current actual API status must be validated on the public deployment. Do not buy or upgrade anything; keep service idle when not needed.

## 0.4.2 — marketing and reliability
Public v0.4.1 returned a validated AI channel order (mode=ai); the two generated material drafts fell back to labelled templates. The whole hosted browser workflow passed, including 9 mobile checks, 5 simulated clicks, 1 confirmed demo registration, reviewed CSV import, and 0 JS errors (45 s automated; not usability study). Provider logs identified invalid JSON for a draft. Gemma thinking explicitly disabled (documented Cloudflare feature), the output budget set to 160/600 respectively, and marketing copy receives the event topic, title and audience. Drafts ask for placement terms and write a relevant invitation without promising unverified benefits, speakers or metrics. Rank up to eight known channels, not a long catalog. Duplicate destinations are collapsed; total known promotion cost is checked against budget on UI and backend, with unknown costs labelled. 23 backend tests passed. Actual v0.4.2 AI drafts still require hosted verification.

## 0.4.3 — data integrity and quota
Public 0.4.2 end-to-end: AI mode for ranking and both drafts, 5 clicks and 1 synthetic registration, nine checked mobile screens, 0 JS errors, 22 s automated. The generated copy was contextual and editable; review for unsupported wording before use. Real organizers have not yet validated usability, time savings or campaign conversion.

In 0.4.3 the campaign explicitly selects "Мои источники" (only uploaded event cards and own channels; real current date for promotion) or "Учебная афиша" (only the fixed demo fixture). Public registrations remain test-only. The sample and imported data are never mixed in one campaign. An imported card marked review=true remains visible but excluded from recommendations. AI quota now permanently counts actual outbound attempts per UTC day and session in the project database, including across Render restarts; cache hits do not spend a request, limit hits fall back to rules. 24 Python tests and the local full browser scenario including imported-only campaign passed. Public verification remains pending until deployment.
