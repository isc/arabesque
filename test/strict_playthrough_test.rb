require_relative 'test_helper'

class StrictPlaythroughTest < CapybaraTestBase
  def setup
    visit '/score.html'
  end

  # Before ▶, the strict tab takes no notes. The free engine used to take
  # them: a piece played through there lit up, opened the free results, and
  # was filed as a free run.
  def test_the_strict_tab_takes_no_notes_before_a_run
    load_score('two-measures.xml', 2)
    click_on 'Métronome'

    play_notes(%w[C4 D4])

    assert_no_selector 'svg .vf-notehead.played-note'
    assert_no_text 'Partition terminée'
  end

  def test_strict_mode_button_starts_and_stops_engine
    load_score('chord.xml', 1)

    click_on 'Métronome'
    click_on 'Démarrer'
    assert_text 'Pause'
    # Frozen for the length of a run, like the tempo beside them: the hands a
    # run asks for are fixed when it starts, and changing one mid-run would
    # clear the marks the run is still collecting.
    assert_field 'Main gauche', type: 'checkbox', disabled: true
    assert_field 'Main droite', type: 'checkbox', disabled: true

    click_on 'Pause'
    assert_text 'Démarrer'
    assert_field 'Main gauche', type: 'checkbox', disabled: false
    # Aborted runs do not surface the result modal
    assert_no_text 'Joué en mode strict'
  end

  def test_perfect_play_reports_100_percent
    load_score('chord.xml', 1)

    start_strict_mode

    strict_run { play_chord(%w[C4 E4 G4]) }

    assert_text '100 %'
    assert_text '3 sur 3'
    assert_no_text 'fausses notes'
    assert_no_text 'manquées'
    assert_no_text 'hors tempo'
  end

  # The verdict is a verdict on the hands the run asked for as much as on the
  # passage it covered (see updateActiveHands).
  def test_changing_hands_clears_the_last_run_s_marks
    # Two staves, so the marks the run leaves cover both hands.
    load_score('one-hand-rest-measure.xml', 6)
    start_strict_mode

    # Three 4/4 bars at 120 BPM.
    play_silent_run(6000)
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.missed-note', count: 5

    uncheck 'Main gauche'

    assert_no_selector 'svg .vf-notehead.missed-note'
  end

  def test_no_input_marks_all_notes_missed
    load_score('chord.xml', 1)
    start_strict_mode

    play_silent_run

    assert_text '0 %'
    assert_text '3 notes manquées'

    # The verdict stays on the score to be read, but leaves with the mode.
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.missed-note', count: 3
    click_on 'Métronome'
    assert_no_selector 'svg .vf-notehead.missed-note'
  end

  # The verdict is a verdict on the passage that was selected: picking another
  # one takes it off the score, or notes marked wrong in a bar the new passage
  # leaves out stay lit over work nobody is doing (feedback b9d60a2b).
  def test_picking_another_passage_clears_the_last_run_s_marks
    load_score('two-measures.xml', 2)
    start_strict_mode

    # Both bars at 120 BPM.
    play_silent_run(4000)
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.missed-note', minimum: 1

    click_measure(1)

    assert_no_selector 'svg .vf-notehead.missed-note'
  end

  # A relayout rebuilds the SVG, and the verdict used to live only as classes on
  # the noteheads it replaced: rotating the phone after a run wiped the marks and
  # left the module holding detached nodes, which made clearMarks() a silent
  # no-op for the rest of the session — including the one leaving strict mode
  # relies on. Held as data, the verdict is painted back by repaintScore().
  def test_the_marks_survive_a_relayout
    load_score('two-measures.xml', 2)
    start_strict_mode

    # Both bars at 120 BPM.
    play_silent_run(4000)
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.missed-note', count: 2

    relayout_score

    assert_selector 'svg .vf-notehead.missed-note', count: 2
    # And reachable, rather than stranded on the nodes the redraw took away.
    click_measure(1)
    assert_no_selector 'svg .vf-notehead.missed-note'
  end

  # Regression: a strict run used to leave no trace at all — its notes go to the
  # strict engine instead of the score's cursor, so nothing ever fed the
  # practice tracker and a piece played end to end in strict mode was missing
  # from the practice journal.
  def test_full_run_lands_in_the_practice_journal
    # From the catalog rather than an upload: a session is only opened for a
    # score that has a URL, and there is nothing to record without one.
    visit '/score.html?url=/test-fixtures/chord.xml'
    wait_for_score_render(1)
    start_strict_mode

    strict_run { play_chord(%w[C4 E4 G4]) }

    # Leaving the page before the session lands would lose it from the journal.
    wait_for_records('sessions', where: "record.completedAt && record.measures.length === 1 && record.mode === 'strict'")

    # Filed as what it is: a run to the metronome, with its verdict, not a
    # free run whose time would rank against the player's own. The result
    # modal is still up; its own button leads to the history.
    within('dialog.pt-result-dialog') { click_on 'Historique' }
    show_history_tab 'Journal'
    within '#scoreHistoryModal' do
      assert_text '1× en entier : 100 % à 120 BPM · mode strict'
      show_history_tab 'Progrès'
      assert_text 'Objectifs'
      assert_no_text 'Évolution'
    end

    # Not `visit`: the run was played on a clock this test drove, and a driven
    # clock runs away rather than going back to the wall clock — the journal
    # would lay its fourteen days out around a date days from now and find the
    # run in none of them.
    visit_with_real_clock '/library.html'
    within '#daily-log' do
      assert_text 'Chord Test'
      assert_text 'Joué en entier · mode strict'
    end
  end

  # A run of the whole piece to the click ends as a free one does: the records
  # it set, where it went wrong, its ranking against the runs at its tempo,
  # which it names (feedback 8c609eb1). It used to say a figure and nothing
  # else (feedback dad36859).
  def test_a_whole_run_to_the_click_ends_with_its_records_and_ranking
    visit '/score.html?url=/test-fixtures/chord.xml'
    wait_for_score_render(1)
    start_strict_mode

    strict_run { play_chord(%w[C4 E4]) }
    within('dialog.pt-result-dialog') do
      assert_selector '[data-testid=result-faults] li', text: /1 note manquée\s*mes\. 1/
      assert_no_selector '[data-testid=result-records]'
      click_on 'Fermer'
    end
    wait_for_records('sessions', where: 'record.completedAt && record.measures.length === 1')

    strict_run { play_chord(%w[C4 E4 G4]) }
    within('dialog.pt-result-dialog') do
      assert_selector '[data-testid=result-records] li', text: /Record de justesse à 120 BPM\s*100 %\s*avant : 67 %/
      assert_selector '[data-testid=result-records] li', text: /Record de tempo propre\s*120 BPM\s*une première/
      assert_selector '[data-testid=result-ranking-title]', text: 'À 120 BPM'
      assert_no_selector '[data-testid=result-other-tempi]'
      assert_selector 'tr.is-current', text: '100 %'
      assert_selector 'tr', text: /67 %.*1 note manquée/
    end
  end

  # A run to the end with a note missed is still the piece played through —
  # the metronome moved on — and it is listed with its verdict, which is the
  # point. Demanding a clean run left nearly every real run out of the journal.
  def test_a_run_with_a_missed_note_still_counts_as_played_in_full
    visit '/score.html?url=/test-fixtures/chord.xml'
    wait_for_score_render(1)
    start_strict_mode

    strict_run { play_chord(%w[C4 E4]) }
    assert_text '67 %'
    assert_text '1 note manquée'

    wait_for_records('sessions', where: 'record.completedAt && record.measures.length === 1')

    within('dialog.pt-result-dialog') { click_on 'Historique' }
    show_history_tab 'Journal'
    within '#scoreHistoryModal' do
      assert_text '1× en entier : 67 % à 120 BPM (1 note manquée) · mode strict'
    end
  end

  # The note log keeps what the run made of each key (noteLog.js), as free
  # play's does: the note it took and how far from its beat, a wrong key with
  # the note it was put against, and a note never given.
  def test_a_run_logs_its_verdict_on_each_key
    visit '/score.html?url=/test-fixtures/chord.xml'
    wait_for_score_render(1)
    start_strict_mode

    strict_run { play_chord(%w[C4 E4 A4]) }

    # Both hands ticked; C4 and E4 in tempo; A4 put against G4, the nearest
    # note due; the three keys up; then G4, missed once its window closed,
    # 450 ms after its beat.
    wait_for_records('noteLogs', where: <<~JS.strip)
      record.e === 'hDDWuuuM'
        && record.p.join() === '3,60,64,69,60,64,69,67'
        && record.b.join() === '-1,0,0,0,-1,-1,-1,0'
        && record.keys.length === 3
        && record.n[3] === record.n[7] && record.n[3] !== record.n[1]
        && record.o.length === 8 && Math.abs(record.o[1]) <= 150 && record.o[7] >= 440
    JS
  end

  # Regression: when the cursor crosses a repeat barline, free mode wipes the
  # whole upcoming repeat section. Strict mode must do the same — clearing only
  # the entered measure leaves later notes in the section showing first-pass
  # results until the cursor walks into them.
  def test_repeat_clears_whole_section_at_boundary_not_per_measure
    load_score('repeat-endings.xml', 4)
    start_strict_mode

    # First pass: play m1 (C4), m2 (D4), m3 (E4) correctly. Each is a whole
    # note → 2s/measure at BPM=120. Land exactly on T=2,4,6.
    strict_run do
      play_chord(%w[C4])
      advance_clock(2000)
      play_chord(%w[D4])
      advance_clock(2000)
      play_chord(%w[E4])

      # After E4, the cursor jumps back to m1 at T=8s and the boundary reset
      # fires. Only E4 (volta-1, never replayed) should still show played-note.
      advance_clock(2000)
      assert_selector 'svg .vf-notehead.played-note', count: 1, wait: 4

      # Second pass replays m1 and m2 then takes volta 2 (F4) at T=12s; the run
      # ends after that event, and strict_run lets it finish.
      advance_clock(4000)
    end
  end

  # Reported as feedback 1e25381f: the notes lit by the free run you were just
  # playing stayed lit when you switched to strict mode, so the run started on
  # a score already marked up by a different, earlier session.
  def test_entering_strict_mode_clears_free_mode_colouring
    load_score('two-measures.xml', 2)

    play_note('C4')
    assert_selector 'svg .vf-notehead.played-note', count: 1

    click_on 'Métronome'
    assert_no_selector 'svg .vf-notehead.played-note'
  end

  # The cluster clips what overflows it, so an item naming its own height in
  # the band's *outer* 34px loses two of them — the top of the −/+ buttons'
  # corners, and of the tint they take under a pointer.
  def test_the_tempo_steps_fit_inside_the_band_controls
    load_score('two-measures.xml', 2)
    start_strict_mode
    assert_selector '.pt-bpm-field__step'

    overflow = page.evaluate_script(<<~JS)
      (() => {
        const cluster = document.querySelector('.pt-band-controls')
        const inner = cluster.getBoundingClientRect()
        const border = parseFloat(getComputedStyle(cluster).borderTopWidth)
        return [...cluster.querySelectorAll('.pt-bpm-field__step')].map((step) => {
          const r = step.getBoundingClientRect()
          return Math.max(inner.top + border - r.top, r.bottom - (inner.bottom - border), 0)
        })
      })()
    JS

    assert_equal [0, 0], overflow,
                 'The −/+ buttons should fit the line the cluster gives them, not overflow it'
  end

  # The band's controls are one panel, so everything in it shares a midline.
  # The progression picker used to carry a height of its own, which opted it
  # out of the cluster's align-self: stretch and left its text 2px high
  # (feedback 91bf14f9).
  def test_the_progression_picker_sits_on_the_band_controls_midline
    load_score('two-measures.xml', 2)
    click_on 'Métronome'
    click_on 'Boucle'
    # evaluate_script does not wait, so this is what makes the measurement
    # below stable: the picker is revealed by x-show, not present from the
    # start.
    assert_selector '.pt-band-select'

    assert_in_delta midline_of('.pt-band-controls .pt-band-button'), midline_of('.pt-band-select'), 1,
                    'The progression picker should be centred like the buttons beside it'
  end

  # The tempo trainer: the passage between two clicked measures, run after run
  # with a pause between them — and a summary of the runs when ⏹ ends it.
  def test_loop_replays_the_passage_and_sums_the_runs_up
    load_score('two-measures.xml', 2)
    start_strict_mode
    pick_passage(1, 1)
    assert_selector '[data-testid=board-passage]', text: /Boucle\s+1/i
    assert_text 'Prêt : la boucle s’arrête après 3 passages propres d’affilée à 120 BPM.'

    with_clock_control do
      trigger_click_on('Démarrer')

      # The count-in, then the whole-note C4 of bar 1 — the only note expected.
      advance_clock(COUNT_IN_MS)
      assert_selector 'svg .vf-notehead.expected-note', count: 1, wait: 4
      play_chord(%w[C4])

      # The passage stops at bar 1: past its end the run is judged and the
      # band counts it in the streak, while a run to the end of the score
      # would still be waiting for bar 2.
      advance_clock(END_OF_RUN_MS)
      assert_loop_board run: 1, streak: 1, verdict: 'Propre'
      assert_no_selector 'svg .vf-notehead.missed-note'

      # A second's pause, then the next run counts in.
      advance_clock(1000)
      assert_selector '.pt-countin__beat.is-now', text: '1', wait: 2

      trigger_click_on('Pause')
    end

    click_on 'Terminer'
    assert_text 'Boucle terminée'
    assert_text '1 passage'
    assert_text 'à 120 BPM'
    # The run's own line, which the tempo line above would not stand in for.
    assert_selector 'li.is-clean', text: '100 % à 120 BPM'
    assert_text 'meilleure série : 1 propre'
  end

  # Three clean runs in a row are the end of the work: the loop stops there of
  # itself, at the tempo asked for — it used to go on 5 BPM faster.
  def test_the_loop_ends_once_the_passage_came_out_clean
    load_score('two-measures.xml', 2)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      play_loop_runs('C4', 2) { |run| assert_loop_board run:, streak: run, verdict: 'Propre' }
      play_loop_runs('C4', 1, first_after: NEXT_RUN_MS)
      assert_text 'Boucle terminée'
    end

    assert_text 'Objectif atteint : 3 propres d’affilée à 120 BPM.'
    assert_selector 'li.is-clean', count: 3
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_button 'Démarrer'
  end

  # Three spoiled in a row and the band offers to slow down, the loop going on
  # at its tempo until the button is pressed: the run under way then starts
  # over slower, the way back up as its goal.
  def test_a_slower_tempo_is_offered_after_three_spoiled_runs
    load_score('two-measures.xml', 2)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      play_loop_runs('D4', 3) do |run|
        assert_loop_board run:, streak: 0, verdict: '1 fausse note'
        assert_no_button 'Ralentir à 115' if run < 3
      end
      assert_text '3 ratés d’affilée : essayez plus lentement.'

      # Into the next run's count-in, still at the loop's tempo.
      advance_clock(1000)
      assert_selector '[data-testid=board-passage]', text: /Passage 4 · 120 BPM/i
      trigger_click_on('Ralentir à 115')
      advance_clock(100)
      assert_selector '[data-testid=board-passage]', text: /Passage 4 · 115 BPM/i
      assert_selector '[data-testid=board-goal]', text: /Vers 120 BPM/i
      assert_no_button 'Ralentir à 115'
      trigger_click_on('Pause')
    end
  end

  # A loop stops at its passage's last bar line, and a player who plays on
  # into the next bar has played no wrong note there — feedback 9337d522, where
  # the downbeat after the passage cost a run at 100 % its ✅. A wrong note
  # inside the passage does fail a run at 100 %, which then says why.
  def test_playing_on_past_the_passage_costs_the_run_nothing
    load_score('steady-quavers.xml', 16)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      # Bar 1 from the end of the count-in, then the first two quavers of bar 2.
      play_evenly(BAR_ONE + %w[C5 B4], first_after: COUNT_IN_MS, gap: QUAVER_MS)
      advance_clock(END_OF_RUN_MS)
      assert_loop_board run: 1, streak: 1, verdict: 'Propre'

      # The run ended 0.75s after bar 1's last quaver, the next one starts a
      # second later and counts in for two: its first note is due in 2.25s.
      # A key brushed with its third quaver, in no bar.
      play_evenly(BAR_ONE.dup.tap { |notes| notes[2] = %w[E4 F#4] }, first_after: 2250, gap: QUAVER_MS)
      advance_clock(END_OF_RUN_MS)
      assert_loop_board run: 2, streak: 0, verdict: '1 fausse note'

      trigger_click_on('Pause')
    end
    click_on 'Terminer'

    assert_selector 'li.is-clean', exact_text: '100 % à 120 BPM'
    assert_selector 'li.is-failed', exact_text: '100 % à 120 BPM (1 fausse note)'
  end

  # Between two runs of a loop the board says what the last one came to and
  # where, and keeps saying it through the next count-in — with the notes it
  # marked on the score, which used to go as the count-in began. Both go as
  # the music comes back in.
  def test_the_board_says_what_a_run_came_to_through_the_next_count_in
    load_score('steady-quavers.xml', 16)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      # Bar 1 with F♯4 for its fourth quaver, F4.
      play_evenly(BAR_ONE.dup.tap { |notes| notes[3] = 'F#4' }, first_after: COUNT_IN_MS, gap: QUAVER_MS)
      advance_clock(END_OF_RUN_MS)
      verdict = find('[data-testid=board-verdict].is-failed', wait: 2)
      assert_equal '1 fausse note · 1 note manquée', verdict.find('.pt-verdict__headline').text
      assert_equal 'Mes. 1 MD', verdict.find('.pt-verdict__detail').text

      # The pause, then the next run counting in: the verdict and its marks
      # are still up.
      advance_clock(1000)
      assert_selector '.pt-countin__beat.is-now', text: '1', wait: 2
      assert_selector '[data-testid=board-verdict]:not(.is-stale)'
      assert_selector 'svg .vf-notehead.missed-note', count: 1

      advance_clock(COUNT_IN_MS)
      assert_selector '[data-testid=board-verdict].is-stale', wait: 2
      assert_no_selector 'svg .vf-notehead.missed-note'

      trigger_click_on('Pause')
    end
  end

  # ⏸ in a loop is a breath between two goes, not the end of the work
  # (feedback 7f523e16): the run under way goes unjudged, and ▶ takes the loop
  # up at the streak and tempo it had reached. What it was set up with stays as
  # it was until ⏹ ends it.
  def test_a_paused_loop_goes_on_where_it_was
    load_score('two-measures.xml', 2)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      play_loop_runs('C4', 1)
      assert_loop_board run: 1, streak: 1, verdict: 'Propre'

      # Paused in the next run's count-in.
      advance_clock(1000)
      assert_selector '.pt-countin__beat.is-now', text: '1', wait: 2
      trigger_click_on('Pause')
    end

    assert_text 'Reprendre'
    assert_no_text 'Boucle terminée'
    assert_selector '[data-testid=board-goal] .pt-dots__dot.filled', count: 1
    assert_field 'Main gauche', type: 'checkbox', disabled: true
    assert_no_button 'Boucle'

    with_clock_control do
      trigger_click_on('Reprendre')
      play_loop_runs('C4', 1)
      assert_loop_board run: 2, streak: 2, verdict: 'Propre'
      trigger_click_on('Pause')
    end

    click_on 'Terminer'
    assert_text 'Boucle terminée'
    assert_text '2 passages'
    assert_button 'Boucle'
  end

  # A wrong key turns the note it was meant for red, as free play does: a run
  # with two wrong notes used to end all green, the score not saying where
  # they were. Played right after, the note stays red.
  def test_a_wrong_key_leaves_the_note_it_was_meant_for_red
    load_score('steady-quavers.xml', 16)
    start_strict_mode
    pick_passage(1, 1)

    with_clock_control do
      trigger_click_on('Démarrer')
      # F♯4 brushed with E4, the third quaver: F4, the fourth, is the nearest.
      play_evenly(BAR_ONE.dup.tap { |notes| notes[2] = %w[E4 F#4] }, first_after: COUNT_IN_MS, gap: QUAVER_MS)
      advance_clock(END_OF_RUN_MS)
      assert_loop_board run: 1, streak: 0, verdict: '1 fausse note'
      assert_selector 'svg .vf-notehead.missed-note', count: 1
      assert_selector 'svg .vf-notehead.played-note', count: 7
      trigger_click_on('Pause')
    end
  end

  # A note a tie holds asks for no key, but the key that struck the tie has to
  # be still down when it comes round: it then turns green with the rest —
  # it never did (feedback 7cd0121a) — and otherwise off the click's colour.
  # tied-notes.xml: G4 a whole note tied over the bar line to a half, F4
  # struck under it as it comes round.
  def test_a_tied_note_held_turns_green_and_one_let_go_does_not
    load_score('tied-notes.xml', 3)
    start_strict_mode

    with_clock_control do
      trigger_click_on('Démarrer')
      # The count-in, G4 struck and held over the bar line, F4 struck there.
      advance_clock(COUNT_IN_MS)
      simulate_midi_input('ON G4')
      advance_clock(2_000)
      play_note('F4')
      advance_clock(500)
      simulate_midi_input('OFF G4')
      advance_clock(1_000)
    end
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.played-note', count: 3
    assert_no_selector 'svg .vf-notehead.offtempo-note'

    with_clock_control do
      trigger_click_on('Démarrer')
      # G4 let go before the bar line, where the note its tie holds comes round.
      advance_clock(COUNT_IN_MS)
      simulate_midi_input('ON G4')
      advance_clock(1_500)
      simulate_midi_input('OFF G4')
      advance_clock(500)
      play_note('F4')
      advance_clock(1_000)
    end
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.played-note', count: 2
    assert_selector 'svg .vf-notehead.offtempo-note', count: 1
  end

  # With nothing to tally — no loop, no verdict — the band is as tall as its
  # controls: held at the height a verdict takes, it was a tall empty strip
  # around the count (feedback 0982af14).
  def test_a_run_with_no_loop_keeps_the_band_to_its_controls
    load_score('two-measures.xml', 2)
    start_strict_mode
    assert_text 'Cliquez sur une mesure'
    band, controls = page.evaluate_script(<<~JS)
      ['.pt-context', '.pt-band-controls'].map((selector) => document.querySelector(selector).getBoundingClientRect().height)
    JS
    assert_operator band - controls, :<, 24, "The band (#{band}px) should be no taller than its controls (#{controls}px) and their padding"
  end

  # Free play's two switches choose the engine: Métronome alone is a strict
  # run, Boucle alone training, both a strict loop — a passage picked carried
  # from one to the other. Both off is free play.
  def test_the_switches_carry_a_passage_to_the_click_and_back
    load_score('two-measures.xml', 2)
    enter_training_mode
    pick_passage(1, 2)
    assert_selector 'svg rect.measure-click-area.training-range', count: 2

    click_on 'Métronome'
    assert_selector 'button[data-switch="metronome"][aria-pressed="true"]'
    assert_selector 'button[data-switch="loop"][aria-pressed="true"]'
    assert_selector '[data-testid=board-passage]', text: /Boucle\s+1–2/i
    assert_selector 'svg rect.measure-click-area.strict-range', count: 2

    click_on 'Métronome'
    assert_selector 'button[data-switch="metronome"][aria-pressed="false"]'
    assert_selector 'svg rect.measure-click-area.training-range', count: 2

    click_on 'Boucle'
    assert_selector 'button[data-switch="loop"][aria-pressed="false"]'
    assert_no_selector 'svg rect.measure-click-area.training-range'
  end

  # The square marking where a run starts used to stay on the score for the
  # whole run, still sitting on a measure the player had passed bars ago —
  # feedback 945d80b4. It marks where the *next* run begins, so it comes off
  # when one starts, and comes back with the start point a run stopped short
  # keeps.
  def test_the_start_marker_leaves_while_the_run_is_under_way
    load_score('two-measures.xml', 2)
    start_strict_mode

    click_measure(2)
    assert_selector 'svg rect.measure-click-area.strict-start'

    with_clock_control do
      trigger_click_on('Démarrer')
      assert_no_selector 'svg rect.measure-click-area.strict-start'

      trigger_click_on('Pause')
      assert_selector 'svg rect.measure-click-area.strict-start'
    end
  end

  # A count-in is a whole bar in which nothing else on screen moves. Reported as
  # feedback 659acd4e by a player who never noticed there was one — the clicks
  # come out of the device, and she was at the piano.
  def test_the_count_in_is_shown_beat_by_beat
    load_score('chord.xml', 1)
    start_strict_mode

    with_clock_control do
      trigger_click_on('Démarrer')

      # 4/4 at 120 BPM: four beats of 500ms. The first lands on the click; the
      # budget only has to clear it, not reach the second.
      advance_clock(50)
      assert_selector '.pt-countin__beat', count: 4
      assert_selector '.pt-countin__beat.is-now', text: '1'

      advance_clock(500)
      assert_selector '.pt-countin__beat.is-now', text: '2'

      # The band stays, its contents swap back: the score must not move on the
      # downbeat, which is the moment the player is reading it.
      top_before = score_top
      advance_clock(1450)
      assert_no_selector '.pt-countin__beat'
      assert_selector 'svg .vf-notehead.expected-note', wait: 4
      assert_equal top_before, score_top
    end
  end

  # Feedback 0dee8c99: at ♩ = 30 the clicks of the C minor prelude came two
  # seconds apart, eight sixteenths in each. Below ♩ = 60 the click splits the
  # beat (metronomeClick.js); the count on screen stays the beats.
  def test_a_slow_tempo_clicks_the_eighths_too
    load_score('chord.xml', 1)
    start_strict_mode(bpm: 40)
    record_clicks

    with_clock_control do
      trigger_click_on('Démarrer')

      # 4/4 at 40: four beats of 1500ms, a click every 750ms. Stopped short of
      # the downbeat, whose click is the music's.
      advance_clock(5900)
      assert_selector '.pt-countin__beat', count: 4
      assert_selector '.pt-countin__beat.is-now', text: '4'
      assert_equal 8, page.evaluate_script('window.__clicks.length')
    end
  end

  # Feedback 50fbd84d: at ♩ = 30 the Adagio bar of the C minor prelude asked
  # for its sixty-fourths every 117ms, four times quicker than any note before
  # it. The catalog has it played at half the tempo set (`tempi` in
  # scores.json), and a passage of it is counted in at that tempo: at ♩ = 60,
  # a beat every two seconds, clicked every second.
  def test_a_bar_the_catalog_slows_is_counted_in_at_its_own_tempo
    # Under the address the catalog files it at, as the library opens it.
    visit '/score.html?url=scores/Prelude_No._2_BWV_847_in_C_Minor.mxl'
    wait_for_score_render
    # The catalog's name for it, not the file's "Prélude No. 2 in C Minor":
    # the catalog has answered, its tempi with it.
    assert_text 'Prelude No. 2 BWV 847 in C Minor'
    start_strict_mode(bpm: 60)
    pick_passage(34, 34)
    record_clicks

    with_clock_control do
      trigger_click_on('Démarrer')

      advance_clock(1900)
      assert_selector '.pt-countin__beat', count: 4
      assert_selector '.pt-countin__beat.is-now', text: '1'
      assert_equal 2, page.evaluate_script('window.__clicks.length')

      advance_clock(200)
      assert_selector '.pt-countin__beat.is-now', text: '2'
    end
  end

  # The click beats the bar's own beats, counted from its bar lines. Here a 6/8
  # bar at ♩ = 120, two dotted quarters of 750ms, opening on a one-eighth pickup.
  # A quarter-note grid run from the pickup used to click eighths 1, 3 and 5,
  # every one of them an eighth off, after a count-in of three quarters.
  def test_a_six_eight_pickup_comes_in_between_the_clicks_of_its_bar
    open_score('six-eight-pickup', 3)
    start_strict_mode(bpm: 120)
    record_clicks

    with_clock_control do
      trigger_click_on('Démarrer')

      # A bar, then the five eighths of the next before the pickup: the band
      # counts the two beats of each.
      advance_clock(50)
      assert_selector '.pt-countin__beat', count: 2
      assert_selector '.pt-countin__beat.is-now', text: '1'
      advance_clock(2600)
      assert_selector '.pt-countin__beat.is-now', text: '2'
      assert_no_selector 'svg .vf-notehead.expected-note'

      # 2750ms: the pickup, on the sixth eighth.
      advance_clock(150)
      assert_no_selector '.pt-countin__beat'
      assert_selector 'svg .vf-notehead.expected-note', count: 1

      # Past bar 1's second beat, every click so far, by when and how it sounds.
      advance_clock(1000)
      clicks = page.evaluate_script(<<~JS)
        window.__clicks.map(({ at, oscillator }) =>
          [Math.round((at - window.__clicks[0].at) / 10) * 10, oscillator.frequency.value])
      JS
      sounds = { 3200 => :accent, 2400 => :beat }
      assert_equal [[0, :accent], [750, :beat], [1500, :accent], [2250, :beat], [3000, :accent], [3750, :beat]],
                   clicks.map { |at, frequency| [at, sounds.fetch(frequency.round)] }
    end
  end

  # Reported as feedback 91bf6839, on the Minuet in G: "en mode strict les
  # ornements ne sont jamais validés". An ornament is expanded into the notes it
  # is realized with, and strict mode expected none of them — so an ornamented
  # note had no event at all: never lit, never validated, and counted as a wrong
  # note when the player struck it. What the run asks for is the realization the
  # notation determines: those pitches, in that order.
  def test_an_ornament_is_validated_on_the_realization_the_score_writes
    # Mordent on C5 in C major: principal, diatonic lower, principal. Inverted
    # mordent on E5: principal, diatonic upper, principal.
    play_mordent_run(%w[C5 B4 C5], %w[E5 F5 E5])

    assert_text '100 %'
    assert_text '3 sur 3'
    assert_no_text 'fausses notes'
    assert_no_text 'hors tempo'

    # One notehead per written note, the ornaments lit on their principal.
    within('dialog.pt-result-dialog') { click_on 'Fermer' }
    assert_selector 'svg .vf-notehead.played-note', count: 3
  end

  # An ornament is not decoration the player may drop: its notes are written,
  # and a note written and not played is a note missed.
  def test_an_ornament_left_out_is_a_missed_note
    play_mordent_run(%w[C5], %w[E5])

    assert_text '33 %'
    assert_text '2 notes manquées'
    assert_no_text 'fausses notes'
  end

  # Inside an ornament it is the order that is judged, not the clock — the
  # notes are as fast as the fingers go. So the right pitches in the wrong
  # order are wrong notes, and the ornament stays unplayed.
  def test_the_notes_of_an_ornament_are_wrong_in_the_wrong_order
    play_mordent_run(%w[C5 C5 B4], %w[E5 F5 E5])

    assert_text '67 %'
    assert_text '1 note manquée'
    assert_text '1 fausse'
  end

  # The one thing the notation leaves to the player: how many times a trill
  # alternates. Once the written sequence is played, going on between the same
  # two pitches costs nothing, to the end of the note the sign is on.
  def test_a_trill_alternates_as_long_as_the_player_wants
    load_score('trill-ornament.xml', 2)
    start_strict_mode

    # Ab4 (half, trilled) then Eb5 (half). In Eb major the upper neighbour is
    # Bb4: the sequence is Ab4, Bb4, Ab4, and two alternations more here.
    strict_run(expected: { count: 1 }) do
      play_notes(%w[Ab4 Bb4 Ab4 Bb4 Ab4])
      advance_clock(1000)
      play_note('Eb5')
    end

    assert_text '100 %'
    assert_text '2 sur 2'
    assert_no_text 'fausses notes'
  end

  # A trill on a tied note lasts as long as the sound does: into the next
  # bar and to the end of the tie, not only through the first notehead — and
  # the other hand goes on meanwhile.
  def test_a_trill_on_a_tied_note_alternates_to_the_end_of_the_tie
    load_score('tied-trill.xml', 11)
    start_strict_mode

    # Right hand: C5, a whole note tied into a half (3s at 120 BPM), trilled,
    # then E5. Left hand: a quarter every 500ms from the first beat.
    strict_run(expected: { minimum: 1 }) do
      play_notes(%w[C5 C3 D5 C5])
      { 'D3' => %w[D5 C5], 'E3' => %w[D5 C5], 'F3' => %w[D5 C5], 'G3' => %w[D5 C5], 'A3' => %w[D5 C5] }.each do |left, trill|
        advance_clock(500)
        play_notes([left] + trill)
      end

      advance_clock(500)
      play_notes(%w[E5 B3])
      advance_clock(500)
      play_note('C4')
    end

    assert_text '100 %'
    assert_no_text 'fausse'
  end

  # Feedback c586857e: a number input is fine to type a tempo into and awkward
  # to change with a thumb — its spinner is a few pixels tall where it is drawn
  # at all. The field keeps its digits and gains a −/+ pair.
  def test_the_tempo_is_set_by_the_buttons_beside_the_field
    open_two_measures

    click_on 'Métronome'
    fill_in 'strict-bpm', with: '120'
    click_on 'Augmenter le tempo'
    assert_field 'strict-bpm', with: '125'
    2.times { click_on 'Diminuer le tempo' }
    assert_field 'strict-bpm', with: '115'

    # The field is bound to the same bounds the buttons step within, so its
    # arrow keys move the notch they do and neither can drift from the other.
    assert_selector '#strict-bpm[min="20"][max="300"][step="5"]', visible: :all

    # A press stops at the floor rather than stepping past it, and the last
    # notch is short rather than skipped.
    fill_in 'strict-bpm', with: '22'
    click_on 'Diminuer le tempo'
    assert_field 'strict-bpm', with: '20'

    # And a tempo pressed in is the player's for this score, like a typed one.
    wait_for_stored_tempo('/test-fixtures/two-measures.xml', '20', name: 'strictBpm')
  end

  # ▶ on a field emptied to type another tempo, or holding a 0: a click at no
  # tempo at all never came, the run threw as it ended and the band stayed on ⏸.
  # Erased a digit at a time, as on a keyboard: the 11 and the 1 on the way are
  # no tempo the player chose.
  def test_a_run_with_no_tempo_in_the_field_goes_at_the_last_one_kept
    open_two_measures
    start_strict_mode(bpm: 110)
    wait_for_stored_tempo('/test-fixtures/two-measures.xml', '110', name: 'strictBpm')

    [[], ['0']].each do |typed|
      find_field('strict-bpm').send_keys(:end, :backspace, :backspace, :backspace, *typed)
      assert_field 'strict-bpm', with: typed.join
      click_on 'Démarrer'
      assert_text 'Pause'
      click_on 'Pause'
      assert_field 'strict-bpm', with: '110'
    end
  end

  private

  # Every click from here on, in `window.__clicks`: when, and the oscillator it
  # sounds on, whose pitch tells an accent from a beat.
  def record_clicks
    page.execute_script(<<~JS)
      window.__clicks = []
      const create = BaseAudioContext.prototype.createOscillator
      BaseAudioContext.prototype.createOscillator = function () {
        const oscillator = create.call(this)
        window.__clicks.push({ at: performance.now(), oscillator })
        return oscillator
      }
    JS
  end

  def score_top
    page.evaluate_script("document.querySelector('.pt-score-main').getBoundingClientRect().top")
  end

  # From one run of two-measures.xml's bar 1 judged to the downbeat of the next:
  # what is left of the second's pause — the run ended 0.75s after its note —
  # then the count-in.
  NEXT_RUN_MS = 750 + COUNT_IN_MS

  # `times` runs in a row of that bar, a whole note struck as `note`, each
  # judged as it is yielded.
  def play_loop_runs(note, times, first_after: COUNT_IN_MS)
    1.upto(times) do |run|
      advance_clock(run == 1 ? first_after : NEXT_RUN_MS)
      assert_selector 'svg .vf-notehead.expected-note', count: 1, wait: 4
      play_chord([note])
      advance_clock(END_OF_RUN_MS)
      yield run if block_given?
    end
  end

  # The board after a run of the loop at 120 BPM: which run it was, the
  # streak's dots, and what the run came to. Labels are drawn in capitals,
  # which is what visible text reads.
  def assert_loop_board(run:, streak:, verdict:)
    assert_selector '[data-testid=board-verdict]', text: verdict, wait: 2
    assert_selector '[data-testid=board-passage]', text: /Passage #{run} · 120 BPM/i
    assert_selector '[data-testid=board-goal] .pt-dots__dot.filled', count: streak
  end

  def midline_of(selector)
    page.evaluate_script(
      "(() => { const r = document.querySelector('#{selector}').getBoundingClientRect(); return r.top + r.height / 2 })()"
    )
  end

  # steady-quavers.xml's first bar, quavers from C4 up to C5.
  BAR_ONE = %w[C4 D4 E4 F4 G4 A4 B4 C5].freeze

  # One run of mordent-ornament.xml — C5 (mordent), E5 (inverted mordent), G5,
  # a quarter, a quarter and a half — striking `first` and `second` for the two
  # ornamented notes and G5 on the beat after them. What each ornament is worth
  # is left to the caller. Ends on the result modal.
  def play_mordent_run(first, second)
    load_score('mordent-ornament.xml', 3)
    start_strict_mode

    # The ornamented note is expected like any other, which is what was missing.
    strict_run(expected: { count: 1 }) do
      play_notes(first)
      advance_clock(500)
      play_notes(second)
      advance_clock(500)
      play_note('G5')
    end
  end

  # A run nobody plays a note of, every note of it missed. `passage_ms` is how
  # long the passage lasts at the tempo start_strict_mode set, from its first
  # note to its last bar's end: none for a single chord.
  def play_silent_run(passage_ms = 0)
    strict_run { advance_clock(passage_ms) if passage_ms.positive? }
  end
end
