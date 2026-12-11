# HACCP-Etiketten

HACCP labels, a label log, an expiry list, temperature checks, cleaning and staff trainings for restaurants,
built for the Sunmi CPad 8.7" Scan tablet, with a web "Zentrale" for one or more restaurants.
German user interface, Node server with no external packages. QR codes need `public/vendor/qrcode.js`
(qrcode-generator 1.4.4, MIT).

## Features in pictures

All pictures come from local test instances with generated test data (a week of labels, readings, cleaning and
trainings for the restaurant "Musterstadt"), never from live data. Tablet screens are 1280 x 800, the Zentrale
1440 x 900. Files: `docs/screenshots/` (`t...` tablet, `z...` Zentrale).

### Tablet: setup and login

A new tablet first asks for the pairing code from the Zentrale. After that the name screen shows the counters
for the day (expired labels, open fridges, open cleaning tasks) and the staff. Tapping a name logs in; the session
ends by itself after two minutes without input.

<table><tr><td width="50%"><img src="docs/screenshots/t00-koppeln.png" alt="Pairing with the code from the Zentrale"><br><sub>Pairing with the code from the Zentrale</sub></td><td width="50%"><img src="docs/screenshots/t01-namen.png" alt="Name screen with the day's counters"><br><sub>Name screen with the day's counters</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t02-station.png" alt="Start page: stations, due labels, temperatures, cleaning"><br><sub>Start page: stations, due labels, temperatures, cleaning</sub></td><td width="50%"><img src="docs/screenshots/t31-english-station.png" alt="The same page for a person with English interface"><br><sub>The same page for a person with English interface</sub></td></tr></table>

### Labels

Choose the station and the product, then what was done (opened, thawed, frozen, made here). The label shows
date, use-by date, allergens, who and a QR code; the preview is to scale. Products without a shelf life or with
unchecked allergens are marked and cannot be printed. A free label is for something not in the list.

<table><tr><td width="50%"><img src="docs/screenshots/t03-produkte.png" alt="Product list of the pizza station"><br><sub>Product list of the pizza station</sub></td><td width="50%"><img src="docs/screenshots/t04-drucken.png" alt="Printing: state, quantity, label preview"><br><sub>Printing: state, quantity, label preview</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t05-freies-etikett.png" alt="Free label with shelf life and allergen check"><br><sub>Free label with shelf life and allergen check</sub></td><td width="50%"></td></tr></table>

### Due today and label log

Expired labels and those that expire today, with "used" or "discarded" in one tap. The log finds every label by
product, number or QR scan and shows its full history.

<table><tr><td width="50%"><img src="docs/screenshots/t06-faellig.png" alt="Due today"><br><sub>Due today</sub></td><td width="50%"><img src="docs/screenshots/t07-protokoll.png" alt="Label log with filters"><br><sub>Label log with filters</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t08-protokoll-etikett.png" alt="One label: details, reprint, used / discarded"><br><sub>One label: details, reprint, used / discarded</sub></td><td width="50%"></td></tr></table>

### Temperatures

Every fridge once a day (the QR code on the fridge opens it directly). A value above the limit needs an action,
which is recorded. The history shows every reading with limit, status and person.

<table><tr><td width="50%"><img src="docs/screenshots/t09-temperatur.png" alt="Today's checks: 2 of 4 done"><br><sub>Today's checks: 2 of 4 done</sub></td><td width="50%"><img src="docs/screenshots/t10-temperatur-eingabe.png" alt="Entering a reading, with the last readings"><br><sub>Entering a reading, with the last readings</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t11-temperatur-verlauf.png" alt="Temperature history, 7 days"><br><sub>Temperature history, 7 days</sub></td><td width="50%"><img src="docs/screenshots/t32-english-temperatur.png" alt="English interface: same data, German names"><br><sub>English interface: same data, German names</sub></td></tr></table>

### Cleaning

Areas and tasks (daily, weekly, monthly, after use). "Erledigt" records person and time; a task can have a photo
that shows what is meant. Missed periods count as "versäumt" in the history and the report.

