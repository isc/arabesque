// Browser globals for a suite that runs in node, written once and whole.
//
// A fake with only the members the test at hand happened to need turns every
// other use into a silent no-op: profiles.js walks storage with key(i) and
// length, legacyKeys.js does at import time inside a catch that swallows
// everything, and against a fake without them both simply do nothing — a test
// of removing a profile would remove none of its keys, and pass.
import { vi } from 'vitest'
import { NATIVE_FOREGROUND_EVENT } from '../../../public/js/utils.js'

// The Storage interface: get, set, remove, clear, and the key(i)/length walk.
export function fakeStorage(entries = {}) {
  const store = new Map(Object.entries(entries))
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size
    },
  }
}

// Fresh for the test, and put back before the next one (unstubGlobals in
// vitest.config.js). Each returns the fake it installed.
const install = (name, value) => {
  vi.stubGlobal(name, value)
  return value
}
export const installLocalStorage = (entries) => install('localStorage', fakeStorage(entries))
export const installSessionStorage = (entries) => install('sessionStorage', fakeStorage(entries))

// A document with real event dispatch, visible to start with. The returned
// `setVisibility` changes visibilityState and fires visibilitychange, as the
// browser does when the app goes to the background and comes back; `wake`
// fires what the iOS wrapper dispatches on didBecomeActive.
export function installDocument() {
  const document = install('document', Object.assign(new EventTarget(), { visibilityState: 'visible', cookie: '' }))
  const setVisibility = (state) => {
    document.visibilityState = state
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const wake = () => document.dispatchEvent(new Event(NATIVE_FOREGROUND_EVENT))
  return { document, setVisibility, wake }
}

// Animation frames, `everyMs` after they are asked for, on the timers — fake
// ones under vi.useFakeTimers(), which leaves frames alone in node, having none
// to fake.
export function installAnimationFrames(everyMs = 16) {
  install('requestAnimationFrame', (callback) => setTimeout(() => callback(performance.now()), everyMs))
  install('cancelAnimationFrame', (id) => clearTimeout(id))
}

// The window's page lifecycle, with real event dispatch: `hide` fires
// pagehide — `{ persisted: true }` when the page goes into the back/forward
// cache rather than away — and `show` the pageshow of its coming back.
export function installPage() {
  const page = new EventTarget()
  install('addEventListener', page.addEventListener.bind(page))
  install('removeEventListener', page.removeEventListener.bind(page))
  const fire = (type, persisted) => page.dispatchEvent(Object.assign(new Event(type), { persisted }))
  return { hide: ({ persisted = false } = {}) => fire('pagehide', persisted), show: () => fire('pageshow', true) }
}

// A MIDI input as midi.js reads it.
export const fakePort = (name) => ({ id: name, name, type: 'input', state: 'connected', onmidimessage: null })

// navigator.requestMIDIAccess, answering with these inputs. Returns the access,
// whose onstatechange midi.js sets: calling it is a port turning up.
export function installMIDIAccess(inputs = []) {
  const access = { inputs: new Map(inputs.map((p) => [p.id, p])), outputs: new Map(), onstatechange: null }
  install('navigator', { requestMIDIAccess: async () => access })
  return access
}
