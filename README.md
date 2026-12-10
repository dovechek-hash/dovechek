# DOVECHEK — Child Safety Standards page (Google Play requirement)

## Why this exists

Google Play Console → Publishing overview → **Child safety standards**: because
DOVECHEK is in the Social category, Google requires a publicly published page
with the app's standards against child sexual abuse and exploitation (CSAE),
plus a designated contact. The page must be a live web page, not a PDF.

## Files in this package (upload to the SAME folders in GitHub repo dovechek-hash/dovechek)

| File | Goes to |
|---|---|
| `public/legal/child-safety.html` | `public/legal/child-safety.html` (NEW) |
| `public/legal/privacy.html` | `public/legal/privacy.html` (footer link added only) |
| `public/legal/terms.html` | `public/legal/terms.html` (footer link added only) |

No package.json change, no server change. Render redeploys automatically
after the upload.

## Verify live (after Render shows Live)

1. Open https://www.dovechek.com/legal/child-safety.html — the page must load.
2. Check the footer of the Privacy Policy and Terms pages shows the
   "Child Safety Standards" link.

## Then finish in Play Console (Child safety standards page)

1. **Safety standards URL** — paste:
   `https://www.dovechek.com/legal/child-safety.html`
2. **Contact** — choose "Use another email address" and enter:
   `dovecallis@gmail.com`
   (the DOVECHEK admin inbox — the one that is actually monitored. The
   account default calliseze70@gmail.com also works, but dovecallis is the
   inbox named on the page, so use the same one in both places.)
3. **Terms** — tick BOTH boxes:
   - DOVECHEK allows users to report child safety concerns in-app.
   - My app complies with all relevant child safety laws, and reports to
     regional and national authorities.
4. Save.

## What the page says (honest summary)

- Zero tolerance for CSAE/CSAM; immediate removal + account termination.
- Minimum age 16 (already in Terms §2 and Privacy §8).
- Photos of children already prohibited in the Terms.
- Report in-app via the flag button, or by email to dovecallis@gmail.com.
- Confirmed CSAM is removed, the account terminated, evidence preserved,
  and reported to law enforcement / NCMEC CyberTipline / Canadian Centre
  for Child Protection / the relevant national authority.
- Prevention: reports start PENDING until a moderator verifies them;
  moderators can remove content and restrict accounts; every action logged.