<table><tr><td width="50%"><img src="docs/screenshots/t12-reinigung.png" alt="Cleaning plan of one area"><br><sub>Cleaning plan of one area</sub></td><td width="50%"><img src="docs/screenshots/t12b-reinigung-foto.png" alt="Photo of a task"><br><sub>Photo of a task</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t13-reinigung-verlauf.png" alt="Cleaning history"><br><sub>Cleaning history</sub></td><td width="50%"></td></tr></table>

### Kontrolle report (for the food inspector)

One report for any period with chapters: overview, fridges, cleaning, labels, products, trainings, staff and
changes. Test data is clearly marked. "Als PDF speichern" prints it.

<table><tr><td width="50%"><img src="docs/screenshots/t14-kontrolle.png" alt="Overview with deviations and open points"><br><sub>Overview with deviations and open points</sub></td><td width="50%"><img src="docs/screenshots/t15-kontrolle-kuehlgeraete.png" alt="Fridges: every reading, deviation with action"><br><sub>Fridges: every reading, deviation with action</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t16-kontrolle-schulungen.png" alt="Trainings: current state with signatures"><br><sub>Trainings: current state with signatures</sub></td><td width="50%"></td></tr></table>

### Trainings for every staff member

After login each person sees their own open trainings. They can be put off for 3 days, then the app shows only
the training until it is read and signed with a finger. The texts follow the Austrian rules and include the
cutting board colour code.

<table><tr><td width="50%"><img src="docs/screenshots/t28-schulung-offen.png" alt="Open trainings after login, with deadline"><br><sub>Open trainings after login, with deadline</sub></td><td width="50%"><img src="docs/screenshots/t29-schulung-hinweis.png" alt="Put off: reminder on the start page"><br><sub>Put off: reminder on the start page</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t30-schulung-lesen.png" alt="Reading: cutting board colours, tick, finger signature"><br><sub>Reading: cutting board colours, tick, finger signature</sub></td><td width="50%"><img src="docs/screenshots/t33-schulung-pflicht.png" alt="Deadline passed: nothing else until signed"><br><sub>Deadline passed: nothing else until signed</sub></td></tr></table>

### Verwaltung on the tablet (managers)

Opened with the Zentrale account (works offline too) or the emergency PIN. Products and the label size come from
the Zentrale and are read-only here; staff, fridges, cleaning plan, free labels, trainings and the printer are
managed on the tablet.

<table><tr><td width="50%"><img src="docs/screenshots/t17-verwaltung-anmelden.png" alt="Login with the Zentrale account"><br><sub>Login with the Zentrale account</sub></td><td width="50%"><img src="docs/screenshots/t18-verwaltung-produkte.png" alt="Products: read-only, missing values marked"><br><sub>Products: read-only, missing values marked</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t18b-verwaltung-produkt.png" alt="One product: shelf life per state, allergens"><br><sub>One product: shelf life per state, allergens</sub></td><td width="50%"><img src="docs/screenshots/t19-verwaltung-personal.png" alt="Staff with interface language"><br><sub>Staff with interface language</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t20-verwaltung-freie-etiketten.png" alt="Free labels, can be made a product"><br><sub>Free labels, can be made a product</sub></td><td width="50%"><img src="docs/screenshots/t21-verwaltung-kuehlgeraete.png" alt="Fridges with limits and QR code"><br><sub>Fridges with limits and QR code</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t22-verwaltung-reinigung.png" alt="Cleaning areas and tasks"><br><sub>Cleaning areas and tasks</sub></td><td width="50%"><img src="docs/screenshots/t22b-verwaltung-foto.png" alt="Taking or choosing a task photo"><br><sub>Taking or choosing a task photo</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t23-verwaltung-schulungen.png" alt="Training matrix: valid, due, missing"><br><sub>Training matrix: valid, due, missing</sub></td><td width="50%"><img src="docs/screenshots/t24-schulung-unterschreiben.png" alt="A manager runs a training with a person"><br><sub>A manager runs a training with a person</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t25-verwaltung-abgleich.png" alt="Sync with the Zentrale"><br><sub>Sync with the Zentrale</sub></td><td width="50%"><img src="docs/screenshots/t26-verwaltung-drucker.png" alt="Label printer (Sunmi NT320): search, settings, test print"><br><sub>Label printer (Sunmi NT320): search, settings, test print</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/t27-verwaltung-etikett.png" alt="Label size and test print"><br><sub>Label size and test print</sub></td><td width="50%"></td></tr></table>

