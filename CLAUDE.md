## Critical Rules

Always open a PR to make changes, never commit directly to main.

When merging PRs, always use squash merge: `gh pr merge --squash`

When running tests, save the output to a temp file, never pipe it to `tail`:
```bash
bundle exec rake test:parallel > tmp/test-output.txt 2>&1; cat tmp/test-output.txt
```
`test:parallel` splits the suite across processes and prints a combined
summary; `rake test` still runs everything serially in one process, which is
what you want when debugging a single test.

It defaults to `min(cores, 8)` (`TEST_WORKERS=n` to override). Measured on the
16-core Linux machine with 184 tests, eight workers take 44–48s, twelve 41–43s,
sixteen 47–48s (the Rakefile has the runs): past eight the browsers contend for
the machine, so going wider buys little or nothing and still loses a test to
timing now and then. Eight is also all the 8-core Mac has. For the same reason
CI does not run workers inside a runner; it uses `rake test:shard`
(`SHARD_INDEX`/`SHARD_COUNT`) to give each slice a runner of its own.

A single-file run skips the browser warm-up that CI and `test:parallel` still
do at the end of `test/test_helper.rb` — about 1s of a 6s run. If the *first*
browser test of such a run fails for no visible reason, that is the cold start
the warm-up exists to absorb: rerun with `CI=1` to put it back.

No Ruby or Chrome on the machine? `scripts/test-in-docker.sh` runs any of the
above in a container built from `test/Dockerfile`, on the same Ruby as CI:
```bash
scripts/test-in-docker.sh                              # the whole suite
scripts/test-in-docker.sh ruby -Itest test/data_test.rb  # one file
CPUS=4 scripts/test-in-docker.sh rake test             # mimic a CI runner
scripts/test-in-docker.sh --stop                       # drop every test container
```
Commands go into a container that stays up between runs, one per checkout; the
script header says why and what it costs. `--stop` drops them all, including
ones left behind by worktrees that no longer exist.

A new browser test is not done when it passes. Run it **at least
five times** — and once through the whole suite, where eight workers contend —
before believing it. One green run is the single most common way a flake reaches
`main` from here, because the run that proves the feature is also the run that
is trusted.

Two that got through on one green run, both worth recognising again:

- A test asserted on an element Alpine had not revealed yet. Alpine hides with
  `x-show` immediately but *reveals* from a `setTimeout` of its own, and inside
  `with_clock_control` that timer is virtual time like any other — so with the
  clock parked the element stayed `display: none` while Capybara waited on the
  wall clock. It passed whenever the CDP pause command landed late enough for
  the 0ms timer to slip through, which on an idle machine is most of the time.
  `advance_clock` after the click is the fix; `advance_clock(1)` is not enough,
  the helper's own tolerance satisfies it before the budget lands. Alpine's
  `$nextTick` resolves from a `setTimeout` too, so the same goes for anything
  the app does after one.
- A test planted a `localStorage` session and read it back three interactions
  later. `visit` returns at the load event, but the page keeps initialising —
  and half a second in, supabase-js claimed its key and deleted a session it
  did not recognise. Comfortably inside the window locally, outside it on a
  loaded shard. Anything the app writes on its own is a clock the test is
  racing: block it (`test_helper.rb` blocks esm.sh for exactly this) or wait
  for the state you need rather than assuming `visit` means "settled".

Both passed alone and failed under load, which is the signature: if a test only
ever fails on CI, suspect a race with something the page does after `visit`,
not the runner being slow.

A browser test also fails on any JavaScript error its pages threw and nothing
caught — the `uncaught` and `unhandled rejection` entries of the app's own
error log (`public/js/errorLog.js`), read in `after_teardown`. A thrown error
reaches no assertion by itself: an empty list reads the same as one never
drawn. A test that throws on purpose names what it allows with
`allow_page_errors(/…/)`.

PR titles and descriptions must be in English.

## Branch previews

