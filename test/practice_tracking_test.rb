require_relative 'test_helper'

class PracticeTrackingTest < CapybaraTestBase
  def test_score_complete_modal_shows_time_and_ranking
    open_two_measures

    # First playthrough
    play_notes(%w[C4 D4])
    assert_selector 'dialog[open]'
    assert_text 'Partition terminée'
    assert_selector 'p strong' # Time display (no table yet for first playthrough)

    # Close modal
    find('button[aria-label="Close"]').click
    assert_no_selector 'dialog[open]'
    # The playthrough is written asynchronously; the second one must not start
    # before the first is on record, or the ranking table has nothing to rank.
    wait_for_records('sessions', where: 'record.completedAt')
    assert_back_at_the_top

    # Second playthrough
    play_notes(%w[C4 D4])

    # Verify modal shows ranking table with both playthroughs
    assert_selector 'dialog[open]'
    assert_selector 'table tbody tr', minimum: 2
    assert_text 'maintenant'
    assert_selector 'tr.is-current', text: 'sans faute'
  end

  # A free run says the tempo it held, in the BPM strict mode counts in
  # (feedback 517cc87c). steady-quavers.xml is two bars of quavers in 4/4, up
  # the scale of C and back: one every 300ms is a crotchet every 600ms.
  def test_score_complete_modal_says_the_tempo_a_free_run_held
    open_score('steady-quavers', 16)
    scale = %w[C4 D4 E4 F4 G4 A4 B4 C5]

    with_clock_control do
      play_evenly(scale + scale.reverse, gap: 300)
    end
    assert_selector 'dialog[open] .pt-modal-stat--hero', text: 'pour la jouer en entier, à 100 BPM environ'
  end

  # A free run's wrong notes and holes sit beside its time in the ranking, and
  # under its time at the top, with the measures they fell in (feedback
  # a01bf6cb, 1e84f2eb).
  def test_score_complete_modal_shows_wrong_notes
    open_two_measures
    seed_store('sessions', [session_record('judged-run', 'free', noon_days_ago(2), 60_000, holes: 2)])

    # E4 is wrong in measure 2, which owes a D4.
    play_notes(%w[C4 E4 D4])

    assert_selector 'dialog[open] tr.is-current', text: '1 fausse note'
    assert_selector 'dialog[open] tr', text: 'sans faute, 2 trous'
    assert_selector '[data-testid=result-faults] li', text: /1 fausse note\s*mes\. 2/
  end

  # Under the time each run took, how clean it was.
  def test_score_complete_modal_charts_the_wrong_notes_and_holes
    open_two_measures
    seed_store('sessions', completed_playthroughs)

    # E4 is wrong in measure 2, which owes a D4.
    play_notes(%w[C4 E4 D4])

    assert_text 'Évolution du temps de jeu'
    within('.pt-result-charts .playthrough-chart') do
      assert_selector 'circle.chart-point', count: 4
      assert_text 'Fausses notes'
      assert_text 'Trous'
      # The run just played is the only one with a wrong note.
      assert_selector 'rect.chart-bar--wrong-notes', count: 1
    end
  end

  # A run starts with its first right note: keys tried before it — the first
  # note looked for, or played on while the last run's results are up — are
  # no part of it, in wrong notes as in time.
  def test_keys_tried_before_a_run_are_no_part_of_it
    open_two_measures

    play_notes(%w[E4 G4])
    looked_until = page.evaluate_script('Date.now()')
    play_notes(%w[C4 D4])
    assert_selector 'dialog[open] tr.is-current', text: 'sans faute'
    wait_for_records('sessions', where: <<~JS.strip)
      record.completedAt && new Date(record.playthroughStartedAt).getTime() >= #{looked_until}
      && record.measures.every((m) => m.attempts.every((a) => a.wrongNotes === 0))
    JS

    assert_back_at_the_top
    play_notes(%w[F4 A4])
    click_on 'Close'
    play_notes(%w[C4 D4])
    assert_selector 'dialog[open] tr.is-current', text: 'sans faute'
    wait_for_records('sessions', count: 2, where: <<~JS.strip)
      record.completedAt && record.measures.every((m) => m.attempts.every((a) => a.wrongNotes === 0))
    JS
  end

  # A drill's clock starts with each repetition's first note, not as the
  # passage comes back up: minutes spent looking at it are no practice — nine
  # of them once, for ten seconds of playing (feedback 13c5d005).
  def test_a_drill_is_timed_from_its_first_note
    open_two_measures
    enter_training_mode
    play_note('C4')
    assert_selector 'svg circle.repeat-indicator.filled', count: 1
    assert_no_selector 'svg .vf-notehead.played-note'

    looked_until = page.evaluate_script('Date.now()')
    play_note('C4')
    wait_for_records('sessions', where: <<~JS.strip)
      record.mode === 'training'
      && record.measures.some((m) => m.attempts.length === 2 && new Date(m.attempts[1].startedAt).getTime() >= #{looked_until})
    JS
  end

  def test_history_modal_shows_playthrough_evolution_chart
    # Inject 3 completed playthroughs with decreasing durations into IndexedDB,
    # then open the history modal and verify the chart renders.
    open_two_measures

    # The oldest from before holes were counted, the latest without a wrong note.
    seed_store('sessions', completed_playthroughs([[2, nil], [1, 3], [0, 1]]))

    open_history 'Progrès'
    assert_text 'Évolution du temps de jeu'

    # 3 playthroughs => 3 dots
    within('.playthrough-chart') do
      assert_selector 'circle.chart-point', count: 3
      assert_text '8m 0s' # max duration label
      assert_text '6m 0s' # min duration label
      # Under the times, a bar for each run that has wrong notes or holes,
      # and the run nobody counted the holes of marked as such.
      assert_text 'Fausses notes'
      assert_selector 'rect.chart-bar--wrong-notes', count: 2
      assert_selector 'rect.chart-bar--holes', count: 2
      assert_selector 'rect.chart-unknown', count: 1
    end
  end

  def test_history_modal_plots_strict_runs_by_hit_rate
    open_two_measures

    seed_store('sessions', completed_playthroughs + strict_playthroughs)

    open_history 'Progrès'

    # One chart per kind of run: the free runs keep their times, the strict
    # runs get their hit rate, capped where a hit rate stops.
    assert_text 'Évolution du temps de jeu'
    assert_text 'Évolution de la précision · mode strict'
    within('.playthrough-chart[aria-label*="strict"]') do
      assert_selector 'circle.chart-point', count: 2
      assert_text '100 %'
      assert_text '56 %'
    end
    show_history_tab 'Journal'
    assert_text '2× en entier : 60 % à 100 BPM (2 notes manquées) et 100 % à 120 BPM · mode strict'
  end

  # The day-by-day journal says how clean and how steady each free run was,
  # not only how long it took (feedback 1e84f2eb). A run from before the pace
  # was judged has no count of holes, and says nothing of them.
  def test_history_modal_lists_each_run_with_its_wrong_notes_and_holes
    open_two_measures

    noon = noon_days_ago(2)
    seed_store('sessions', [
      session_record('old-run', 'free', noon, 60_000),
      session_record('clean-run', 'free', noon + 600, 50_000, holes: 0),
      session_record('stumbling-run', 'free', noon + 1200, 90_000, clean: false, wrong_notes: 4, holes: 2),
    ])

    open_history 'Journal'
    assert_text '3× en entier : 1m 0s (sans faute), 50s (sans faute, sans trou) et 1m 30s (4 fausses notes, 2 trous)'
  end

  # The history says where the piece stands against the next status, and a bar
  # short of it is one click from being drilled (feedback 9e9ca6df).
  def test_history_names_what_the_next_status_lacks_and_works_a_bar_short_of_it
    open_two_measures
    seed_store('sessions', [session_record('a-run', 'free', noon_days_ago(2), 60_000)])
    seed_aggregates([{
      scoreId: '/test-fixtures/two-measures.xml',
      status: 'perfectionnement',
      timesCompleted: 4,
      practiceDays: %w[2026-10-01 2026-10-02 2026-10-03],
      measures: {
        '0' => { totalAttempts: 10, cleanAttempts: 10, errorRate: 0 },
        '1' => { totalAttempts: 10, cleanAttempts: 9, errorRate: 0.1 },
      },
    }])

    click_on 'Historique'
    within('[data-testid="history-status"]') do
      assert_text 'Pour passer en Répertoire'
      assert_text '4/10'
      assert_text '1/2'
      assert_selector 'button.pt-barmap__bar.is-done', count: 1
      assert_selector 'button.pt-barmap__bar[aria-label="Mesure 2 : 9/10"]'
      click_on 'Travailler la mesure 2 (9/10)'
    end

    assert_no_selector 'dialog[open]'
    assert_training_mode_on
    assert_text 'Mesure 2 seule'
    wait_for_training_cursor(2)
  end

  # The history is three tabs, one shown at a time, the piece's status beside
  # them whichever it is: what to work on, the progress, the journal.
  def test_history_keeps_its_three_tabs_apart
    open_two_measures
    seed_store('sessions', [session_record('a-run', 'free', noon_days_ago(2), 60_000)])
    seed_aggregates([{
      scoreId: '/test-fixtures/two-measures.xml',
      status: 'perfectionnement',
      timesCompleted: 1,
      practiceDays: %w[2026-10-01],
      measures: {
        '0' => { totalAttempts: 10, cleanAttempts: 10, errorRate: 0 },
        '1' => { totalAttempts: 10, cleanAttempts: 4, errorRate: 0.6 },
      },
    }])

    open_history
    within '#scoreHistoryModal' do
      assert_selector '[data-history-tab="work"][aria-pressed="true"]'
      assert_selector '.pt-modal-tabs .pt-pill', text: 'Perfectionnement'
      # Alone, the status in reach does not fold.
      find('[data-testid="history-status"] summary').click
      assert_selector '[data-testid="history-status"][open]', text: 'Pour passer en Répertoire'
      assert_selector '.pt-hot-measure', text: 'Mesure 2'
      assert_no_text 'Objectifs'
      assert_no_text '1× en entier'

      show_history_tab 'Progrès'
      assert_selector '[data-history-tab="progress"][aria-pressed="true"]'
      assert_selector '[data-testid="history-goals"]', text: 'Justesse'
      assert_no_text 'Pour passer en Répertoire'
      assert_no_text '1× en entier'

      show_history_tab 'Journal'
      assert_selector '.pt-history-summary dt', count: 3
      assert_selector '.pt-history-day', count: 1, text: '1× en entier : 1m 0s (sans faute)'
      assert_no_text 'Objectifs'
      assert_no_text 'Mesures à travailler'
      assert_selector '.pt-modal-tabs .pt-pill', text: 'Perfectionnement'
    end
  end

  # A piece known by heart, with no bar missed: nothing is left to work on, and
  # its history opens on the progress.
  def test_history_opens_on_the_progress_once_nothing_is_left_to_work_on
    open_two_measures
    seed_store('sessions', [session_record('a-run', 'free', noon_days_ago(2), 60_000)])
    seed_aggregates([{
      scoreId: '/test-fixtures/two-measures.xml',
      status: 'parcoeur',
      timesCompleted: 12,
      measures: {
        '0' => { totalAttempts: 12, cleanAttempts: 12, errorRate: 0 },
        '1' => { totalAttempts: 12, cleanAttempts: 12, errorRate: 0 },
      },
    }])

    open_history
    within '#scoreHistoryModal' do
      assert_selector '[data-history-tab="progress"][aria-pressed="true"]'
      assert_selector '.pt-modal-tabs .pt-pill', text: 'Par cœur'
      assert_text 'Objectifs'

      show_history_tab 'À travailler'
      assert_text 'Rien à reprendre pour l’instant.'
      assert_no_selector '.pt-quest'
    end
  end

  # Répertoire has no status above it: the goals are what is left.
  def test_history_lists_the_goals_read_off_the_runs
    open_two_measures
    seed_store('sessions', [session_record('a-run', 'free', noon_days_ago(2), 60_000, clean: false, wrong_notes: 1)])

    open_history 'Progrès'
    within('[data-testid="history-goals"]') do
      assert_text 'Justesse'
      assert_text '1 fausse note'
      assert_text 'Prochaine étoile : sans faute'
      # Nothing in that run says how it was entered: its steadiness is unknown.
      assert_text 'Régularité'
      assert_text 'Se mesure au prochain jeu complet'
    end
  end

  # The end of a run says what it did for the goals: the next star, then the
  # star it earned.
  def test_the_end_of_a_run_speaks_of_the_goals
    open_two_measures
    news = '[data-testid="result-goal-news"]'

    play_notes(%w[C4 E4 D4])
    assert_selector news, text: 'Prochaine étoile : Justesse ★☆☆, sans faute. Meilleur jeu : 1 fausse note.'
    find('button[aria-label="Close"]').click
    wait_for_records('sessions', where: 'record.completedAt')
    assert_back_at_the_top

    play_notes(%w[C4 D4])
    earned = '[data-testid="result-goal-earned"]'
    assert_selector earned, text: '3 nouvelles étoiles : Justesse'
    assert_selector "#{earned} .is-won", exact_text: '★★★'
    assert_no_selector news
  end

  # A demo played on someone's profile would stand as their best time for good.
  def test_a_run_can_be_taken_out_of_the_history
    open_two_measures

    noon = noon_days_ago(2)
    seed_store('sessions', [
      session_record('theirs', 'free', noon, 60_000),
      session_record('demo', 'free', noon + 600, 30_000),
    ])

    open_history 'Journal'
    assert_text '2× en entier : 1m 0s (sans faute) et 30s (sans faute)'

    find('.pt-history-runs summary').click
    within(all('.pt-history-run', count: 2).last) do
      assert_text '30s (sans faute)'
      click_on 'Supprimer'
      assert_text 'Supprimer cette lecture ?'
      click_on 'Annuler'
      assert_no_text 'Supprimer cette lecture ?'
      click_on 'Supprimer'
      click_on 'Oui, supprimer'
    end

    assert_text '1× en entier : 1m 0s (sans faute)'
    assert_selector '.pt-history-run', count: 1

    open_two_measures
    open_history 'Journal'
    assert_text '1× en entier : 1m 0s (sans faute)'
  end

  # Left for another page, the score closes its session on the way out. A page
  # that stays after all, or comes back out of the back/forward cache, had none
  # to file anything in: what was played from there on was lost.
  def test_a_score_left_and_come_back_to_files_what_is_played_there
    open_two_measures
    play_note('C4')
    wait_for_records('sessions', where: '!record.endedAt')

    page.execute_script(<<~JS)
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    JS
    wait_for_records('sessions', where: 'record.endedAt')

    play_note('D4')
    wait_for_records('sessions', count: 2)
  end

  def test_daily_log_shows_practiced_score
    # Play a score to generate practice data
    visit "/score.html?url=/test-fixtures/simple-score.xml"
    wait_for_score_render(4)

    # Play the complete score (C4, E4, F4, G4)
    play_notes(%w[C4 E4 F4 G4])

    # Wait for score complete modal (dialog[open])
    assert_selector 'dialog[open]'
    # Leaving the page before the session lands would lose it from the log.
    wait_for_records('sessions', where: 'record.completedAt')

    # Go to library and check daily log
    visit '/library.html'

    # Verify daily log shows today's practice
    within '#daily-log' do
      assert_text "aujourd'hui"
      assert_text 'Simple Score' # Score title from fixture
    end
  end

  private

  # Two strict runs on the same day, as the tracker files them: the run's
  # measures as attempts, its verdict on the session.
  def strict_playthroughs
    day = Time.now.utc - (2 * 86_400)
    total = 5
    [[100, 3], [120, 5]].each_with_index.map do |(bpm, hit), index|
      verdict = { bpm: bpm, total: total, hit: hit, offTempoEarly: 0, offTempoLate: 0, missed: total - hit, wrongNotes: 0 }
      session_record("strict-test-#{index}", 'strict', day + (index * 600), 4_000, clean: hit == total, strict: verdict)
    end
  end

  # Three finished playthroughs of the two-measure fixture, oldest and longest
  # first, so the chart has a visible downward trend to draw.
  # `faults` gives each run its wrong notes and its holes, oldest first.
  def completed_playthroughs(faults = [])
    now = Time.now.utc
    [[7, 8], [4, 7], [1, 6]].each_with_index.map do |(days_ago, duration_min), index|
      wrong_notes, holes = faults[index]
      session_record("chart-test-#{index}", 'free', now - (days_ago * 86_400), duration_min * 60_000, wrong_notes: wrong_notes || 0, holes: holes)
    end
  end
end