### Zentrale (web)

The desktop page for the owner and the managers: products as a table with keyboard editing and CSV
import/export, restaurants and tablet pairing, accounts and rights, training texts, reports and daily backups,
settings with test mode and going live.

<table><tr><td width="50%"><img src="docs/screenshots/z01-anmelden.png" alt="Login"><br><sub>Login</sub></td><td width="50%"><img src="docs/screenshots/z02-produkte.png" alt="Products: edit in the table, missing values in red"><br><sub>Products: edit in the table, missing values in red</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z03-produkte-unvollstaendig.png" alt="Filter: only incomplete products"><br><sub>Filter: only incomplete products</sub></td><td width="50%"><img src="docs/screenshots/z05-produkt-neu.png" alt="New product row"><br><sub>New product row</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z04-csv-import-vorschau.png" alt="CSV import: preview of new, changed and faulty rows"><br><sub>CSV import: preview of new, changed and faulty rows</sub></td><td width="50%"><img src="docs/screenshots/z06-standorte.png" alt="Restaurants and tablets with last sync"><br><sub>Restaurants and tablets with last sync</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z07-tablet-koppeln.png" alt="Pairing code for a tablet (30 minutes, once)"><br><sub>Pairing code for a tablet (30 minutes, once)</sub></td><td width="50%"><img src="docs/screenshots/z08-zugaenge.png" alt="Accounts"><br><sub>Accounts</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z09-zugang-bearbeiten.png" alt="Account: role, restaurants, rights, language"><br><sub>Account: role, restaurants, rights, language</sub></td><td width="50%"><img src="docs/screenshots/z10-schulungen.png" alt="Training texts"><br><sub>Training texts</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z11-schulung-bearbeiten.png" alt="Editing a training: learning goal, German and English text"><br><sub>Editing a training: learning goal, German and English text</sub></td><td width="50%"><img src="docs/screenshots/z12-kontrolle-sicherungen.png" alt="Report from the last sync, daily backups (JSON, CSV)"><br><sub>Report from the last sync, daily backups (JSON, CSV)</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z13b-kontrolle-schulungen.png" alt="Report chapter "Schulungen" in the Zentrale"><br><sub>Report chapter "Schulungen" in the Zentrale</sub></td><td width="50%"><img src="docs/screenshots/z14-einstellungen.png" alt="Settings: test mode, business name and label size, password, activity"><br><sub>Settings: test mode, business name and label size, password, activity</sub></td></tr></table>
<table><tr><td width="50%"><img src="docs/screenshots/z15-echtbetrieb-bestaetigen.png" alt="Going live: confirmation"><br><sub>Going live: confirmation</sub></td><td width="50%"></td></tr></table>

## Layout of the code

```
core.js              all rules and record logic, shared by the tablet (WebView) and the Zentrale (Node)
public/app.js        the tablet interface: router, scanner, views, translation, printing
public/local.js      the tablet's offline backend: answers /api/... through core.js, stores via the app
public/report.js     the Kontrolle report's pages (tablet and Zentrale)
public/styles.css    user interface; label.css the printed label
zentrale*.js         the Zentrale server, its files and CSV (see below)
public-zentrale/     the Zentrale's web pages
android/             the tablet app (Kotlin, Gradle); ships public/ and core.js inside the APK
server.js, db.js     local development server only (see Testing)
tools/               tests, test data, owner account
```

## Franchise: Zentrale and tablets

**Running it:** the Zentrale runs straight from a checkout (Node 20 or newer, no `npm install`), with its data
in `data-zentrale/` and logs in `logs/` (both ignored by git). Put it behind HTTPS (a reverse proxy or a
tunnel) on a domain of your choice, for example `haccp.example.com`. On macOS, `deploy/haccp-zentrale.plist` is
a launchd template (label `org.haccplabels.zentrale`); restart only on a committed, tested state:

```bash
launchctl kickstart -k gui/$(id -u)/org.haccplabels.zentrale
```

The business name shown in the Zentrale, on the tablets and in the reports is set in the Zentrale under
**Einstellungen**.

Several restaurants, one tablet each. Every tablet keeps its own restaurant's records and works offline
(`public/local.js` answers the same `/api/...` calls through `core.js`). The centre is the **Zentrale**
(port 3160):

```
zentrale.js           web API for the owner and managers, tablet pairing and sync; no external packages
zentrale-store.js     data-zentrale/: config, products, devices, audit, sites/<id>/latest.json + one copy per day (400 days)
zentrale-csv.js       product CSV export/import, record CSVs (semicolon + BOM for Excel)
public-zentrale/      the desktop web pages: products table, sites and tablets, accesses, reports, settings
public/report.js      the Kontrolle report's pages, shared by the tablet and the Zentrale
tools/zentrale-owner.js  creates an owner account / resets its password (hidden input, on the server)
deploy/haccp-zentrale.plist  launchd template (macOS)
```

- **Accounts:** username and password (PBKDF2-SHA256, 210 000 rounds, WebCrypto in Node and the WebView).
  Owners manage everything; managers get sites and rights. 5 misses lock the address and the account for
  5 minutes. A tablet receives the owners and its own site's managers with their hashes, so the Verwaltung
  opens offline with the same password. Each site also has an emergency PIN with default manager rights.
- **Edited only on the web:** products, label size, sites, accesses, test data, going live. The tablet refuses
  those routes; staff, fridges, cleaning plan, free labels and the printer stay on the tablet.
- **Deleting a product:** the × at the end of a row in the products table, after a confirmation. Labels keep their
  own copy of name, shelf life and allergens, so records and reports stay complete. To only hide a product,
  untick "aktiv" instead.
- **Pairing:** "Tablet koppeln" gives an 8-character code (30 minutes, once). The tablet sends it to
  `/api/device/pair` and gets a device token (only its hash is stored), its part of the config, the products
  and the site's last copy, which a new or replaced tablet takes over. One tablet per site: a new pairing
  revokes the old tablet.
- **Sync:** the app (WorkManager) calls `/api/device/sync` about 2 minutes after a change, hourly and at start,
  whenever there is internet. It sends the records when they changed and receives config and products when
  `updatedAt` differs. A revoked tablet gets 401 and keeps working offline until paired again.
- **Task photos:** stored on the tablet in `site.photos` and synced with the site. `latest.json` keeps them for a
  restore; the daily copies leave them out to save space.
- **Going live:** in the Zentrale, typed confirmation `ECHTBETRIEB`. Each tablet archives its records and
  clears them when it receives the new `resetId`; the Zentrale moves the test copies to `sites/<id>/test-<resetId>/`
  and does not take a not-yet-reset tablet's upload as the live copy.

Owner account (on the server, password typed hidden):

```bash
node tools/zentrale-owner.js
```

Tests: `node tools/test-zentrale.js` (server, temporary data), `node tools/test-local.js` (tablet logic).
A test Zentrale: `PORT=3199 HACCP_ZENTRALE_DATA=/tmp/z node zentrale.js`; the debug app points there with
`cd android && ./gradlew assembleDebug -Phaccp.zentraleUrl=http://10.0.2.2:3199`.

## Login and security

Staff log in on the tablet by picking their name, without a PIN, and are logged out after 2 minutes of
inactivity. A name on a record is therefore a statement, not proof of who made it; the tablet is meant to stay
in the kitchen.

The Verwaltung on the tablet opens with a Zentrale account (owner, or a manager of this site) or the site's
emergency PIN (6–12 digits); 5 failed attempts lock it for 5 minutes. The Zentrale uses its own accounts with
the same lock (see above). It listens on `127.0.0.1` only; reach it from outside through HTTPS (a reverse proxy
or a tunnel). Tablets talk to it with a device token from pairing, never with a password.