Every pull request is deployed at
`https://arabesque.app/previews/<branch-slug>/library.html` (slug: the branch
name with anything but letters, digits and `-` turned into `-`), refreshed on
each push and removed when the PR closes; `.github/workflows/preview.yml`
posts the link as a sticky comment. Production and previews are both served
from the `gh-pages` branch — `deploy-pages.yml` publishes `public/` at its
root, previews go under `previews/`, and `preview-cleanup.yml` removes a
preview when its PR closes.

**Every workflow that writes to `gh-pages` joins the concurrency group
`gh-pages` with `queue: max`** (so `cancel-in-progress: false`). Without the
queue, GitHub keeps one run waiting per group and cancels it, silently, when
another arrives: a merge starts the deploy and the preview's cleanup in the
same second, and the deploy was the one lost — twice on 2026-09-30, a fix
staying offline until the next merge. The queue also keeps the writes one at
a time, which peaceiris needs (it does not retry a rejected push). GitHub
orders the queue only on a best-effort basis, so the deploy publishes the
head of main when it runs, never the commit of its event, and it goes green
only once `arabesque.app/.deploy-sha` says that commit is online. A preview is on the same origin as
production, so it reads and writes the same IndexedDB and localStorage: runs
played on a preview land in the real practice journal. A preview that raises
`DB_VERSION` upgrades that database for production too, which opens it as it
stands rather than refusing it (`openAsItStands` in `public/js/storage.js`):
a version may only ever add stores.

Previews run without the offline cache. `swRegister.js` registers no worker
under `previews/`, production's worker leaves them to the network, and a worker
a preview registered before that unregisters itself on its next update
(`public/sw.js` says why). So a change to the worker is tried locally, as
"New HTML pages" below describes, not on its preview.

A preview is also played **inside the iOS app**, where the MIDI keyboard works
(Safari on the iPad has no Web MIDI): the ⚙️ menu lists the open previews and
opens the page you are on in the one tapped, and a preview's pages carry a strip
back to the same page in production (`public/js/previews.js`). The list shows on
a device once the version line at the bottom of the support page has been tapped
five times (five more hide it again), and always on a preview. It reads
`previews/index.json`, which `scripts/preview-index.sh` rebuilds from the open
pull requests and the preview directories on `gh-pages` each time `preview.yml`
or `preview-cleanup.yml` writes there. A page of a preview that is gone —
its PR merged under a player still on it — lands on production's same page
(`public/404.html`). The test server serves the previews listed in
`test/fixtures/previews-index.json` the same way (`app.rb`).

## Library

After adding or removing a score (editing `public/data/scores.json`
and the file in `public/scores/`), regenerate the fingerprints so the score is
findable by playing its opening notes on the MIDI keyboard, and record its bar
count (a score removed takes `--accept <file>`, see below):
```bash
node scripts/generate-fingerprints.mjs
node scripts/bar-counts.mjs
```
`public/data/fingerprints.json` must stay in sync with the catalog: one
fingerprint per score file, including each part of a collection.
`test/js/fingerprints.test.js` fails when it is not what the generator makes
of the scores as they are, and the generator writes nothing when a score cannot
be read or opens with fewer notes than the library needs to find it.

The catalog names a listed piece everywhere, the head of the sheet included:
the score page puts the entry's title and short composer, and its optional
`subtitle` and `arranger` (drawn "Arr. …" at the top left), over whatever the
file says of itself (`nameSheet` in `public/js/musicxml.js`). So a file's own
header never shows, and a correction goes in `scores.json`, not in the file.

Correcting a score in place — a wrong trill, a measure re-engraved — does reach
devices that already opened the piece: the service worker serves `/scores/` from
the cache and refreshes behind the answer, so the fix lands on the opening after
the one that fetched it (`public/sw.js`). Nothing to bump, no filename to
change. What does **not** follow the correction is everything keyed to the old
notation — fingerings by `m<bar>:staff:voice:noteIndex`, practice aggregates by
`sourceMeasureIndex`, both counting bars by position. Adding, removing or
renumbering a measure silently re-points both, locally and in Supabase. Fixing
an accidental is free; changing the measure count is not.

