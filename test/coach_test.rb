require_relative 'test_helper'

# The coach's sitting (coach.js): the piece played cold, the passages that run
# calls for drilled, the piece played again, and the two runs set side by side
# at the end. Any step can be passed.
#
# broken-chords.xml is two bars of semiquavers in 4/4 (see plaque_test.rb).
class CoachTest < CapybaraTestBase
  BAR_1 = %w[C4 E4 G4 E4 C4 E4 G4 E4 C4 F4 A4 F4 C4 F4 A4 F4].freeze
  BAR_2 = %w[B3 D4 G4 D4 B3 D4 G4 D4 C4 E4 G4 E4 C4 E4 G4 E4].freeze

  def test_a_sitting_goes_from_the_cold_run_to_the_drills_to_the_control_run
    open_score('broken-chords', 32)
    click_on 'Coach'
    assert_selector 'button[data-mode=coach][aria-pressed=true]'
    assert_selector '[data-testid=board-passage]', text: /Séance · étape 1 sur 3\s*À froid/i
    assert_text 'Jouez le morceau en entier'

    # Cold, stalling on bar 2's second note: the passage the drills take up.
    with_clock_control do
      play_evenly(BAR_1 + BAR_2.take(1))
      play_evenly(BAR_2.drop(1), first_after: 1_400)
    end
    find('dialog[open] button[aria-label="Close"]').click

    assert_selector '.pt-coach-step', text: 'Séance · étape 2 sur 3'
    assert_selector '[data-testid=board-passage]', text: /Passage 1 sur 1/i
    assert_no_selector '.pt-reinforce-badge'
    click_on 'Passer'

    assert_selector '[data-testid=board-passage]', text: /Séance · étape 3 sur 3\s*Contrôle/i
    with_clock_control { play_evenly(BAR_1 + BAR_2) }
    within('dialog[open]') do
      assert_text 'Séance terminée'
      # The stall the cold run held is gone. (Not the time: a clock the test
      # drove runs away once let go, and the control run is timed across it.)
      assert_selector '[data-testid=coach-summary] tr', text: /Trous\s*1 trou\s*sans trou\s*mieux/
      assert_text 'Pas de chantier mené à son terme.'
    end
    # The sitting is over: free play again.
    assert_selector 'button[data-mode=free][aria-pressed=true]'
    assert_no_selector '.pt-coach-step'
  end

  # With no run behind it there is nothing to drill: the sitting goes from the
  # cold run straight to the control one, and passing that ends it with what
  # little it came to.
  def test_each_step_can_be_passed
    open_score('broken-chords', 32)
    click_on 'Coach'
    click_on 'Passer'
    assert_selector '[data-testid=board-passage]', text: /Séance · étape 3 sur 3\s*Contrôle/i

    click_on 'Passer'
    within('dialog[open]') do
      assert_text 'Séance terminée'
      assert_text 'Pas de chantier mené à son terme.'
    end
    assert_selector 'button[data-mode=free][aria-pressed=true]'
  end

  # A tab leaves the sitting, as it leaves any mode — the one it is played in
  # included.
  def test_a_tab_leaves_the_sitting
    open_score('broken-chords', 32)
    click_on 'Coach'
    assert_text 'Jouez le morceau en entier'

    click_on 'Libre'
    assert_selector 'button[data-mode=free][aria-pressed=true]'
    assert_no_text 'Jouez le morceau en entier'
    assert_no_selector '[data-testid=board-passage]'
  end
end
