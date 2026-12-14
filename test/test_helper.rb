require 'json'
require 'time'
require 'capybara'
require 'capybara/dsl'
require 'capybara/minitest'
require 'minitest/autorun'
require 'rack'
require 'capybara/cuprite'
require 'logger'
require_relative '../app'

Capybara.app = App

# Configure download directory for tests
DOWNLOAD_DIR = Dir.mktmpdir

# A constant a module of public/js defines, as its source writes it: a test
# that has to agree with the app on a value reads it from there, where a copy
# would go on passing after the app's had changed. The literal comes as
# written — a string with its quotes, to go into a page's script as it is; a
# number for Integer().
def js_constant(file, name)
  File.read(File.expand_path("../public/js/#{file}", __dir__))[/^(?:export )?const #{name} = (.+)$/, 1] or
    raise "#{name} not found in public/js/#{file}"
end

# The main profile's database, under the name the app gives it (storage.js).
# Opened below without a version: the app's own open sets it, and a version
# written here would break at the app's next upgrade — or, opened before the
# app, create the database at that version with none of its stores.
DB_NAME = js_constant('storage.js', 'DB_BASE_NAME')

Capybara.register_driver(:cuprite) do |app|
  Capybara::Cuprite::Driver.new(
    app,
    headless: !ENV['DISABLE_HEADLESS'],
    logger: StringIO.new,
    # Force French so the app's language auto-detection (navigator.language)
    # resolves to 'fr' — the UI assertions in these tests are in French.
    browser_options: { 'disable-gpu' => nil, 'lang' => 'fr-FR', 'accept-lang' => 'fr-FR' },
    save_path: DOWNLOAD_DIR,
    # Spawning Chrome, not running a test: the 10s default failed on cold CI
    # runners, and 30s still does — "Browser did not produce websocket url
    # within 30 seconds" took a shard down on main twice in a day, and it also
    # shows up locally when eight workers start their browsers at once. This is
    # a ceiling on how long we wait for a process to exist, so raising it costs
    # nothing when the machine is healthy and buys a green run when it isn't.
    process_timeout: 60,
    # How long one CDP command may take — a different clock from both
    # process_timeout (waiting for Chrome to exist) and default_max_wait_time
    # (Capybara re-querying until a selector matches). Ferrum defaults it to
    # **5 seconds**, and `visit` is one such command: it waits for the page to
    # load. score.html pulls 1.8 MB of vendored JS, OSMD alone being 1.3 MB, and
    # a shared CI runner does not always parse and render that inside 5s — which
    # surfaces as `Ferrum::TimeoutError: Timed out waiting for response`, a
    # failure with no test assertion anywhere near it. Locally the same render
    # settles in ~0.6s, so 30 is out of reach of a healthy machine and never
    # paid: like the ceilings above, it only bounds how long we are willing to
    # wait, not how long we do.
    timeout: 30
  )
end
Capybara.default_driver = :cuprite
# Cold-start OSMD renders are borderline on slower CI runners (the default 2s
# was already raised to 5s, then to 10s); a cold render still overran 10s on a
# shared runner — "expected to find css svg g.vf-stavenote 4 times but there
# were no matches" — so give selector waits more headroom again. A passing
# assertion returns as soon as it matches, so this costs nothing when green.
Capybara.default_max_wait_time = 20
Capybara.enable_aria_label = true

# Clean up download directory at exit
at_exit { FileUtils.rm_rf(DOWNLOAD_DIR) }

class CapybaraTestBase < Minitest::Test
  include Capybara::DSL
  include Capybara::Minitest::Assertions

  IPAD = [1024, 748].freeze # held sideways

  # esm.sh is the one host the app fetches code from at runtime —
  # @supabase/supabase-js (supabaseClient.js) and @tonejs/piano (playback.js).
  # No browser test wants either: what they assert is the app's own behaviour,
  # and reaching a CDN only lends the suite that CDN's latency and uptime.
  #
  # It is not only slowness. Loading @supabase/supabase-js has a side effect on
  # the page — the client claims its storage key and drops any session it does
  # not recognise. FeedbackFormTest writes a session by hand (no refresh_token,
  # no expires_at: a page reading the address out of it needs neither), and
  # supabase-js binned it about half a second into the page, taking the test's
  # first assertion down whenever a shard needed longer than that to click
  # through the settings menu. The sync that fetches the client is one library.js
  # starts after the load event, so `visit` cannot wait for it and no ordering
  # inside the test can avoid it.
  #
  # Blocked in the browser rather than intercepted in Ruby: setBlockedURLs costs
  # nothing per request, where Ferrum's url_blacklist would put a CDP round-trip
  # in front of every one of score.html's vendored files.
  #
  # The block is per browser page, not per browser: a window opened later
  # (visit_with_real_clock) has a CDP session of its own and starts unblocked,
  # so it has to ask for the block again.
  def self.block_cdn(session, *also)
    session.driver.browser.page.command('Network.setBlockedURLs', urls: ['https://esm.sh/*', *also])
  end

  # What every page a test opens needs: that block, and the test-env cookie,
  # which switches midi.js to the mock MIDI input play_note speaks to (and
  # keeps the sampled piano from loading). The warm-up below goes through it
  # too, so it takes the path every test takes.
  def self.prepare(session)
    session.driver.set_cookie('test-env', 'true')
    block_cdn(session)
  end

  # before_setup and after_teardown, not setup and teardown: a test file writes
  # its own setup and teardown, and one that forgot super would drop these.
  def before_setup
    super
    CapybaraTestBase.prepare(page)
  end

  # The session is reset whatever the test did to it — its window size, its
  # emulated media, the clock it drove, the scripts it planted — so nothing
  # rides along into the next test of the worker. So are the downloads, whose
  # names can overlap from one test to the next.
  #
  # And the test fails on a JavaScript error no page caught, whatever it was
  # asserting: nothing else would notice one. A thrown error reaches no
  # assertion — a list the page drew empty reads the same as a list it never
  # drew — and it is how a refactor left the tempo trainer's run lines blank
  # while every test passed. The app's own log (errorLog.js) has them, from
  # every page of the test, kept from before any other script runs.
  def after_teardown
    uncaught = uncaught_page_errors
    Capybara.reset_sessions!
    FileUtils.rm_f(Dir.glob(File.join(DOWNLOAD_DIR, '*')))
    super
    flunk "The page threw, and nothing caught it:\n#{uncaught.join("\n")}" if uncaught.any?
  end

  # Errors a test causes on purpose, by message: the check above passes them.
  def allow_page_errors(*patterns)
    (@allowed_page_errors ||= []).concat(patterns)
  end

  # What the pages of this test threw and nobody caught — errorLog.js's
  # 'uncaught' and 'unhandled rejection' entries — but those the test allows.
  # Nothing to read on a page that never loaded the app, or a session already
  # gone with a failure of its own: the failure says more than this would.
  def uncaught_page_errors
    entries = page.evaluate_script(<<~JS)
      (() => {
        try {
          return JSON.parse(sessionStorage.getItem(#{js_constant('errorLog.js', 'RECENT_ERRORS_KEY')}) ?? '[]')
        } catch {
          return []
        }
      })()
    JS
    entries
      .select { |entry| ['uncaught', 'unhandled rejection'].include?(entry['where']) }
      .map { |entry| [entry['message'], *entry['stack']].compact.first(3).join("\n    ") }
      .reject { |message| (@allowed_page_errors || []).any? { |pattern| pattern.match?(message) } }
  rescue StandardError
    []
  end

  # Poll until the block returns something truthy, and return it — or fail
  # saying what was waited for, which is what tells a flake from a regression.
  # For what no Capybara assertion can see: a file, the page's storage, its
  # clock. (wait_for_records keeps a loop of its own, for its count.)
  def wait_until(what, timeout: Capybara.default_max_wait_time, interval: 0.05)
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + timeout
    loop do
      result = yield
      return result if result
      flunk "Still waiting for #{what} after #{timeout}s" if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline

      sleep interval
    end
  end

  # The settings popover, shared by every page that mounts the header menu.
  def open_menu
    find('.pt-changelog-btn').click
    assert_selector '.pt-popover', visible: true
  end

  # Empty a filled field from the keyboard, for the tests that need the page to
  # react to the clearing the way it reacts to a player — Capybara's `fill_in`
  # with an empty string sets the value from the driver, which leaves x-model
  # none the wiser.
  #
  # One backspace per character, and not the obvious select-all-then-delete,
  # because no select-all chord survives the trip through the driver on both
  # platforms. ctrl+A is select-all on Linux but the readline "go to start of
  # line" on macOS, where it selects nothing and the backspace after it eats a
  # single character — a green CI and a field left holding all but its last
  # letter on the machine the test was written on. Reaching for ⌘ instead does
  # not save it: select-all on macOS is a browser-level command, not something
  # the page performs, so a ⌘A synthesised through CDP selects nothing either
  # and truncates by one just the same (⌘⇧← likewise). Counting characters is
  # dull and works everywhere; please leave it dull.
  def clear_field(locator)
    field = find_field(locator)
    field.send_keys(:end, *([:backspace] * field.value.length))
  end

  # Nothing in the suite may reach the real feedback table, so that one POST is
  # answered locally and its body kept for the assertions. Every other request
  # the page makes goes through untouched.
  CAPTURE_SUBMISSIONS = <<~JS.freeze
    window.__sent = []
    const realFetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = String(input?.url ?? input)
      if (!url.includes('/rest/v1/feedback')) return realFetch(input, init)
      window.__sent.push(JSON.parse(init.body))
      return Promise.resolve({ ok: true, status: 201, text: () => Promise.resolve('') })
    }
  JS

  def capture_submissions
    page.execute_script(CAPTURE_SUBMISSIONS)
  end

  # Returns once the form has stopped moving, which is not when it opens. The
  # picture of the screen (screenshot.js) is taken after the dialog is up and
  # lands above Envoyer as a preview some 200px tall. Landing between the moment
  # the driver measures the button and the moment it presses there, it moves the
  # button out from under the press: the click goes to the preview, nothing is
  # sent, and the test times out on "Merci" with the form still open. That
  # happened on loaded full-suite runs; holding the screenshot module's download
  # back 110ms reproduces it more often than not.
  #
  # Decoded, not merely present: the <img> gets its height a task after it is
  # inserted, and that is the move that matters.
  def open_feedback
    open_menu
    click_on 'Avis'
    assert_selector 'dialog[open] textarea'
    assert_selector('.pt-feedback-shot__preview') { |preview| preview[:naturalHeight].to_i.positive? }
  end

  def send_feedback(message)
    fill_in 'Message', with: message
    click_button 'Envoyer'
    assert_text 'Merci'
    # The footer button, not the header's ✕ — both are labelled "Fermer".
    find('dialog footer button', text: 'Fermer').click
  end

  # Through JSON: a bare null coming back from the driver is indistinguishable
  # from a key that was never there, and "nothing attached" is what some of
  # these assertions are about.
  def sent_reports
    JSON.parse(page.evaluate_script('JSON.stringify(window.__sent)'))
  end

  # The file the page has downloaded under a name matching `pattern`.
  def wait_for_download(pattern)
    wait_until("a download matching #{pattern}") { Dir.glob(File.join(DOWNLOAD_DIR, pattern)).first }
  end

  # Block until the app has created its IndexedDB store, so seeding scripts
  # don't race the page: a transaction on a store the app has not created yet
  # fails.
  def wait_for_store(store)
    # `databases()` is used rather than open(): probing with open() would
    # itself create the database, empty, ahead of the app's own open.
    wait_until("the app to create its '#{store}' store") do
      page.evaluate_async_script(<<~JS, store)
        const [store, done] = [arguments[0], arguments[arguments.length - 1]];
        indexedDB.databases().then((dbs) => {
          if (!dbs.some((d) => d.name === #{DB_NAME})) return done(false);
          const request = indexedDB.open(#{DB_NAME});
          request.onerror = () => done(false);
          request.onsuccess = () => {
            const present = request.result.objectStoreNames.contains(store);
            request.result.close();
            done(present);
          };
        });
      JS
    end
  end

  # Drive the page's clock by hand instead of waiting on the wall clock.
  #
  # Chrome's virtual time makes `performance.now()`, `Date.now()` and every
  # timer advance on command. The strict-playthrough engine schedules its whole
  # run with setTimeout and matches input against `performance.now()`, so a test
  # that steps the clock exercises exactly the same millisecond arithmetic as
  # one that sleeps — the count-in, the ±450ms tolerance window and the note
  # spacing all keep their real values. What disappears is only the waiting.
  #
  # It also removes the load-sensitivity: a note dispatched while the clock is
  # parked lands on an exact virtual instant, where a `sleep 2` lands wherever a
  # loaded CI runner happens to schedule it.
  def with_clock_control
    cdp = page.driver.browser.page
    # `pause` parks virtual time; every later advance is explicit. Timers keep
    # firing in order, they just wait for a budget to be granted.
    #
    # Interactions inside the block must use trigger_click_on, never click_on.
    cdp.command('Emulation.setVirtualTimePolicy', policy: 'pause')
    yield
  ensure
    # Let the page's own timers fire again, so teardown and any later
    # interaction on it behave normally. This is NOT the wall clock: see
    # visit_with_real_clock for what `advance` actually does and what it costs.
    cdp&.command('Emulation.setVirtualTimePolicy', policy: 'advance')
  end

  # Carry on the test on a page whose clock has never been driven.
  #
  # Chrome cannot turn virtual time back off, and `advance` is not "real time"
  # — it means "when the page runs out of immediate work, jump the clock to the
  # next pending timer". So once with_clock_control has returned, the page's
  # clock runs away as fast as the CPU can spin timers, and it keeps running
  # away across `visit`, since virtual time belongs to the renderer rather than
  # to the document. Measured on library.html, whose day-rollover poll is armed
  # for every virtual minute: 4 days ahead of the wall clock by the time
  # `visit` returned, 38 days a real second later.
  #
  # Anything the page then reads out of `new Date()` is fiction. The practice
  # journal lays out the last fourteen days from it, so a run recorded seconds
  # earlier fell off the far end of its own window and every day read "Aucune
  # pratique" — on the slow runs of a loaded suite, where the drift had longer
  # to accumulate before the page read the date.
  #
  # A window is a renderer of its own, and virtual time is only ever enabled on
  # the one that asked for it. This one shares the browser context, so the
  # origin's cookies and IndexedDB — the practice data the test just recorded —
  # come with it. The driven page is closed rather than left behind: its timers
  # spin at the speed of the CPU for as long as it exists, and the suite runs
  # eight of these at once.
  def visit_with_real_clock(path)
    driven = page.current_window
    page.switch_to_window(page.open_new_window)
    driven.close
    CapybaraTestBase.block_cdn(page)
    visit path
  end

  # Leave every IndexedDB open request unanswered on the page visited next, the
  # way a machine under load can for seconds at a time and an unavailable
  # IndexedDB does for good.
  #
  # Not Ferrum's evaluate_on_new_document: that keeps its scripts on the
  # browser, so every later page in the worker process would inherit the stall.
  # A page-level script dies with the page teardown in reset_sessions!.
  def stall_indexeddb
    page.driver.browser.page.command(
      'Page.addScriptToEvaluateOnNewDocument',
      source: 'indexedDB.open = () => ({})'
    )
  end

  # Keep hold of every IndexedDB connection the page visited next opens, for
  # lose_indexeddb_connections to close from under it. A page-level script,
  # like stall_indexeddb's and for the same reason.
  def track_indexeddb_connections
    page.driver.browser.page.command('Page.addScriptToEvaluateOnNewDocument', source: <<~JS)
      window.__idbConnections = []
      const open = IDBFactory.prototype.open
      IDBFactory.prototype.open = function (...args) {
        const request = open.apply(this, args)
        request.addEventListener('success', () => window.__idbConnections.push(request.result))
        return request
      }
    JS
  end

  # What WebKit does to a page whose app sat in the background long enough
  # (see withDb in storage.js): its next transaction throws "The database
  # connection is closing".
  def lose_indexeddb_connections
    page.execute_script('window.__idbConnections.forEach((db) => db.close())')
  end

  # Click a button by its label without going through the browser's real input
  # pipeline.
  #
  # Required inside with_clock_control, and the reason is worth stating: Chrome
  # only answers Input.dispatchMouseEvent once the renderer has produced a
  # frame, and parked virtual time produces none. A real click there therefore
  # waits on a frame that cannot arrive until the clock moves — which is the
  # very thing the click was going to start. It resolves only if a frame
  # happened to already be in flight, so it passes on an idle machine and hangs
  # on a loaded one, surfacing as `Ferrum::TimeoutError` with no assertion
  # anywhere near it.
  #
  # Dispatching the DOM event directly sidesteps the pipeline and spends no
  # virtual time, so the timing the block exists to control is untouched.
  # click_measure below already clicks this way.
  def trigger_click_on(label)
    find_button(label).trigger('click')
  end

  # ▶ Écouter, then ⏸ straight away: the piece held at its first bar with no
  # timer left pending, so nothing asserted afterwards can race it running out.
  # The block, if given, runs while it plays.
  #
  # The clock is parked for the one stretch where the piece could run out from
  # under the test. Alpine puts an x-show element back on screen from a
  # setTimeout of its own — hiding is immediate, showing is deferred a tick —
  # and resolves $nextTick from one too.
  # That tick is virtual time like any other, so a parked clock would leave the
  # playback band, and the ⏸ in it, at display:none however long Capybara waits
  # on the wall clock. 50ms lets it through, and is far short of the first bar.
  def listen_then_pause
    with_clock_control do
      trigger_click_on('Écouter')
      advance_clock(50)
      yield if block_given?
      trigger_click_on('Pause')
    end
    assert_text 'En pause à la mesure 1'
  end

  # Advance the parked clock by `ms` of virtual time and block until the page
  # has actually consumed it. Chrome burns the budget as fast as the CPU
  # allows, so this returns in a few real milliseconds.
  def advance_clock(ms)
    cdp = page.driver.browser.page
    target = page.evaluate_script('performance.now()') + ms
    # Chrome pauses virtual time again once the budget is spent.
    cdp.command('Emulation.setVirtualTimePolicy', policy: 'advance', budget: ms)
    wait_until("the page's clock to move #{ms}ms", timeout: 10, interval: 0.01) do
      page.evaluate_script('performance.now()') >= target - 1
    end
  end

  # The score's last note, and what it lit. A beat (200ms) after it the sheet
  # is cleared for the next run, whether or not the run was finished — a window
  # a loaded runner's polling can miss altogether. Played and asserted on
  # inside the block, with that clearing held off until the block is done.
  # (Free play only, where the clearing is the one timer the engine arms.)
  def on_the_last_note(&block)
    with_timers_held(&block)
  end

  # Hold every timer the page arms inside the block, and fire them all on the
  # way out — so a test can *choose* the order of two things the page leaves
  # unordered instead of racing them.
  #
  # with_clock_control cannot do this job. Parking virtual time parks the page's
  # IndexedDB work along with it, so anything that has to read or write the
  # practice journal in the meantime — entering reinforcement does both — never
  # gets there. Here real time runs on untouched and only setTimeout is
  # deferred, which is all these orderings ever hang on.
  #
  # A held timer the page then cancels is dropped rather than fired: cancelling
  # deferred work is exactly what several of these orderings turn on, and a
  # harness that fired it anyway would report the bug it was written to rule out.
  # So the ids handed back are real ones and clearTimeout is held with them.
  #
  # setTimeout is restored before the queue is drained, so a callback that arms
  # another timer gets the real one rather than piling back onto the queue being
  # walked.
  def with_timers_held
    page.execute_script(<<~JS)
      window.__heldTimers = new Map()
      // Bound: called off a plain object, the natives throw "Illegal invocation".
      window.__realTimers = {
        set: window.setTimeout.bind(window),
        clear: window.clearTimeout.bind(window),
      }
      // Far above anything Chrome has handed out, so a timer armed before the
      // block and cancelled inside it falls through to the real clearTimeout
      // instead of matching one of these by accident.
      let nextId = 1e6
      window.setTimeout = (fn, _ms, ...args) => {
        window.__heldTimers.set(++nextId, () => fn(...args))
        return nextId
      }
      window.clearTimeout = (id) => {
        if (!window.__heldTimers.delete(id)) window.__realTimers.clear(id)
      }
    JS
    yield
  ensure
    page.execute_script(<<~JS)
      window.setTimeout = window.__realTimers.set
      window.clearTimeout = window.__realTimers.clear
      for (const fire of window.__heldTimers.values()) fire()
      window.__heldTimers.clear()
    JS
  end

  # Write records into an IndexedDB store and block until the transaction has
  # actually committed.
  #
  # A put() request resolves well before the transaction it belongs to, so a
  # test that fires the puts and then sleeps is betting on a fixed delay. The
  # bet pays while the page is idle and loses on a loaded machine — or as soon
  # as the suite is split and each process gets a fraction of the cores.
  # `oncomplete` is the only signal that says the data is durable and will be
  # there for the next page load.
  def seed_store(store, records)
    wait_for_store(store)
    committed = page.evaluate_async_script(<<~JS, store, records)
      const [store, records, done] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
      const request = indexedDB.open(#{DB_NAME});
      request.onerror = () => done(false);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(store, 'readwrite');
        tx.oncomplete = () => { db.close(); done(true); };
        tx.onabort = tx.onerror = () => { db.close(); done(false); };
        const objectStore = tx.objectStore(store);
        for (const record of records) objectStore.put(record);
      };
    JS
    assert committed, "seeding the '#{store}' store did not commit"
  end

  # Aggregate rows as the current build writes them. A row stamped with other
  # rules, or with none, is replayed from the sessions on the next page load
  # (AGGREGATES_VERSION in aggregates.js) — and a row planted with no
  # sessions behind it is replayed into nothing.
  def seed_aggregates(rows)
    version = Integer(js_constant('aggregates.js', 'AGGREGATES_VERSION'))
    seed_store('aggregates', rows.map { |row| { rulesVersion: version }.merge(row) })
  end

  # Opens the score's history, on one of its tabs when named by its label: it
  # opens on « À travailler », and what another tab holds is not on the page
  # until that tab is shown. `from` is where the Historique button is, for the
  # one a result modal has.
  def open_history(tab = nil, from: nil)
    from ? within(from) { click_on 'Historique' } : click_on('Historique')
    show_history_tab(tab) if tab
  end

  def show_history_tab(label)
    find('#scoreHistoryModal [data-history-tab]', text: label).click
  end

  # Noon UTC `days` days ago: that and the ten minutes after are the same day
  # in any time zone the browser may run in.
  def noon_days_ago(days)
    day = Time.now.utc - (days * 86_400)
    Time.utc(day.year, day.month, day.day, 12)
  end

  # A finished session of the two-measure fixture, played through in one
  # attempt. `holes` gives that attempt a judged pace, the way the engine
  # records one; without it the run predates steadiness. `extra` lands on the
  # session record as is.
  def session_record(id, mode, started_at, duration_ms, clean: true, wrong_notes: 0, holes: nil, **extra)
    completed_at = started_at + (duration_ms / 1000.0)
    attempt = { startedAt: started_at.iso8601(3), durationMs: duration_ms, wrongNotes: wrong_notes, clean: clean, hands: 'both' }
    attempt.merge!(entryRatio: 1, hesitations: holes) if holes
    {
      id: id,
      scoreId: '/test-fixtures/two-measures.xml',
      mode: mode,
      startedAt: started_at.iso8601(3),
      endedAt: completed_at.iso8601(3),
      playthroughStartedAt: started_at.iso8601(3),
      completedAt: completed_at.iso8601(3),
      totalMeasures: 2,
      measures: [{ sourceMeasureIndex: 0, attempts: [attempt] }],
      **extra
    }
  end

  # Block until an IndexedDB store holds `count` records matching `where`, a JS
  # expression evaluated against each `record`.
  #
  # The app writes practice sessions asynchronously once a playthrough ends, so
  # a test that navigates away or starts a second playthrough right after the
  # completion modal appears can outrun the write. Waiting on the record itself
  # states what the test is actually waiting for, and takes exactly as long as
  # it needs to instead of a guessed half-second.
  def wait_for_records(store, where: 'true', count: 1)
    timeout = Capybara.default_max_wait_time
    deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + timeout
    loop do
      matching = count_records(store, where, deadline)
      return if matching && matching >= count

      if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        flunk "'#{store}' still held #{matching || 0} record(s) matching #{where.inspect} " \
              "after #{timeout}s, expected #{count}"
      end
      sleep 0.05
    end
  end

  # Polls rather than asserting once: the BPM field is debounced, so the value
  # lands in the app a moment after the last keystroke.
  def wait_for_stored_tempo(score_url, bpm, name: 'playbackBpm')
    key = "arabesque:#{name}:#{score_url}"
    wait_until("#{bpm} BPM stored under #{key}", timeout: 5) do
      page.evaluate_script("localStorage.getItem(#{key.inspect})") == bpm
    end
  end

  # The fingering record a score is stored under, and the keys it holds.
  def stored_fingering_keys(score_url)
    (stored_fingering_record(score_url)&.fetch('fingerings') || {}).keys.sort
  end

  def stored_fingering_record(score_url)
    page.evaluate_async_script(<<~JS, score_url)
      const [scoreUrl, done] = [arguments[0], arguments[arguments.length - 1]];
      const request = indexedDB.open(#{DB_NAME});
      request.onerror = () => done(null);
      request.onsuccess = () => {
        const db = request.result;
        // Opened ahead of the app: answer rather than throw, and let its upgrade through.
        if (!db.objectStoreNames.contains('fingerings')) { db.close(); return done(null); }
        const record = db.transaction('fingerings', 'readonly').objectStore('fingerings').get(scoreUrl);
        record.onerror = () => { db.close(); done(null); };
        record.onsuccess = () => { db.close(); done(record.result ?? null); };
      };
    JS
  end

  # Helper to simulate MIDI input events
  # Example: simulate_midi_input("ON C4") or simulate_midi_input("OFF C4")
  def simulate_midi_input(notation)
    send_midi(parse_midi_notation(notation))
  end

  # One raw MIDI message through the mock input, e.g. [176, 64, 127] for the
  # sustain pedal down.
  def send_midi(data)
    page.execute_script(<<~JS)
      window.dispatchEvent(new CustomEvent('mock-midi-input', { detail: { data: #{data.to_json} } }));
    JS
  end

  # Helper to play a single note (ON + OFF)
  def play_note(note)
    simulate_midi_input("ON #{note}")
    simulate_midi_input("OFF #{note}")
  end

  # Helper to play a sequence of notes.
  #
  # The gap between notes is deliberate rather than a wait for something to
  # settle: it is what makes these separate notes instead of a chord. Dispatch
  # them back to back and the engine sees one simultaneous group — which is
  # exactly what play_chord below does on purpose. The gap is wall-clock time,
  # so under with_clock_control there is none: the notes land on one virtual
  # instant unless the clock is advanced between them.
  def play_notes(notes)
    notes.each do |note|
      play_note(note)
      sleep 0.05
    end
  end

  # The beat after a score's last note, which takes the cursor back to the top.
  # A note played inside it lands on the run just over and is lost, so another
  # run waits for it. So does parking the clock: parked ahead of it, a 20 s
  # advance was seen not to reach the wait the keyboard counts from there.
  def assert_back_at_the_top
    assert_no_selector 'svg .vf-notehead.played-note'
  end

  # Attacks played one after the other on a driven clock (with_clock_control):
  # the first `first_after` ms on, each next one `gap` ms after it. An attack is
  # a note, or the notes of a chord, struck together.
  def play_evenly(attacks, first_after: 120, gap: 120)
    attacks.each_with_index do |attack, i|
      advance_clock(i.zero? ? first_after : gap)
      attack.is_a?(Array) ? play_chord(attack) : play_note(attack)
    end
  end

  # Dispatch a chord (all notes ON, then all OFF) in a single JS turn so the
  # engine sees them at virtually the same instant. Useful for strict-tempo
  # tests where consecutive simulate_midi_input round-trips would smear notes
  # across the timing window.
  def play_chord(notes)
    on_data = notes.map { |n| parse_midi_notation("ON #{n}") }
    off_data = notes.map { |n| parse_midi_notation("OFF #{n}") }
    page.execute_script(<<~JS)
      const events = #{(on_data + off_data).to_json};
      for (const data of events) {
        window.dispatchEvent(new CustomEvent('mock-midi-input', { detail: { data } }));
      }
    JS
  end

  # Replays a performance recorded off a real keyboard (test/fixtures/cassettes/)
  # through the mock MIDI input, at its recorded timing: messages that share a
  # timestamp go out in the same turn, which is what makes a chord a chord and a
  # held note held.
  def replay_cassette(name, wait_for_end: true)
    messages = JSON.parse(File.read(File.join(__dir__, 'fixtures', 'cassettes', "#{name}.json")))['data']
    page.execute_script(<<~JS, messages)
      const messages = arguments[0];
      window.__cassetteDone = false;
      (async () => {
        for (let i = 0; i < messages.length; i++) {
          const delay = i > 0 ? messages[i].timestamp - messages[i - 1].timestamp : 0;
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
          window.dispatchEvent(new CustomEvent('mock-midi-input', { detail: { data: messages[i].data } }));
        }
        window.__cassetteDone = true;
      })();
    JS
    return unless wait_for_end

    wait_until("the #{name} cassette to play out", interval: 0.02) { page.evaluate_script('window.__cassetteDone') }
  end

  # Records every change in the number of lit noteheads, from now until the page
  # navigates away. Assertions then run on the whole progression once the replay
  # is over, instead of trying to catch a transient state while it happens:
  # polling for "between 1 and 3 notes lit" is a race the test loses whenever a
  # repetition starts and finishes between two Capybara polls, which is exactly
  # what a loaded CI runner produces.
  def record_played_notes
    page.execute_script(<<~JS)
      window.__playedNotes = [];
      const sample = () => {
        const lit = document.querySelectorAll('svg .vf-notehead.played-note').length;
        const log = window.__playedNotes;
        if (log[log.length - 1] !== lit) log.push(lit);
      };
      sample();
      // Observe #score, not the SVG: OSMD replaces the whole SVG on a redraw,
      // which would strand an observer attached to it. Class changes are what
      // note highlighting does; childList catches the redraws themselves.
      new MutationObserver(sample).observe(document.getElementById('score'), {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    JS
  end

  # The recorded progression, with consecutive duplicates collapsed — e.g.
  # [0, 1, 2, 3, 4, 0, 1, ...] for a measure lit note by note, then reset.
  def played_notes_timeline
    page.evaluate_script('window.__playedNotes')
  end

  # Helper to load a score from test fixtures
  def load_score(filename, expected_notes)
    attach_score(filename)
    wait_for_score_render(expected_notes)
  end

  # two-measures.xml opened by URL, as a library score is: a score id to file
  # the journal, the stored tempo and the reinforcement suggestions under.
  def open_two_measures
    visit '/score.html?url=/test-fixtures/two-measures.xml'
    wait_for_score_render(2)
  end

  # The same score uploaded: no score id, so nothing is filed under one.
  def upload_two_measures
    visit '/score.html'
    load_score('two-measures.xml', 2)
  end

  # Training: free play's Boucle switch on, with no metronome.
  def enter_training_mode
    click_on 'Boucle'
    assert_training_mode_on
    assert_selector 'svg rect.measure-click-area.selected'
  end

  # The Boucle switch pressed: training entered by hand, or a reinforcement.
  def assert_training_mode_on
    assert_selector 'button[data-switch="loop"][aria-pressed="true"]'
  end

  def loop_on?
    page.has_selector?('button[data-switch="loop"][aria-pressed="true"]', wait: 0)
  end

  # 120 BPM → 2s count-in, ±150ms strict window, ±450ms off-tempo. The window
  # is an absolute constant, so the tempo is what every timing comment of a
  # strict run is expressed against.
  STRICT_BPM = 120
  # The count-in: one 4/4 bar.
  COUNT_IN_MS = 4 * 60_000 / STRICT_BPM
  QUAVER_MS = 60_000 / STRICT_BPM / 2
  # What a run takes past its last event: the event's off-tempo window (450ms)
  # and the engine's 300ms tail, with room to spare.
  END_OF_RUN_MS = 1000

  # Strict mode: free play's Métronome switch on.
  def start_strict_mode(bpm: STRICT_BPM)
    click_on 'Métronome'
    fill_in 'Tempo en BPM', with: bpm.to_s
  end

  # One run, from ▶ Démarrer to the result modal, on a clock the test drives.
  # The block is played once the count-in is over and the first note expected
  # (`expected` narrows that assertion), the clock parked on that instant so
  # what it plays lands dead centre of the window rather than wherever the
  # runner happened to schedule it; the end of the run is waited out here.
  def strict_run(expected: {})
    with_clock_control do
      trigger_click_on('Démarrer')
      advance_clock(COUNT_IN_MS)
      assert_selector 'svg .vf-notehead.expected-note', wait: 4, **expected
      yield
      advance_clock(END_OF_RUN_MS)
    end
    # Up once the run is filed with the others, which a parked clock holds
    # back: the run is over and judged by now.
    assert_text 'Joué en mode strict', wait: 4
  end

  # The gesture: Boucle on, then the first bar of the passage and its last.
  def pick_passage(first, last)
    arm_passage(first)
    click_measure(last)
  end

  # Its first half: Boucle on — it is already in training — and the first bar,
  # the band waiting for the last.
  def arm_passage(first)
    unless loop_on?
      click_on 'Boucle'
      assert_text 'Cliquez sur la première puis la dernière mesure du passage à travailler.'
    end
    click_measure(first)
    assert_text "Départ à la mesure #{first} — cliquez sur la dernière mesure du passage."
  end

  # At the end of a repetition the cursor moves a beat after the measure is
  # finished (the engine pauses so the dot can be seen filling), so the next
  # note has to wait for it — playing into a measure the cursor has not reached
  # yet would count as a wrong note. A step further into a passage is immediate.
  def wait_for_training_cursor(measure_number)
    assert_selector %(svg rect.measure-click-area.selected[data-measure-index="#{measure_number - 1}"])
  end

  # The fingering pad, open on `notehead`: an element, or its place among the
  # score's noteheads.
  def open_fingering_pad(notehead)
    notehead = all('svg .vf-notehead')[notehead] if notehead.is_a?(Integer)
    notehead.click
    assert_selector 'dialog#fingeringModal[open]'
  end

  # The notehead of the first beat of `staff` at `rank` in pitch order (0 the
  # lowest, -1 the highest), tagged so Capybara can click it.
  def first_beat_notehead(staff, rank)
    testid = "first-beat-#{staff}-#{rank}"
    page.execute_script(<<~JS)
      (() => {
        const entry = osmdInstance.graphic.MeasureList[0][#{staff}].staffEntries[0]
        const notes = entry.graphicalVoiceEntries
          .flatMap((voiceEntry) => voiceEntry.notes)
          .map((graphicalNote) => graphicalNote.sourceNote)
          .sort((a, b) => a.Pitch.getHalfTone() - b.Pitch.getHalfTone())
        const note = notes.at(#{rank})
        osmdInstance.rules
          .GNote(note)
          .getSVGGElement()
          .querySelectorAll('.vf-notehead')[note.ParentVoiceEntry.Notes.indexOf(note)]
          .setAttribute('data-testid', #{testid.to_json})
      })()
    JS
    find("[data-testid=\"#{testid}\"]")
  end

  # Enters `digit` on `notehead` and returns once the pad has closed: by then
  # the fingering is stored and the score redrawn, on the same code path.
  def enter_fingering(notehead, digit)
    open_fingering_pad(notehead)
    click_button digit.to_s
    click_button 'Valider'
    assert_no_selector 'dialog#fingeringModal[open]'
  end

  # The same for ×, which clears the note's fingering and closes the pad.
  def clear_fingering(notehead)
    open_fingering_pad(notehead)
    click_button '×'
    assert_no_selector 'dialog#fingeringModal[open]'
  end

  # repeat-endings.xml with the way into its second bar fumbled: E4 where it
  # owes D4, the bar's one note — so the way in from bar 1 is what goes on the
  # list to reinforce (fragments.js). Not the first bar: a run starts with its
  # first right note, and a key tried before that is no part of it.
  def open_with_the_second_bar_fumbled
    visit '/score.html?url=/test-fixtures/repeat-endings.xml'
    wait_for_score_render(4)
    play_notes(%w[C4 E4 D4])
  end

  # A test fixture on the score page, drawn: with `notes` of them, when given.
  def open_score(name, notes = nil)
    visit "/score.html?url=/test-fixtures/#{name}.xml"
    wait_for_score_render(notes)
  end

  # A drill of whole bars in 4/4, each passage a bar or a range of them, handed
  # to the page in that order, as it would offer them: with the `pace` its
  # runs held, in ms per whole note, when they held one.
  def reinforce_bars(*passages, pace: nil)
    reinforce(passages.map do |bars|
      first, last = Array(bars).values_at(0, -1)
      { from: { bar: first - 1, position: 0 }, until: { bar: last - 1, position: 1 }, hands: 'both', pace: pace }
    end)
  end

  def reinforce(passages)
    execute_script("Alpine.$data(document.querySelector('[x-data]')).setMode('reinforcement', #{passages.to_json})")
  end

  # Drops a test fixture on the page's file picker, whatever it holds.
  def attach_score(filename)
    attach_file('musicxml-upload', File.expand_path("fixtures/#{filename}", __dir__))
  end

  # Block until the score is on screen. Order matters: the app's own
  # "I am done" flag is waited on FIRST, and the note count only after.
  #
  # The flag is set once per page load, when the score has been drawn and read
  # into notes — nothing clears it, so after a redraw (a fingering entered, a
  # relayout) it says nothing: wait on what the redraw changes instead. And
  # after a load, wait on it rather than on painted noteheads: they are drawn
  # a frame before the notes are read, and a mode picked in between is undone.
  #
  # Each assertion gets its own fresh default_max_wait_time, so gating on the
  # flag gives a cold render two budgets instead of one — and it fails naming
  # the thing that was actually late. Counting notes first spends the whole
  # budget inside an assertion that can only be satisfied once the render is
  # over anyway, then reports "no matches", which reads like a broken score.
  def wait_for_score_render(expected_notes = nil)
    assert_selector '#score[data-render-complete]'
    assert_selector 'svg g.vf-stavenote', count: expected_notes if expected_notes
  end

  # Transitions dropped. The on-screen keyboard fades in, and under a parked
  # clock that fade can sit at its first frame — opacity 0, which Capybara
  # takes for not visible: with reduced motion it is there the moment x-show
  # reveals it.
  def reduce_motion
    page.driver.browser.page.command('Emulation.setEmulatedMedia',
                                     features: [{ name: 'prefers-reduced-motion', value: 'reduce' }])
  end

  # The on-screen keyboard down the way x-show puts it, rather than merely not
  # visible: a strip caught mid-fade would pass assert_no_selector.
  def assert_keyboard_down
    assert_selector '.pt-keyhint[style*="display: none"]', visible: :all
  end

  # Helper to click on a measure in the score. One click area per engraved
  # measure, in score order, so a repeated measure is clicked by its number
  # whichever pass the playback sequence is on. A bar split across two systems
  # has one on each, which this counts as two: select those by
  # data-measure-index instead.
  def click_measure(measure_number)
    page.all('svg rect.measure-click-area')[measure_number - 1].trigger('click')
  end

  # The messages of the errors the page has recorded for a feedback report
  # (public/js/errorLog.js), oldest first.
  def recorded_error_messages
    page.evaluate_script(<<~JS)
      JSON.parse(sessionStorage.getItem(#{js_constant('errorLog.js', 'RECENT_ERRORS_KEY')}) ?? '[]').map((error) => error.message)
    JS
  end

  # Redraws the score the way turning a phone does: to a narrow width, then
  # back. Stamped before each, so a check that follows cannot be satisfied by a
  # drawing that was already up — a relayout engraves every notehead afresh,
  # stamp and all. Our own resize handler drives it, 250ms after the last event.
  # Waited on with visible: :all: checking each head's visibility is a browser
  # round trip per head, and on a score of a few hundred heads one pass of the
  # check outlasted the wait while the redraw detached them under it.
  def relayout_score
    [[500, 900], page.current_window.size].each do |size|
      page.execute_script("document.querySelectorAll('svg .vf-notehead').forEach((n) => (n.dataset.beforeRelayout = '1'))")
      page.current_window.resize_to(*size)
      assert_no_selector 'svg .vf-notehead[data-before-relayout]', visible: :all, wait: 5
    end
  end

  # Helper method to display the browser console logs.
  # Should remain unused in committed files but can be used by the AI agent when debugging.
  def console_logs
    logs = page.driver.browser.options.logger.string
    logs.split("\n").map do |line|
      next if line.empty?

      first_character = line.strip[0]
      next if ['◀', '▶'].include? first_character

      line
    end.compact
  end

  private

  # How many records the store holds, or nil if IndexedDB has not answered by
  # `deadline` — which wait_for_records, the only caller, owns: its timeout is
  # the only one, so a failure carries the message that names the store.
  #
  # The count is left on a global and picked up by a plain, synchronous
  # evaluation rather than returned by evaluate_async_script, which arms a
  # timer of its own inside the page to enforce its timeout. After a test has
  # driven the virtual clock (see with_clock_control), that timer is due the
  # instant it is set, so the script reports a timeout before IndexedDB has had
  # any chance to answer, whatever the store holds. wait_for_store, seed_store,
  # seed_aggregates and stored_fingering_record have the same hazard, and are
  # only ever called before the clock is driven.
  def count_records(store, where, deadline)
    page.execute_script(<<~JS, store)
      const store = arguments[0];
      window.__recordCount = null;
      const answer = (n) => { window.__recordCount = n };
      const request = indexedDB.open(#{DB_NAME});
      request.onerror = () => answer(0);
      request.onsuccess = () => {
        const db = request.result;
        // Opened ahead of the app: answer rather than throw, and let its upgrade through.
        if (!db.objectStoreNames.contains(store)) { db.close(); return answer(0); }
        const all = db.transaction(store, 'readonly').objectStore(store).getAll();
        all.onerror = () => { db.close(); answer(0); };
        all.onsuccess = () => {
          db.close();
          answer(all.result.filter((record) => #{where}).length);
        };
      };
    JS

    loop do
      count = page.evaluate_script('window.__recordCount')
      return count if count
      return nil if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline

      sleep 0.02
    end
  end

  def parse_midi_notation(notation)
    # Parse notation like "ON C4", "OFF C#4", "ON Bb4", or "ON G#5"
    match = notation.match(/^(ON|OFF)\s+([A-G][#b]?)(\d+)$/)
    raise "Invalid MIDI notation: #{notation}" unless match

    status_str, note_name, octave_str = match.captures
    status = status_str == 'ON' ? 144 : 128
    octave = octave_str.to_i
    velocity = status == 144 ? 80 : 64

    # Convert note name to MIDI note number
    note_map = { 'C' => 0, 'C#' => 1, 'Db' => 1, 'D' => 2, 'D#' => 3, 'Eb' => 3,
                 'E' => 4, 'F' => 5, 'F#' => 6, 'Gb' => 6, 'G' => 7, 'G#' => 8,
                 'Ab' => 8, 'A' => 9, 'A#' => 10, 'Bb' => 10, 'B' => 11 }
    note_offset = note_map[note_name]
    raise "Invalid note name: #{note_name}" unless note_offset

    midi_note = (octave + 1) * 12 + note_offset
    [status, midi_note, velocity]
  end
end

# Pay the browser's cold start before the first assertion instead of inside it.
#
# Only ever the FIRST score test of a shard failed — "F................." twice
# on CI, seventeen passes behind one failure — because that one test alone pays
# a fresh Chrome, an empty HTTP cache for score.html's 1.8 MB of vendored JS, a
# cold V8 compile of OSMD's 1.3 MB, and the first layout, all inside its own
# wait budget. Every later test in the process inherits that work, which is why
# raising the ceiling only moved the failure from one message to the next.
#
# Rendering one small fixture here spends that cost where no assertion is
# watching: a slow warm-up makes the run longer, never red. Failures are
# swallowed for the same reason — a warm-up that cannot run leaves the suite
# exactly where it was, rather than taking every test file down with it.
#
# Runs once per process, which is once per worker (rake test:parallel) and once
# per runner (rake test:shard); both spawn real processes, so each pays its own
# cold start and each gets its own warm-up.
#
# Not on a single-process local run, though. Measured at 0.94s against a 5.8s
# run of one browser test file (5 interleaved pairs of ornaments_test.rb), so
# it is genuinely additive — the first real test does not claim it back — and
# it is a sixth of every iteration of an edit-test loop. It stays on where it
# earns that: CI, the only place the flake has ever been seen and where one
# costs a red build rather than a rerun, and rake test:parallel, which sets
# WARM_UP_BROWSER because eight Chromes starting at once is the local run most
# like CI and the one most exposed to a cold start — and where the warm-up is
# paid once in wall clock (0.8s of 22s) rather than once per iteration.
#
# Two things this costs, both deliberate. A local single-file run is now less
# faithful to CI, which is precisely the property scripts/test-in-docker.sh
# exists to protect: an exception to that principle, not an oversight. And if
# the cold start ever does bite locally it will look like the first browser
# test of the process failing for no reason — that is this decision, and
# `CI=1 ruby -Itest test/whatever_test.rb` puts the warm-up back.
def warm_up_browser
  session = Capybara.current_session
  CapybaraTestBase.prepare(session)
  session.visit('/score.html?url=/test-fixtures/two-measures.xml')
  session.assert_selector('#score[data-render-complete]', wait: 120)
rescue StandardError
  nil
ensure
  Capybara.reset_sessions!
end

warm_up_browser if ENV['CI'] || ENV['WARM_UP_BROWSER']
