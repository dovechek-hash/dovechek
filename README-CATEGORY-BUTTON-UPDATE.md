# DOVECHEK update — moderator category-change button

The War backfill endpoint (PATCH /api/reports/:id/category) is live, but
there was no button for it on the site. This update adds one.

On a report's detail page, a signed-in moderator or admin now sees:

  Moderator: change category  [ dropdown ]  [ Change category ]

- The dropdown lists all categories (Crime, War, Accident, Flooding,
  Fire, Scam, Road, Health, Other) with the current one selected.
- Clicking "Change category" re-files the report immediately, updates
  the category badge on the page, and shows a confirmation. The change
  is written to the moderation log by the existing endpoint.
- Regular members and guests never see the control, and the endpoint
  itself still rejects them (403).

Tested locally (fresh server + database): admin re-filed a report from
Other to War (200, badge/filter updated), member attempt rejected
(403), invalid category rejected (400). One file changed:
public/js/views/report.js. Nothing else touched — comments, Confirm,
flag and message buttons unchanged.

## Upload (one changed file)

1. Extract this zip.
2. Drag the `public` folder onto the dovechek-hash/dovechek GitHub
   repo. Exactly 1 file should show as changed:
   public/js/views/report.js
3. Commit. Render redeploys automatically.
4. Tell Muse "Done" — Muse will open each of the five earlier
   conflict stories (prisoner exchange, Darfur, Pasni, Kyiv, North
   Korea projectiles) as @dovecheknews, change the category to War
   with the new button, and verify the War filter shows all six
   stories including the Syria UN facility update.