The one exception is splitting a bar so a system can break inside it: write the
second half as `<measure number="N" implicit="yes">`, N being the bar it
completes, and both halves stay one bar — same index, note count running on —
so nothing re-points (`barCounter` in `public/js/fingeringKeys.js`).

`test/js/barCounts.test.js` holds every score to the bar count recorded in
`test/js/bar-counts.json`, counted that same way. `node scripts/bar-counts.mjs`
records a new score, and refuses a recorded one whose count changed or whose
file was renamed or removed — practice history is filed by file name — unless
it is named with `--accept <file>`: the moment to weigh what the change
re-points, not a formality to get the test green.

A catalog entry with `parts: [{title, file}]` instead of `file` is a
**collection** (e.g. the Hanon exercises): one library row, a part navigator on
the score page, and practice data, fingerings and fingerprints kept per part
file. The Hanon files were produced by `scripts/split_hanon.rb` from the
combined MuseScore export.

### Promoting a player's fingerings into a score

A player who worked a piece out with their teacher has a year of fingerings in
their own IndexedDB and no way to give them to the next person who opens the
same score. `scripts/import-fingerings.mjs` writes them into the file in
`public/scores/`:

```bash
node scripts/import-fingerings.mjs --player <email> --dry-run     # a signed-in player's, from Supabase
node scripts/import-fingerings.mjs backup.json --dry-run          # or from an export
node scripts/import-fingerings.mjs --player <email> --score Canon_in_D --dry-run  # narrow to some scores
node scripts/import-fingerings.mjs --player <email> --score Canon_in_D            # write it
```

`--player` reads the fingerings Supabase keeps for a signed-in player
(`--profile` for another of their profiles), with the token
`scripts/lib/supabase.mjs` uses. `backup.json` is what the app's own
**Exporter sauvegarde** button (data page) writes, for a player who never
signed in — its `fingerings` array is the input, one record per score file,
collections included. A record still keyed the way fingerings were before
#350 is converted as the app converts it; the script header has the rest of
the reasoning.

Always start with `--dry-run`, and always look at the result on the branch
preview before merging: a key names a note by its position in the engraving, so
a key from another edition of the same piece lands on the wrong note. Keys that
match nothing are reported rather than dropped, which is the signal. The script
is idempotent and writes nothing when a file comes out unchanged, so re-running
it is free; after it runs, nothing else has to be regenerated (fingerprints
depend on pitches, not on fingerings).

**A player's own fingering always wins over a shipped one** — `injectFingerings`
clears the note's fingerings before writing theirs — so publishing cannot
overwrite anybody's work. The one exception: a note where a player *cleared*
their fingering with the × stores nothing, so a fingering shipped there later
does appear for them.

### Notes on pieces (the About window)

A score file listed with `"about": "<slug>"` (an entry, or a part of a
collection) gets an **About** button on its score page: three tabs, the piece, its composer, how to practise it. The text is
Markdown under `public/data/about/` — `works/<slug>.md`, and
`composers/<slug>.md` named after the entry's `composer` (`composerSlug` in
`public/js/about.js`, whose header has the format). A bar link,
`[m. 28](#m28)` or `[m. 21–27](#m21-27)`, unfolds those bars drawn under its
sentence (`public/js/scoreExcerpt.js`).

A note is read as fact by a player, so it is written like one:

- **Check every claim** against a source and list the sources in the note's
  `# sources` section, which the page never shows. Practice advice is the
  mainstream teaching, not a personal reading.
- **Check every bar against the file**, not against a recording or another
  edition: links use the numbers the file gives its bars (a pickup is often
  0), and what the text says happens there must be what that file has. A
  link from the first full bar is drawn from the pickup before it, so a
  theme is heard from its upbeat without naming bar 0 (`drawExcerpt` in
  `public/js/scoreExcerpt.js`).
  `test/js/about.test.js` fails on a bar the score does not have or gives the
  same number to twice (the Gnossienne numbers all its bars 0), on a link one
  language has and the other lacks, and on a tab past its length cap. The
  band and the verdicts count bars from 1 by position instead, so on a score
  with a pickup bar the two are one apart.
