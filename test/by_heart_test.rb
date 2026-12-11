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

  # Two wrong keys for one note show its bar, and the on-screen keyboard,
  # which three would bring up otherwise, stays down: it would name the notes.
  def test_two_wrong_keys_show_the_bar_and_count_a_peek
    open_two_measures
    click_on 'Par cœur'
    with_clock_control do
      play_note('E4')
      advance_clock(100)
      assert_no_selector '#score .vf-notehead'

      play_note('F4')
      play_note('G4')
      # Alpine reveals from a timer of its own.
      advance_clock(100)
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

  # The wrong keys tried in one bar count for nothing in the next.
  def test_moving_to_another_bar_starts_the_wrong_keys_over
    open_two_measures
    click_on 'Par cœur'
    with_clock_control do
      play_note('E4')
      click_measure(2)
      play_note('E4')
      advance_clock(100)
      assert_no_selector '#score .vf-notehead'

      play_note('F4')
      advance_clock(100)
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
end
