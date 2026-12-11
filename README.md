# Koda member survey 2026

Year-end survey for Koda CrossFit Iron View members.

- **Live page:** https://koda-crossfit.github.io/member-survey/
- **Repo:** `Koda-CrossFit/member-survey`, GitHub Pages from `main`. Pushing to `main` updates the page in about a minute.

## How it works

`index.html` is the whole site (styles and script inline). On submit it sends one POST to the shared Koda Apps Script web app (`action: "memberSurvey"`). The backend code is `MemberSurvey.js` in the `koda-coaching/apps-script` folder (not in this repo), routed from `doPost`.

Answers land in the private Google Sheet "Koda Member Survey 2026", owned by the script owner:

| Tab | What it holds |
| --- | --- |
| Summary | Live tallies (formulas only): averages, recommend score, coach votes, most-asked classes |
| Responses | One row per response |
| Coach Feedback | One row per coach a member picked: "Top coach" or "Needs improvement", with the comment |
| Class Requests | One row per program + day + time a member asked for |
| Class Demand | The most-requested program / day / time combinations |

Only the first question is required. An anonymous submit sends no name or email, even if they were typed. Each response carries an id made in the browser, and the backend stores an id once, so a retry can't double-count. A half-finished survey is kept in the browser tab (sessionStorage) until it is sent.

## Changing questions or options

The option lists (coaches, coaching aspects, programs, and so on) sit at the top of the script in `index.html`. The same lists exist in `MemberSurvey.js`, where they only feed the Summary tab. Answers are stored exactly as sent, so nothing is lost if the two drift, but the Summary only counts options it knows. After changing a list: edit both files, redeploy the backend, then run the `rebuild` admin action.

To change how a coach's name reads without splitting their answers in two, leave the name in `COACHES` alone and add it to `SHOWN_AS`. Casey shows as "Casey Oursland" (the name on the Staff page) while answers stay under "Casey Skram", the name the first responses used.

The Responses columns are the `MSURVEY_HEADERS` list in `MemberSurvey.js`. While the tab has no answers, the backend re-heads it to match that list on the next call. Once answers exist, only add columns at the end: removing, renaming or moving one makes the backend stop with an error instead of putting answers under the wrong heading.

## Links you can use

- `?src=email` (or `instagram`, `qr`, …) is saved in the Source column, so you can see where responses came from.
- `?test=1` marks a response as a test (its id starts `TEST-`). Clear tests afterwards.
- Opened from a local server, the page sends nothing unless `?live=1` is added.

## Owner-only actions

Reading the sheet link, reading a tab, rebuilding the Summary and clearing test rows all need the admin key. Nothing public gives out the sheet's id. The key is in Kevin's credentials folder (`member-survey-admin-key.txt`); only its SHA-256 is in the backend code, and it is sent in a POST body, never in a URL. It is not in this repo.

## Tests

```
node tests/backend_test.js <path to koda-coaching/apps-script>
```
Offline. Runs the backend against fake Google services and checks that the lists in `index.html` match the backend's.

```
node tests/live_test.js <exec url> <key file> submit|read|rows|rebuild|rescue|clear
node tests/live_test.js <exec url> - locked
```
Against the real backend. `submit` writes TEST rows only (example.com addresses), `clear` removes them, `rebuild` rebuilds the Summary tab after an option list changes, `locked` checks that nothing answers without the key. Once real answers are in the sheet, `read`, `rows` and `rebuild` print them, and `submit` and `clear` add and remove rows next to them, so prefer `locked` and the offline test.

`rescue` is a one-time repair. The page used to have a hidden bot-check field, and a response that arrived with it filled was set aside on a "Filtered" tab. A member's browser auto-filled it on 2026-12-09, so the field was removed and the backend ignores it. `rescue` moves anything on that tab into the results with its original time; running it again changes nothing.

```
node tools/build_assets.js
```
Rebuilds `assets/og.png` (link preview) and `assets/apple-touch-icon.png`.