- An arrangement or an easy version does not share the original's note: its
  bars are not the same bars.
- The French addresses the player as *vous*, as the rest of the app does:
  « Jouez chaque mesure plaquée », never « Joue ».

## Changelog in-app

The "Nouveautés" modal on the library page and the `CHANGELOG` file are two
views of the same entries. The bar is high: an entry must be worth the reader's
time. Add **real user-facing changes** — a new feature, a notable behaviour
change, a fix the player would have noticed. Do NOT add per-score notation
fixes, refactors, CI, lint, or purely technical changes. When in doubt, leave it
out.

Never edit `public/js/changelog.js` or `CHANGELOG` by hand. One
entry is **one new file** in `changelog.d/`, named `YYYY-MM-DD-a-short-slug.md`
for the day it is meant to ship, holding the item in both languages:

```markdown
# fr
Le décompte du mode strict se voit. Le bandeau affiche les temps de la mesure
de départ, celui en cours en évidence.

# en
The strict-mode count-in can be seen. The band shows the beats of the count-in
bar, the one sounding picked out.
```

That length is the point of the example, not an accident. An
entry is read in a modal, one of forty, by someone who wants to know what
changed — **a title sentence, then one or two sentences, and never more than
320 characters per section**. Cut the justification, the implementation, the
pixel counts, the second example, and every clause that says the title again in
other words. Over the limit means the entry is doing the work of a commit
message: keep the title and the one sentence a player would act on, and let the
rest live in the PR. `parseFragment` refuses a section over that limit and
`test/js/changelog.test.js` holds the published entries to the same bar, so it
fails the pull request rather than reaching the modal.

A file per change is a file git merges; a line at the top of those two files is
a conflict with every other PR open that day. Both sections are required — one
item per file is what keeps "same count, same order" true by construction — and
`test/js/changelog.test.js` fails on a fragment that is malformed or missing its
English half. Write the French once: `CHANGELOG` is rendered from it, opening
sentence bolded.

`scripts/changelog.mjs` does the rest. The Pages deploy and the branch previews
run `build`, which assembles the pending fragments into the file the app imports
on the checked-out copy, never committed back — entries reach production the
moment the PR merges, and a PR's own preview shows its entry in the modal (a
plain checkout does not: `PENDING` is empty there). `fold` is housekeeping, run
when `changelog.d/` gets long: it moves the fragments into `CHANGELOG` and
`changelog.js` and deletes them.

The date in the file name is the day the entry is published, which is normally
the day it is written. If the branch then sits for days, `git mv` the fragment
to the ship date — an entry landing under a date already shown gets no "new"
dot in the menu.

## User feedback

The app's Feedback button files into `public.feedback` on Supabase. The anon key
the frontend ships can only INSERT, so reading happens out of band — through the
Management API, with the token the Supabase CLI already keeps outside the repo:

```bash
node scripts/feedback.mjs list          # what is still to deal with
node scripts/feedback.mjs shot <id>     # write its screenshot to a file
node scripts/feedback.mjs treat <id>    # mark one as dealt with
```

A report carries a picture of the screen behind the modal
(`public/js/screenshot.js`, opt-out in the form); `list` marks those with 📷 and
`shot` writes the image out. Neither `list` nor `show` ever prints the value
itself — a few hundred kB of base64 would bury the entry.

It also carries the JavaScript errors the app ran into in the hour before, if
any (`public/js/errorLog.js`): `list` marks those with ⚠ and their number,
`show` prints them with their stacks. An error the app catches and gets past
but wants to hear about goes through `recordError(error, where)` from the same
module, in place of the `console.error` — it logs it too.

The header of `scripts/feedback.mjs` has the rest (`show`, `untreat`, flags).
Each new feedback also emails ivan.schneider@hey.com, so there is nothing to poll.

`supabase/feedback.sql` is the canonical DDL — the project has no migration
system, so a schema change is applied by hand **and** written there.

## Reading a player's practice

