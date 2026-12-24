require_relative 'test_helper'

# The year-at-a-glance grid on practice.html: one square per day, coloured by
# how long that day was practised.
class PracticeCalendarTest < CapybaraTestBase
  def setup
    # Opening the page once is what creates the IndexedDB stores; seeding
    # before that would create an empty database the app can never upgrade.
    visit '/practice.html'
    seed_store('sessions', calendar_sessions)
    seed_aggregates(calendar_aggregates)
    visit '/practice.html'
  end

  def test_calendar_renders_a_full_year_of_days
    assert_text 'Assiduité'
    # 53 columns of 7, whatever the year: the grid starts on the Monday on or
    # before 1 January and runs to 31 December.
    assert_selector '.pt-calendar__week', minimum: 52
    assert_selector '.pt-calendar__day[data-level]', minimum: 364
  end

  # Each month's name sits over the first column it starts. A label wider than
  # a column used to widen that column's slot, so every month drifted further
  # right than the one before — December by more than a month's worth of weeks.
  def test_month_labels_sit_over_their_own_column
    assert_selector '.pt-calendar__month', text: /\S/, minimum: 12
    offsets = evaluate_script(<<~JS)
      (() => {
        const weeks = document.querySelectorAll('.pt-calendar__week')
        return [...document.querySelectorAll('.pt-calendar__month')].flatMap((label, index) =>
          label.textContent.trim()
            ? [Math.round(label.getBoundingClientRect().left - weeks[index].getBoundingClientRect().left)]
            : [])
      })()
    JS
    assert_equal [0] * 12, offsets
  end

  def test_the_menu_offers_feedback
    open_menu
    assert_button 'Avis'
  end

  def test_stats_summarise_the_year
    show_practice_year
    # Three separate days, 5 + 20 + 45 minutes, none of them consecutive.
    assert_selector '.pt-stat dd', count: 5
    assert_equal ['3', '1h 10m', '3', '0 jours', '1 jour'], all('.pt-stat dd').map(&:text)
  end

  def test_darker_squares_mark_longer_days
    show_practice_year
    within('.pt-calendar__cells') do
      assert_selector ".pt-calendar__day[data-level='1']", count: 1 # 5 min
      assert_selector ".pt-calendar__day[data-level='2']", count: 1 # 20 min
      assert_selector ".pt-calendar__day[data-level='3']", count: 1 # 45 min
      assert_no_selector ".pt-calendar__day[data-level='4']"
    end
  end

  def test_clicking_a_day_lists_what_was_played
    show_practice_year
    longest_day = ".pt-calendar__cells .pt-calendar__day[data-level='3']"
    find(longest_day).click

    within('.pt-practice-day') do
      assert_text 'Nocturne op. 9 no 2 · Chopin'
      assert_text '45m 0s'
    end

    # Clicking the same square again closes the panel.
    find(longest_day).click
    assert_no_selector '.pt-practice-day'
  end

  # A day read before opens at once, one that was not after its read: opened
  # one after the other, the slow one landed under the other's date.
  def test_the_day_opened_last_is_the_one_listed
    show_practice_year
    listed = page.evaluate_async_script(<<~JS)
      const done = arguments[arguments.length - 1]
      const app = Alpine.$data(document.documentElement)
      const [first, , last] = app.weeks.flat().filter((day) => day.level > 0)
      app.openDay(last)
        .then(() => Promise.all([app.openDay(first), app.openDay(last)]))
        .then(() => done(app.selectedEntries.map((entry) => entry.totalPracticeTimeMs)))
    JS
    assert_equal [45 * 60_000], listed
  end

  # Below the calendar, the displayed year month by month, the latest first:
  # the pieces worked in each, two exercises of a collection as the one piece
  # the library lists, opened on the exercise played last.
  def test_the_year_is_summed_up_month_by_month
    seed_store('sessions', [
      calendar_session(Time.new(practice_year, 4, 2, 18, 0, 0), 10, 'hanon-1', score_id: HANON_1),
      calendar_session(Time.new(practice_year, 4, 2, 19, 0, 0), 5, 'hanon-2', score_id: HANON_2),
      calendar_session(Time.new(practice_year, 4, 9, 19, 0, 0), 15, 'hanon-3', score_id: HANON_2)
    ])
    visit '/practice.html'
    # This year has no practice, and the months follow the year shown.
    assert_selector '.pt-calendar__day[data-today="true"]'
    assert_no_selector '.pt-practice-months'

    show_practice_year
    months = all('.pt-practice-months .pt-journal__day', count: 2)
    assert_equal ["Avril #{practice_year}", "Mars #{practice_year}"], months.map { |month| month.find('h3').text }
    within(months[0]) do
      assert_selector '.pt-journal__day-header small', text: '30m 0s · 2 jours'
      assert_selector '.pt-journal__entry', count: 1
      assert_link 'Le Pianiste virtuose (1re partie) · Hanon', href: /Hanon_Le_Pianiste_Virtuose_Ex_02\.mxl/
      assert_selector '.pt-journal__entry small', text: '30m 0s · 2 jours · 3 lectures complètes'
    end
    within(months[1]) do
      assert_link 'Nocturne op. 9 no 2 · Chopin'
      assert_selector '.pt-journal__entry small', text: '1h 10m · 3 jours · 3 lectures complètes'
    end
  end

  def test_journal_sidebar_links_to_the_calendar
    visit '/library.html'
    click_link 'Voir l’année →'

    assert_current_path '/practice.html'
    assert_text 'Assiduité'
  end

  private

  HANON_1 = 'scores/Hanon_Le_Pianiste_Virtuose_Ex_01.mxl'
  HANON_2 = 'scores/Hanon_Le_Pianiste_Virtuose_Ex_02.mxl'

  # Last year: every day of it has happened, and the calendar refuses to open
  # one that hasn't. This year would not do — from 1 January to 4 March, the
  # March squares below lie in the future, and the suite failed there every year.
  def practice_year
    Time.now.year - 1
  end

  # The page opens on this year, and the practice is last year's.
  def show_practice_year
    click_button 'Année précédente'
    assert_selector '.pt-yearnav__year', text: practice_year.to_s
  end

  # Three practised days, at three different intensities.
  def calendar_sessions
    [[Time.new(practice_year, 3, 1, 19, 0, 0), 5], [Time.new(practice_year, 3, 3, 19, 0, 0), 20],
     [Time.new(practice_year, 3, 5, 19, 0, 0), 45]]
      .each_with_index.map { |(started_at, minutes), index| calendar_session(started_at, minutes, "calendar-#{index}") }
  end

  def calendar_session(started_at, minutes, id, score_id: 'scores/nocturne.mxl')
    ended_at = (started_at + (minutes * 60)).iso8601(3)
    attempt = { startedAt: started_at.iso8601(3), durationMs: minutes * 60_000, wrongNotes: 0, clean: true }
    {
      id: id,
      scoreId: score_id,
      mode: 'free',
      totalMeasures: 1,
      startedAt: started_at.iso8601(3),
      endedAt: ended_at,
      playthroughStartedAt: started_at.iso8601(3),
      completedAt: ended_at,
      measures: [{ sourceMeasureIndex: 0, attempts: [attempt] }]
    }
  end

  # The day panel reads titles off the aggregates, as the journal does.
  def calendar_aggregates
    [{ scoreId: 'scores/nocturne.mxl', scoreTitle: 'Nocturne op. 9 no 2', composer: 'Chopin',
       status: 'perfectionnement', totalPracticeTimeMs: 4_200_000, practiceDays: [] }]
  end
end
