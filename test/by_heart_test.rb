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

  private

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