Asked to look at a practice session ("regarde les données"), start from
`scripts/practice-report.mjs` rather than writing queries: it reads the session
records and the per-key note log (`session_notes`, `public/js/noteLog.js`) of a
signed-in player through the same Management API token, and reads the log
with `public/js/noteLogAnalysis.js`, which judges holes with the app's own
`steadiness.js` — a run of the C minor prelude comes out with the 73 holes the
app counted. Runs are cut from the log alone, though: a bar clicked or a hand
toggled leaves no trace there.

```bash
node scripts/practice-report.mjs sessions --score BWV_847 --days 7  # ids, modes, counts
node scripts/practice-report.mjs session <id>        # every bar or repetition: holes, wrong notes
node scripts/practice-report.mjs trend --score BWV_847               # last full runs, bar by bar
node scripts/practice-report.mjs losses --score BWV_847              # time each beat lost those runs, and what reinforcement offers now
node scripts/practice-report.mjs repeats --score BWV_847             # wrong notes made the same way again and again, and when last
node scripts/practice-report.mjs pace --score BWV_847 --runs 14      # each run's pace and what it cost, faster half against slower
node scripts/practice-report.mjs halves --score BWV_847              # the same notes the first time a bar plays them and the second
node scripts/practice-report.mjs progress --score BWV_847 --before 16 # each bar in the last runs against those before, and its drills
```

The player defaults to git's `user.email` (`--player`, `--profile` otherwise).
The module's header says how attacks and traversals are rebuilt from the log.
The log is the record and the analysis is recomputed from it, so a rule
belongs in the module, where the app will read it too, and the script only
prints. Extend them when an analysis needs something they do not give, so the
next one starts from there.

## Mic-mode captures

Mic mode is tuned against real takes, not guesses. `public/dev/mic-capture.html`
(on every preview at `previews/<slug>/dev/mic-capture.html`, and in the
previews section of the ⚙️ menu, which is how the iOS app reaches it) records,
on one clock, the microphone, the MIDI of a piano that sends it while it sounds
— a hybrid through its strings, muted or not, or its speakers; a digital one
through its speakers — and what mic mode heard live, into one WAV, labelled
with how the piano was sounding. Signed in, it lands in the private
`mic-captures` bucket (`supabase/mic-captures.sql`); otherwise it downloads,
except in the iOS app, which cannot download and so will not record signed
out. The app needs a build carrying `NSMicrophoneUsageDescription` for any of
it.

```bash
node scripts/mic-captures.mjs list          # takes in the bucket
node scripts/mic-captures.mjs get           # fetch the latest and score it
node scripts/mic-captures.mjs replay <wav>  # score a take on disk
node scripts/mic-captures.mjs harvest       # bring the recorded sessions home, out of the bucket
```

The replay runs the page's own listener and the page's own judgement of it, so a
change to either can be measured on every take before anyone plays again. It
always prints two figures together, for each is easy to improve at the other's
cost: the keys played that were found, and those announced that nobody played.
Nobody reads figures off a screen: a take carries what mic mode heard live and
what each block cost the device that made it, and `replay` prints both.

What listens is JIT-MPE, a small network that hears several keys at once:
`public/js/jitMpe.js` is a port of its inference with no dependency, held to the
original's answers by `test/js/jitMpe.test.js`, and runs in a worker
(`micWorker.js`). `public/models/jit-mpe/` holds its weights, and a README that
says what they were trained on, what they score and what must never enter their
training. Its files carry their version in their name, for the offline cache
keeps them across deploys: new weights are new file names.

The listener announces a key at two levels, and `createKeyboard`
(`public/js/micInput.js`) judges them by what the score is waiting for (`due`,
in `musicxml.js` and `strictPlaythrough.js`): a key owed now is taken as soon as
it is likely, and any other, a chord further on or a wrong note, only once it is
sure. In free play and training a chord further on heard whole takes the score
there, past the key the microphone missed (`hearNote` in `musicxml.js`).

