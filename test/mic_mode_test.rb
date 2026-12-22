require_relative 'test_helper'

# Mic mode: keys heard through the microphone play the score as key presses
# would. The microphone is a synthesised piano here, a few harmonics dying
# away, so what this exercises is the wiring — getUserMedia, the worklet, the
# network in its worker, the note engine — and not the quality of the
# listening, which real takes are for (scripts/mic-captures.mjs).
class MicModeTest < CapybaraTestBase
  def setup
    page.driver.set_cookie('test-env', 'true')
    visit '/score.html'
    # getUserMedia answered by a silent room the test strikes keys in.
    page.execute_script(<<~JS)
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext()
        const room = context.createMediaStreamDestination()
        window.__strike = (keys) => {
          const now = context.currentTime
          for (const hz of keys) for (let h = 1; h <= 6; h++) {
            const partial = context.createOscillator()
            const level = context.createGain()
            partial.frequency.value = hz * h
            level.gain.setValueAtTime(0.05 / h, now)
            level.gain.exponentialRampToValueAtTime(0.00001, now + 2)
            partial.connect(level).connect(room)
            partial.start(now)
            partial.stop(now + 2)
          }
        }
        return room.stream
      }
    JS
  end

  def test_keys_struck_near_the_microphone_play_the_score
    load_score('simple-score.xml', 4)
    listen
    strike('C4')
    assert_selector 'svg .vf-notehead.played-note', count: 1
    strike('E4') # the key before still sounding
    assert_selector 'svg .vf-notehead.played-note', count: 2

    click_on 'Micro actif'
    assert_button 'Mode micro'
  end

  def test_a_chord_is_heard_whole
    load_score('chord.xml', 1)
    listen
    strike('C4', 'E4', 'G4')
    assert_selector 'svg .vf-notehead.played-note', count: 3
  end

  # What a microphone misses, the player has played, and plays on from: the
  # score goes with them, the key left as black as it was.
  def test_a_key_not_heard_does_not_hold_the_score_back
    load_score('simple-score.xml', 4)
    listen
    strike('C4')
    assert_selector 'svg .vf-notehead.played-note', count: 1
    strike('F4') # E4 being owed
    assert_selector 'svg .vf-notehead.played-note', count: 2
    strike('G4')
    assert_text 'Partition terminée'
    assert_selector 'svg .vf-notehead.played-note', count: 3
  end

  private

  def listen
    # The test environment connects the mock keyboard, which hides the mic
    # button: take it away as a keyboard switched off would.
    page.execute_script('Alpine.$data(document.documentElement).bluetoothConnected = false')
    click_on 'Mode micro'
    assert_button 'Micro actif'
  end

  def strike(*notes)
    pitches = notes.map do |note|
      _, midi_note, = parse_midi_notation("ON #{note}")
      440 * 2**((midi_note - 69) / 12.0)
    end
    page.execute_script("window.__strike(#{pitches})")
  end
end
