# DOVECHEK update — move earlier conflict stories into War

War went live on 2026-12-16, but five conflict stories posted before it
existed are still filed under "other", so the War filter misses them:

- Ukraine and Russia exchange 500 prisoners each — 0d718631-e127-45d2-9a0b-6c36640cd551
- At least 160 killed in Darfur camp strikes — 10744cb1-e22e-4dd3-aa2a-31a10533ba6d
- 10 civilians and soldier killed in Pasni attack — e0302e6d-c398-455d-8407-bf0d1969b07a
- Seven killed in Kyiv missile attack — b9a81918-09c9-43b8-b955-4a761e53d87e
- North Korea fires projectiles toward Yellow Sea — 0ef617f8-e41f-4358-a608-31ee4e891fb4

There is currently no way to change a report's category after posting.
This update adds one moderator/admin-only endpoint:

PATCH /api/reports/:id/category  { "category": "war" }

- Validates against the existing category list (war included).
- Writes a moderation log entry (old -> new).
- Members cannot use it (403); invalid categories are rejected (400).
- Tested locally with stubbed db/auth: moderator 200, invalid 400, member 403.

## Upload (one changed file)

1. Extract this zip.
2. Drag the `server` folder onto the dovechek-hash/dovechek GitHub repo.
   Exactly 1 file should show as changed: server/src/routes/core.js
3. Commit. Render redeploys automatically.
4. Tell Muse "Done" — Muse will move the five stories above into War as
   @dovecheknews (moderator) and verify the War filter shows them alongside
   the Syria UN facility story, the first story filed under War.
