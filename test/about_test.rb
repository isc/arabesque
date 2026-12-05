require_relative 'test_helper'

# The About window (public/js/about.js): the catalog's note on a piece, its
# composer and how to practise it, with bar links that unfold the bars they
# name (public/js/scoreExcerpt.js).
class AboutTest < CapybaraTestBase
  def test_the_note_opens_on_the_piece_and_a_bar_link_unfolds_its_bars
    visit '/score.html?url=scores/Prelude_No._2_BWV_847_in_C_Minor.mxl'
    wait_for_score_render

    find('button.pt-about-button').click
    within('#aboutModal') do
      assert_text 'Clavier bien tempéré'
      click_button 'Le compositeur'
      assert_text 'Jean-Sébastien Bach'
      click_button 'Le travailler'

      # One bar: both staves of bar 28 and nothing else, its number printed.
      click_button 'Presto'
      assert_selector '.pt-bar-excerpt svg .vf-measure', count: 2
      assert_selector '.pt-bar-excerpt svg text', text: '28'
      # The bars alone: none of the title block the file carries.
      assert_no_selector '.pt-bar-excerpt svg text', text: 'BWV'
      assert_selector '.pt-bar-link[aria-expanded="true"]', text: 'Presto'
      # The page's own sheet keeps its click areas: an extract draws none.
      assert_no_selector '.pt-bar-excerpt .measure-click-area'

      click_button 'Presto'
      assert_no_selector '.pt-bar-excerpt'
      assert_selector '.pt-bar-link[aria-expanded="false"]', text: 'Presto'
    end
    find('body').send_keys(:escape)
    assert_no_selector '#aboutModal[open]'
  end

  # The dialog centres its card: one that changed height with the tab would
  # move its tabs out from under the pointer.
  def test_the_window_keeps_its_place_from_tab_to_tab
    visit '/score.html?url=scores/Prelude_No._2_BWV_847_in_C_Minor.mxl'
    wait_for_score_render

    find('button.pt-about-button').click
    card_box = -> { evaluate_script("(({ top, bottom }) => [top, bottom])(document.querySelector('#aboutModal article').getBoundingClientRect())") }
    within('#aboutModal') do
      assert_text 'Clavier bien tempéré'
      opened = card_box.call
      click_button 'Le compositeur'
      assert_text 'Jean-Sébastien Bach'
      assert_equal opened, card_box.call
      click_button 'Le travailler'
      click_button 'Presto'
      assert_selector '.pt-bar-excerpt svg .vf-measure', count: 2
      assert_equal opened, card_box.call
    end
  end

  # A pickup bar is numbered 0 in its file, and a link names bars by those
  # numbers: Für Elise's theme starts on it.
  def test_a_link_from_the_pickup_bar_draws_it
    visit '/score.html?url=scores/Fur_Elise_fingered.mxl'
    wait_for_score_render

    find('button.pt-about-button').click
    within('#aboutModal') do
      click_button 'Le thème'
      assert_selector '.pt-bar-excerpt svg .vf-measure', count: 10
    end
  end

  # A theme starts on its upbeat: a link from the first full bar draws the
  # pickup before it too, the Nocturne's B♭ ahead of bar 1.
  def test_a_link_from_the_first_full_bar_draws_its_pickup
    visit '/score.html?url=scores/Chopin_-_Nocturne_Op_9_No_2_E_Flat_Major.mxl'
    wait_for_score_render

    find('button.pt-about-button').click
    within('#aboutModal') do
      click_button 'm. 1–4'
      assert_selector '.pt-bar-excerpt svg .vf-measure', count: 10
    end
  end

  def test_a_score_without_a_note_has_no_about_button
    visit '/score.html?url=scores/Swan_Lake.mxl'
    wait_for_score_render

    assert_selector 'button.pt-about-button', visible: :hidden
  end
end
