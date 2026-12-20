require_relative 'test_helper'

# By heart (musicxml.js): the notes masked for the piece to be played from
# memory, and the bar under the cursor shown again — a peek — where memory
# fails, counted and filed with the run.
#
# two-measures.xml is one whole note per bar, C4 then D4, right hand.
class ByHeartTest < CapybaraTestBase
  def setup
    reduce_motion
  end

  def test_the_switch_masks_the_notes_and_keeps_the_staves
    open_two_measures
    click_on 'Par cœur'
    assert_selector 'button[data-switch="by-heart"][aria-pressed="true"]'
    assert_no_selector '#score .vf-notehead'
    assert_selector '#score .vf-stavebarline', minimum: 1
    assert_selector '.pt-board__hint', text: 'les notes sont masquées'

    click_on 'Par cœur'
    assert_selector '#score .vf-notehead', count: 2
  end

  # Wrong keys alone show nothing, however many: the player may be about to find
  # the note. The bar shows once they have looked for it long enough. And the
  # on-screen keyboard, which three would bring up otherwise, stays down: it
  # would name the notes.
  def test_wrong_keys_show_the_bar_only_after_a_blank
    open_two_measures
    click_on 'Par cœur'
    with_clock_control do
      %w[E4 F4 G4].each { |note| play_note(note) }
      advance_clock(3500)
      assert_no_selector '#score .vf-notehead'

      advance_clock(1000)
      assert_selector '#score .vf-notehead', count: 1
      assert_selector '[data-testid=board-passage]', text: /coups d’œil\s*1/i
      assert_keyboard_down

      # Found: the cursor moves on, and the bar is masked again.
      play_note('C4')
      advance_clock(100)
      assert_no_selector '#score .vf-notehead'
    end
  end

  # A blank: nothing played past when the next note was due, and its bar
  # shows itself. Before the second attack there is no pace to say when that
  # was, so the wait is the blank alone.
  def test_a_blank_shows_the_bar_under_way
    open_two_measures
    click_on 'Par cœur'
    with_clock_control do
      play_note('C4')
      advance_clock(3500)
      assert_no_selector '#score .vf-notehead'

      advance_clock(1000)
      assert_selector '#score .vf-notehead', count: 1
      assert_selector '[data-testid=board-passage]', text: /coups d’œil\s*1/i
    end
  end

  # The time spent looking in one bar counts for nothing in the next.
  def test_moving_to_another_bar_starts_the_blank_over
    open_two_measures
    click_on 'Par cœur'
    with_clock_control do
      play_note('E4')
      advance_clock(3000)
      click_measure(2)
      play_note('E4')
      advance_clock(3000)
      assert_no_selector '#score .vf-notehead'

      advance_clock(1500)
      assert_selector '#score .vf-notehead', count: 1
    end
  end

  def test_the_band_shows_the_bar_when_asked
    open_two_measures
    click_on 'Par cœur'
    click_on 'Coup d’œil'
    assert_selector '#score .vf-notehead', count: 1
    assert_selector '[data-testid=board-passage]', text: /coups d’œil\s*1/i
  end

  # On a touch screen the app looks for the notehead nearest the finger by
  # itself (fingeringEditor.js), and found the masked ones: a tap to pick the
  # bar opened the fingering pad on a note nobody sees (feedback f69b2bfd).
  def test_a_tap_on_a_masked_note_picks_its_bar
    page.driver.browser.page.command('Emulation.setTouchEmulationEnabled', enabled: true)
    open_two_measures
    click_on 'Par cœur'
    assert_selector '.pt-board__hint', text: 'les notes sont masquées'
    assert_no_selector '#score .vf-notehead'

    tap_beside_second_notehead
    click_on 'Coup d’œil'
    assert_selector '#score .is-peeked[id^="osmd-m1-"] .vf-notehead', count: 1
    assert_no_selector 'dialog#fingeringModal[open]'

    # Shown again, the note takes the tap as it does anywhere else.
    tap_beside_second_notehead
    assert_selector 'dialog#fingeringModal[open]', text: 'ré4'
  end

  # With no note to turn green, the shading says the cursor moved on. To the
  # click the green cursor does.
  def test_the_bar_under_the_cursor_is_shaded_as_the_run_goes
    open_two_measures
    assert_no_selector '#score.shows-current-bar'
    click_on 'Par cœur'
    assert_bar_shaded 1

    play_note('C4')
    assert_bar_shaded 2
    relayout_score
    assert_bar_shaded 2

    click_measure(1)
    assert_bar_shaded 1

    click_on 'Métronome'
    assert_no_selector '#score.shows-current-bar'
  end

  # The run is filed as played by heart, and its results say how much of it
  # came from memory and which bars had to be shown.
  def test_a_run_by_heart_says_so_in_its_results
    open_two_measures
    click_on 'Par cœur'
    click_on 'Coup d’œil'
    play_notes(%w[C4 D4])

    assert_selector 'dialog[open]', text: 'Joué par cœur'
    assert_selector '[data-testid=result-faults] li', text: /1 mesure sur 2 de mémoire\s*mes\. 1/
    wait_for_records('sessions', where: <<~JS.strip)
      record.completedAt
        && record.measures.every((m) => m.attempts.every((a) => a.byHeart))
        && record.measures.find((m) => m.sourceMeasureIndex === 0).attempts[0].peeked
        && !record.measures.find((m) => m.sourceMeasureIndex === 1).attempts[0].peeked
    JS
    wait_for_records('noteLogs', where: "record.e.startsWith('hy') && record.e.includes('k')")
  end

  # A run by heart is ranked among the runs by heart alone: a run read off the
  # score, faster, is no measure of one from memory. Beside each, its peeks,
  # and in the history its chart of its own.
  def test_a_run_by_heart_is_ranked_among_the_runs_by_heart
    open_two_measures
    seed_store('sessions', [run_by_heart(2, peeked: [0, 1]), session_record('read', 'free', noon_days_ago(1), 4_000)])
    click_on 'Par cœur'
    play_notes(%w[C4 D4])

    within('dialog[open]') do
      assert_selector '.pt-playthrough-table tr', count: 2
      assert_selector 'tr.is-current', text: 'sans faute, sans coup d’œil'
      assert_selector 'tr:not(.is-current)', text: 'sans faute, 2 coups d’œil'
      assert_selector '[data-testid=result-records] li', text: 'Record de coups d’œil'
      within('.pt-result-charts .playthrough-chart') do
        assert_text 'Coups d’œil'
        assert_selector 'rect.chart-bar--peeks', count: 1
      end
      click_on 'Close'
    end

    open_history 'Progrès'
    assert_selector '#scoreHistoryModal h3', exact_text: 'Évolution du temps de jeu · par cœur'
    assert_selector '#scoreHistoryModal .playthrough-chart', count: 1
  end

  # To the click too, a run by heart says so, and is ranked among the runs by
  # heart at its tempo: the one read off the score before it is not there.
  # chord.xml is one bar, a C major triad.
  def test_a_run_to_the_click_by_heart_says_so_and_is_ranked_apart
    visit '/score.html?url=/test-fixtures/chord.xml'
    wait_for_score_render(1)
    start_strict_mode
    strict_run { play_chord(%w[C4 E4 G4]) }
    click_on 'Fermer'
    wait_for_records('sessions', where: 'record.completedAt')

    click_on 'Par cœur'
    strict_run(expected: { visible: :all }) { play_chord(%w[C4 E4]) }
    within('dialog.pt-result-dialog') do
      assert_selector 'header', text: 'Joué en mode strict · par cœur'
      assert_selector '.pt-playthrough-table tr', count: 1
      assert_selector 'tr.is-current', text: '67 %'
    end
  end

  # The history's memory map, read off the sessions (memory.js): a bar fills
  # with each day it was played from memory, a bar shown again that day stays
  # where it was. Bar 1 is known, bar 2 a day short, and one of the three
  # runs, with its peek, is no run from memory. Below Répertoire the map waits
  # folded under the status the piece is nearer to, one open at a time.
  def test_the_history_maps_each_bar_by_its_days_from_memory
    open_two_measures
    seed_store('sessions', [run_by_heart(3), run_by_heart(2, peeked: [1]), run_by_heart(1)])
    replay_sessions_into_aggregates

    open_history
    assert_selector '[data-testid="history-status"][open]'
    assert_selector '[data-testid="history-memory"]:not([open])', text: 'Pour passer en Par cœur'
    find('[data-testid="history-memory"] summary').click
    assert_selector '[data-testid="history-status"]:not([open])'

    within('[data-testid="history-memory"][open]') do
      assert_selector '.pt-quest__count', exact_text: '1/2'
      assert_selector 'button.pt-barmap__bar', count: 2
      assert_selector 'button.pt-barmap__bar.is-done[aria-label="Mesure 1 : 3/3 jours par cœur"]'
      assert_selector 'button.pt-barmap__bar:not(.is-done)[aria-label="Mesure 2 : 2/3 jours par cœur"]', exact_text: '2'
      assert_no_selector 'button.pt-barmap__bar.is-today'
      assert_selector '.pt-quest__rules li:not(.is-done)', text: /3 jeux complets par cœur sans coup d’œil, lors de 3 jours différents\s*2\/3/
      assert_selector '.pt-quest__rules li.is-done', text: 'Dont un qui soit le premier jeu complet de sa journée'
      assert_selector '.pt-quest__rules li:not(.is-done)', text: 'Le statut Répertoire'

      # A bar short of it is worked from the map, looped with its notes masked.
      find('button.pt-barmap__bar', text: '2').click
    end

    assert_no_selector 'dialog[open]'
    assert_training_mode_on
    assert_selector 'button[data-switch="by-heart"][aria-pressed="true"]'
    assert_no_selector '#score .vf-notehead'
    wait_for_training_cursor(2)
  end

  # A run just played by heart is on the map as it ends: its bars a day along,
  # marked as today's.
  def test_a_run_by_heart_moves_its_bars_on_the_memory_map
    open_two_measures
    click_on 'Historique'
    assert_no_selector '[data-testid="history-memory"]'
    find('#scoreHistoryModal button[aria-label="Close"]').click

    click_on 'Par cœur'
    play_notes(%w[C4 D4])
    assert_selector 'dialog[open]', text: 'Joué par cœur'
    wait_for_records('aggregates', where: 'record.memory?.runDays.length === 1')

    # The results have a way to the history of their own.
    within('dialog[open]') { click_on 'Historique' }
    find('[data-testid="history-memory"] summary').click
    within('[data-testid="history-memory"][open]') do
      assert_selector '.pt-quest__count', exact_text: '0/2'
      assert_selector 'button.pt-barmap__bar.is-today', count: 2
      assert_selector 'button.pt-barmap__bar[aria-label="Mesure 1 : 1/3 jours par cœur, dont aujourd’hui"]'
      assert_selector '.pt-quest__rules li', text: /lors de 3 jours différents\s*1\/3/
    end
  end

  private

  # A finished run of the two-measure fixture played by heart `days_ago`, its
  # bars in `peeked` (source indices) shown again.
  def run_by_heart(days_ago, peeked: [])
    started = noon_days_ago(days_ago)
    measures = [0, 1].map do |bar|
      attempt = { startedAt: (started + (bar * 5)).iso8601(3), durationMs: 4000, wrongNotes: 0, clean: true, hands: 'both', byHeart: true }
      { sourceMeasureIndex: bar, attempts: [peeked.include?(bar) ? attempt.merge(peeked: true) : attempt] }
    end
    session_record("by-heart-#{days_ago}", 'free', started, 10_000, measures: measures)
  end

  # Has the app count the seeded sessions itself: a row stamped with other
  # rules is replayed from them as the page loads (AGGREGATES_VERSION).
  def replay_sessions_into_aggregates
    seed_store('aggregates', [{ scoreId: '/test-fixtures/two-measures.xml', rulesVersion: 0 }])
    open_two_measures
    wait_for_records('aggregates', where: 'record.rulesVersion > 0 && record.memory')
  end

  def assert_bar_shaded(number)
    assert_selector '#score.shows-current-bar .measure-click-area.current', count: 1
    assert_selector ".measure-click-area.current[data-measure-index='#{number - 1}']"
  end

  # A tap just off the head, which only a touch screen takes for the note. Read
  # at each tap: the band moves the score.
  def tap_beside_second_notehead
    x, y = page.evaluate_script(<<~JS)
      (() => {
        const head = document.querySelectorAll('#score .vf-notehead')[1].getBoundingClientRect()
        return [head.right + 4, head.top + head.height / 2]
      })()
    JS
    page.driver.browser.mouse.click(x: x, y: y)
  end
end
