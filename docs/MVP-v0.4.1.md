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