## Data rules

- A label is only created if the chosen status has a shelf life and the allergens have been checked. The
  server enforces this too. These values are deliberately empty in the seed product list.
- Shelf life requires a source. Days are calendar days, ending at the same time of day. Hours are exact.
- A label stores a snapshot of the product when it is created, so later product changes do not rewrite it.
- Time comes from the server (Europe/Vienna). The client corrects for the difference in its own clock.
- Labels and measurements cannot be edited or deleted. Closing a label (Verbraucht, Entsorgt) is final.
- A measurement outside the limits can only be saved with a chosen action. The upper limit is required, the
  lower limit is optional (for example a 10–12 °C fridge).
- The limits of the seed fridges come from the design (4 °C, −18 °C). Check them against the HACCP plan
  before going live.

## Temperature history

The "Verlauf" button on the Temperaturkontrolle screen shows all saved measurements, filtered by period and
fridge, with deviations highlighted. The list and the CSV export hold the newest 5000 rows of the selection. The
CSV uses semicolons, a BOM and decimal commas for a German-language Excel. It is created in the browser as a
blob, which a WebView cannot save, so the export button is hidden in the Android shell.

## Interface language

Every staff member (Verwaltung, Personal) and every account (Zentrale, Zugänge) has a language: Deutsch, English,
Magyar or العربية (Arabic). The tablet switches to it at login and back to German at logout; the button in the
Verwaltung header switches between German and the person's own language until the next login. The web Zentrale
itself stays German. Training texts exist in German and English; every language other than German reads the
English text when there is one.

Only fixed interface text is translated: buttons, headings, hints, categories, corrective actions and server
messages. What people type stays as it is: product, fridge, area and task names, staff names. Printed labels, the
label preview and the Kontrolle report stay German. The translation runs after rendering (`translateTree` in
`app.js`, a MutationObserver): whole text nodes and `placeholder`/`title`/`aria-label` are looked up in the `EN`
table, `EN_RULES` handles text with numbers or names, and parts joined by " · " are translated one by one. The
other languages live in `public/lang-<code>.js` with the same German keys (`window.HaccpLang.<code>`: name,
locale, dict, rules); `tools/test-local.js` checks that each one covers every text. A new language is a new file,
its `<script>` in `public/index.html`, its code in `LANGS` (`core.js`) and its name in the Zentrale's account form.
Arabic keeps the left-to-right layout; each piece of text takes its own direction (`unicode-bidi: plaintext`).
Anything inside `translate="no"`, `.label`, `#print-root` or the report is skipped. Stored values (e.g. the chosen
corrective action) stay German.

## Cleaning log

Admins set up areas (Bereiche) and their tasks with a frequency: daily, weekly (Monday to Sunday), monthly or after
use. Staff tick a task with "Erledigt"; name and time are recorded and cannot be changed. A periodic task counts as
done once in its current period; after-use tasks can be ticked any time and are never due. The start screen shows
how many periodic tasks are still open.

A task can have a photo that shows what exactly to clean: Verwaltung, Reinigung, the task's "Foto" button, then the
camera ("Aufnehmen") or the gallery. The app shrinks it to at most 1024 px as a JPEG (about 100–150 KB, limit
240 KB). Staff open it from the camera icon in front of the task. The page state only says whether a photo exists;
the image is loaded on request (`GET /api/task-photo?id=`).

Each area has a QR code (`HACCP-B-<id>`, printed from Admin, Reinigung) that opens its task list. The history view
lists ticks and the periods in which an active task was not done, with a CSV export like the temperature history.
Missed periods are only counted from the day a task was created, and not for inactive tasks or areas.

## Trainings (Schulungen)