Takes are short and made on purpose; what the network is to be trained on next
is hours of ordinary playing. A device ticked for it on the capture page
records the sessions played on its keyboard from the score page
(`public/js/sessionCapture.js`): microphone and MIDI, a minute at a time, each
a take in every way, into a `sessions/` folder of the player's. The project is
on Supabase's free plan — 1 GB of storage and a few GB of traffic a month, for
sign-in and sync too — and a minute is 5 MB, so one minute in three is sent,
fifteen a day at most, and the bucket refuses uploads once it holds 500 MB
(`supabase/mic-captures.sql`). `harvest` empties it of them into
`~/.local/share/arabesque/mic-captures/`, where `get` puts takes as well: run
it before working on the network, and within the week, or the recorder stops
at the bucket's limit. The recordings are of somebody's home: they stay
there, never in a checkout.

A minute in which the microphone does not hear the keys played — a hybrid in
its player's headphones — is worth nothing (`public/js/keysHeard.js`). Five of
those a day are sent all the same, each carrying what the rule made of it
(`keysHeard` in the file), and only then is the microphone left alone for the
rest of the page: the rule has been wrong on a piano that was sounding, and a
minute never sent leaves nothing to find out why from. No minute says how the
piano sounded: the player alternates without saying so and is not asked.
`replay` prints what the rule makes of any take, and how late the sound was.

## Supabase auth config

`supabase/auth.md` is the canonical record of how the sign-in email is sent and
what it says — the SMTP block, the code's length and lifetime, the rate limit,
and the template itself. **Never PATCH one of those settings by hand:** the
Management API groups them, and naming one member of a group silently clears the
rest. That is not theoretical — it wiped SMTP and put the magic link back into
production on 2026-09-08. Go through the applier, which only sends whole groups
and checks that nothing else moved:

```bash
node scripts/apply-auth-config.mjs          # show what differs, change nothing
node scripts/apply-auth-config.mjs --apply  # push supabase/auth.md
```

`test/js/authConfig.test.js` guards the file's invariants offline (no token, so
it runs in CI): the template carries a code and never a link, the settings table
names exactly what the applier sends, and the sender matches `feedback.sql`.
`auth.md` also lists the ways sign-in email has broken silently, cheapest to
check first.

## Playwright Browser Testing

Use the **Playwright CLI** (`@playwright/cli`, already a devDependency — binary at
`node_modules/.bin/playwright-cli`) rather than the MCP `browser_*` tools. Snapshots and
console logs are written to disk under `.playwright-cli/` instead of being streamed into
context (~4× fewer tokens), and the browser session persists between Bash commands.

Pass `-s=<session>` on every command, with a name of your own (your worktree's, for
instance): two conversations using the same name drive the same browser tab, and one's
`close` shuts the other's browser.

```bash
playwright-cli -s=<session> open http://localhost:4567/   # open + navigate
playwright-cli -s=<session> goto http://localhost:4567/score.html
playwright-cli -s=<session> snapshot                        # writes ref-annotated snapshot to disk
playwright-cli -s=<session> eval "() => document.title" --raw
playwright-cli -s=<session> click e15                       # interact via refs from the snapshot
playwright-cli -s=<session> close
```

`--raw` prints only the result value (no status banner). Run `playwright-cli --help` for the
full command list. Interactive exploration works the same way — `snapshot` to get element
refs, then `click`/`fill`/`eval` against them.

## App Store screenshots and review video

`scripts/demo/capture.sh` regenerates the whole screenshot set from real
simulators — run it after any UI change the listing shows. It seeds a practice
history and plays a piece through the mock MIDI input, on a throwaway copy of
`public/` — no demo hook ever ships.

The video App Review watches is not generated: Apple requires a **filmed** one,
showing a physical device and the MIDI keyboard pairing and playing together.
It is committed at `public/video/review-demo.mp4`, and the review notes in
`scripts/appstore/listing_fr.py` link to it — replacing that file replaces the
video. `scripts/demo/README.md` has what a re-film must show and how to
compress it.

The landing page's hero video (`public/video/hero.{fr,en}.mp4`) is built by
`landing-video/` — a HyperFrames composition over real app screenshots, seeded
from the practice history on Supabase (`npm run backup`). Its README has the
whole run; nothing it needs lives outside the repo except the Supabase token
and ffmpeg. `tmp/cap/`, if a checkout has one, is a superseded prototype.