The owner keeps the training texts in the Zentrale (Schulungen): title, kind (yearly hygiene, first briefing,
allergens), validity in months (0 = once), the learning goal (Lernziel) and the text in German, optionally in
English. "Vorlagen anlegen" adds three texts (`zentrale-trainings.js`) written along the Austrian rules: VO (EG)
852/2004 Anhang II, the Leitlinie on health requirements for food handlers (Belehrung on Tätigkeitshindernisse at
entry and yearly), the WKO hygiene script and the Allergeninformationsverordnung (AIVO § 3). The owner still checks
them before going live (own temperatures, contact person). A changed text gets a new version;
earlier signatures keep theirs. The texts reach the tablets with the sync (`config.trainings`).

On the tablet, Verwaltung → Schulungen (right "Personal") shows every active person against every training:
valid until, expires within 30 days, expired or missing; the tab shows how many are open. Tapping a cell opens the
training for that person: they read the text (English if their interface is English and there is an English
text), tick "gelesen und verstanden" and sign with a finger. The record (`site.trainingLog`) keeps what the
Leitlinie Personalschulung asks for: title, learning goal, version, language, place (the site), date and time,
duration (from opening the text to signing), who conducted it and the signature (PNG, at most 600 px wide) and cannot be changed. The
Kontrolle report has a chapter "Schulungen" with the current state, the last signature as proof and everything
signed in the period. Every staff profile also sees its own open trainings (expired or never signed) right after login, with the
text in their language. They can put one off with "Später" for 3 days from the first time it showed; after that
the app shows only the training until it is signed, and the core refuses every other change (403). A training
signed this way is recorded as "Selbststudium in der App" with the site's managers (else the owners) as
responsible. The texts include the cutting board colour code (red raw meat, yellow raw poultry, blue raw fish,
green fruit and vegetables, brown cooked meat and cold cuts, white bread, dough and dairy). Going live clears the signatures of the test phase, as the texts were drafts then.

## Free labels

The first tile on the product screen. It creates a label without a product: whoever prints it enters the
name, status, shelf life and allergens, and confirming the allergens is required here too. The source is
recorded as `Freie Eingabe`. Typing a name searches the station's products and earlier free labels. A free
label cannot use the name of a product that is already complete for that station and status.

The admin tab "Freie Etiketten" lists them grouped by name. "Als Produkt" opens the product form with the
latest values, where the source and allergens must be confirmed. "Ausblenden" only removes an entry from this
list; the records of printed labels are kept.

## Order labels (takeaway)

"Bestellung drucken" on the name screen, no login needed. It prints bag labels for takeaway orders: pick the
service (Foodora, Wolt, Lieferando, Abholung), type the order number (Lieferando: the name) and the number of
items. Each item gets its own label with `1/3`, `2/3`, `3/3`, the service, the number or name as large as fits
and the restaurant name. Nothing is saved: no record, no log entry, no sync. The tablet remembers the last
service used.

With a label printer set up in the app, all labels of an order go to the printer in one job (`pages` in the
print job, one TSPL `PRINT` per label). Otherwise the system print dialog opens with all labels.

## Codes

- Label QR: `HACCP-E-A-0001` opens the entry in the log. `#A-0001` and `A-0001` also work.
- Fridge QR: `HACCP-G-<id>` opens the measurement. Print it from Admin, Kühlgeräte. The label also shows the
  required range (for example `Soll: 10 bis 12 °C`).

## Updates and caching

**Tablet:** the interface ships inside the APK, so a change to `public/` or `core.js` reaches the tablets with a
new app build (`android/release.sh`), not through the Zentrale.

**Zentrale:** proxies such as Cloudflare may cache `.js` and `.css` for hours regardless of the server's headers.
The Zentrale therefore puts versioned URLs in `index.html` (`?v=<build>`), with the build taken from the files'
modification times, and reports it at `/api/health`. Replacing its web files needs no restart; changing
`zentrale*.js` or `core.js` does.

## Screen layout

The name screen shows three counters above "Wer bereitet vor?": labels due today or overdue, fridges measured
today and cleaning tasks done in their period (red when something is open). They come from `/api/staff` as numbers
only. On the tablet the Verwaltung opens from the small gear in the lower corner. While someone is logged in,
the "Abmelden" button counts down to the automatic logout.

Built for a tablet in landscape. Every screen fits one view: the header and main buttons (print, save) stay
in place and only the content scrolls. On phones the print bar of the Drucken screen is pinned as well.

## Printing

The label size is set in the admin area (default: 58 × 40 mm), which produces `/label.css`. In a browser,
`window.print()` runs. If `HaccpShell.printLabels` exists, it receives the label as JSON instead.

## Android app (`android/`)

One commit can change the web interface and the app together, and the APK always contains the web
files of the same commit: the build copies `public/` and `core.js` from the folder above `android/`
(`-Phaccp.webDir=/other/folder` points elsewhere).

- **Offline:** `local.js` keeps the restaurant's records in the app's files (`Store.kt`: `site`, `central`,
  `tablet`, `restore`, with rotating backups and `archive/`).
- **Zentrale:** `sync/Zentrale.kt` pairs the tablet with a code from the Zentrale
  (`BuildConfig.ZENTRALE_URL`, see below) and keeps the device token in private SharedPreferences, never in the page.
  `SyncWorker` (WorkManager) sends the records about 2 minutes after a change, hourly and at start, whenever
  there is internet, and stores newer config and products; the page then reloads them (`HaccpLocal.reload()`).
  Bridge: `zentralePair(code)`, `syncNow()`, `syncStatus()`; results through `HaccpShell.onSync`.
- **Label printer:** Sunmi `external-printerlibrary2`, TSPL bitmaps (`printer/`).
- **Scanner:** Sunmi broadcast mode calls `window.HaccpShell.onScan(code)`; in keyboard mode the web app reads
  the keys itself.
- **Camera and files:** the QR dialog and the task photos may use the camera (Android asks once; only the app's
  own page, only the camera). File fields open the system picker, so a photo can also come from the gallery.
- Full screen in landscape, screen kept on; pages from other hosts do not open.
- **Debug builds** install next to the release app (`org.haccplabels.app.debug`). With
  `-Phaccp.zentraleUrl=http://10.0.2.2:3199` they talk to a test Zentrale on this computer (plain HTTP allowed
  for 10.0.2.2/localhost in debug only).

Build (JDK 17, Android SDK platform 35; `android/local.properties` holds `sdk.dir`). The Zentrale's address
goes into `android/haccp.properties` (not in git); without it the app points at the placeholder
`https://haccp.example.com`:

```properties
zentraleUrl=https://haccp.example.com
```


```bash
cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@17 ./gradlew assembleDebug
```

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

**Signing:** `android/keystore.properties` and `android/release.keystore` stay out of the repository
(`android/.gitignore`). Keep a backup: Android only accepts an update signed with the same key, otherwise the
app has to be uninstalled first, which also clears its data.

```properties
storeFile=release.keystore
storePassword=...
keyAlias=haccp
keyPassword=...
```

`android/release.sh` builds the signed release APK and publishes it in `public/download/` (served at `/download`) with a
`version.json`; each version keeps its own file name because Cloudflare caches `.apk` files. The admin link to
this page is hidden inside the app, since a WebView cannot save downloads.

## Offline

The tablet works fully offline: labels, measurements, cleaning, trainings, the Verwaltung and the Kontrolle
report all run on the tablet. Without internet only the exchange with the Zentrale waits; the Verwaltung tab
"Abgleich" shows the last sync and warns after 24 hours without one. New products, settings and accounts reach
the tablet at the next sync.

## Testing

`tools/fill-test-data.js` fills a test system with cleaning areas and tasks and with placeholder shelf lives and
allergens. These carry the source `Testwert (nicht geprüft)` and must be replaced with values from the HACCP plan.

Use separate instances with their own data, so live data stays safe:

```bash
PORT=3199 HACCP_ZENTRALE_DATA=/tmp/z node zentrale.js
```

The tablet interface in a desktop browser, with the app's files kept in localStorage (`tools/dev-native.js`):

```bash
PORT=3198 HACCP_ADMIN_PIN=test-admin HACCP_DATA=/tmp/haccp-dev HACCP_DEV_NATIVE=1 node server.js
```

`node tools/test-local.js` checks the tablet logic, `node tools/test-zentrale.js` the Zentrale.