`scripts/appstore/push_listing.py` writes the listing itself — description,
keywords, URLs, categories, age rating, screenshots — through the App Store
Connect API, from the copy in `scripts/appstore/listing_fr.py`. It never
submits for review unless given `--submit`, which is only ever passed on the
owner's word for that version, and App Privacy has no API and stays manual.

`scripts/appstore/testflight_invite.py <email>` invites a TestFlight tester,
making the external group, build attachment and beta review submission it needs
on the way; `--status` reports where the review is.
`scripts/appstore/downloads.py` counts the App Store downloads, day by day
(`--since`, `--by-country`). Credentials live outside the repo;
see `scripts/appstore/README.md`.

## New HTML pages

Every page carries `<meta name="app-version" content="dev" />` and loads
`<script type="module" src="js/version.js"></script>` ahead of its entry
script — that is how a page notices it was served with another deploy's
JavaScript and reloads itself once (`public/js/version.js` explains why).
`scripts/stamp-version.mjs` fails at deploy time if a page is missing either
marker, and `test/js/version.test.js` catches it earlier.

Ahead of even that, first among its scripts, every page loads
`<script type="module" src="js/errorLog.js"></script>`: the listeners that
keep the JavaScript errors a feedback report carries, which only see what is
thrown after they are installed. `test/js/errorLog.test.js` holds every page to
it.

A page of the app itself — not the landing, privacy or support pages — also
loads `<script type="module" src="js/swRegister.js"></script>`, which installs
the offline cache (`public/sw.js`), and carries the two install markers that
travel with it — a manifest without a worker is not installable:

```html
<link rel="manifest" href="manifest.webmanifest" />
<meta name="theme-color" content="#f7f7f9" />
```

`test/js/swShell.test.js` asserts that the set of pages carrying the manifest is
exactly the set registering the worker, and that the theme colour matches the
manifest's. It lists every page as one of the app's or one of the others, so a
new page goes into one of its two lists. The precache list is generated from
`public/` by the same deploy step, so a new file is covered without being
listed anywhere; add a new top-level directory to `SHELL_SKIP` in
`scripts/stamp-version.mjs` if it must stay out.

The stamp also puts `?v=<version>` on the URL of the app's own scripts and
stylesheet, `js/version.js` excepted, wherever a page or a module names them
(`withVersionedUrls` in `scripts/stamp-version.mjs` says why). A module is only
ever imported by a relative path, statically or with `import()`:
`test/js/stampVersion.test.js` fails on a reference the stamp would miss, which
would load that module twice.

Neither mechanism runs from a checkout: both sides say `dev` there, so the
version check never fires and the worker is never registered. To exercise the
worker, stamp a version in (`node scripts/stamp-version.mjs testsha`), serve
`public/` over HTTPS or localhost, and put it back with
`node scripts/stamp-version.mjs dev` — the manifest is deliberately not
committed.

## Code Style

- Focus on writing DRY code
- `public/styles.css` is the whole stylesheet, in three layers: design tokens,
  a base layer (reset, typography, container, buttons, form controls — what
  Pico CSS used to supply), then the application's own `.pt-*` components.
  Reach for an existing token or component before adding CSS, and put anything
  generic enough to be reused in the base layer rather than in a page rule.
  The components layer opens on the pieces several pages share — a small
  bordered control in a row of others is a `.pt-chip` — and each page's own
  rules follow under its banner. A font size is one of the `--pt-font-size-*`
  steps, never a new rem.
- Never size a page or a full-screen box with `100vh`, `100dvh`, `svh` or
  `lvh`, nor anything computed from them: in the app installed on Android,
  Chrome counts the status bar in all of them, so the page runs 58–72px past
  the screen and scrolls. Take the height from percentages — `height: 100%`
  down from `<html>`, as the library does (`.pt-app-shell`), or, on a fixed
  box or a dialog, a percentage of the viewport it is laid out in.
