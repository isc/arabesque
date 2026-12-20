// Shared header chrome — the settings menu and its modals, identical on every page
// that carries it.
//
// Every page of the app gets the exact same menu (load a score, what's new,
// feedback, a link to the data page, language) and the same changelog +
// feedback modals. To keep a single source of truth without a build step or
// HTML-include mechanism, the markup lives here as strings and is injected by
// mountHeaderMenu(), which startAlpine() runs on every page; the Alpine state +
// methods come from the headerMenu() mixin each component spreads in.
//
// NOTE: markup-as-strings is a deliberate departure from this project's
// markup-in-HTML convention, forced by the no-build-step constraint. If a
// bundler is ever added, this should become a proper partial/component.
//
// Page-specific seam (kept out of here): feedbackContext() — extra,
// non-identifying context merged into a report (practice stats on the library,
// current score on the score page).
import { CHANGELOG } from './changelog.js?v=1e2349b26501'
import { startOfLocalDay } from './days.js?v=1e2349b26501'
import { feedbackEnabled, buildBaseContext, submitFeedback, defaultFeedbackEmail } from './feedback.js?v=1e2349b26501'
import { getLang, locale } from './i18n.js?v=1e2349b26501'
import { INSTALL_AVAILABLE_EVENT, installAvailable, promptInstall } from './installPrompt.js?v=1e2349b26501'
import { nativePairingAvailable, openNativePairing } from './midi.js?v=1e2349b26501'
import { keyHintAllowed, storeKeyHintAllowed } from './keyHintSetting.js?v=1e2349b26501'
import { recordError } from './errorLog.js?v=1e2349b26501'
import { openPreviews, previewSlug, previewUrl, previewsWanted, productionUrl } from './previews.js?v=1e2349b26501'

const CHANGELOG_SEEN_KEY = 'arabesque:changelog-seen'
const CHANGELOG_DATE_FORMATTER = new Intl.DateTimeFormat(locale(), {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export function headerMenu() {
  const latest = CHANGELOG[0]?.date
  let seen
  try {
    seen = localStorage.getItem(CHANGELOG_SEEN_KEY)
  } catch {
    seen = null
  }

  return {
    menuOpen: false,
    toggleMenu() {
      this.menuOpen = !this.menuOpen
      if (this.menuOpen && this.previewsShown) this.loadPreviews()
    },
    closeMenu() {
      this.menuOpen = false
    },

    // Escape, on every page: the menu first, then a modal it opened, one a
    // press. Says whether it closed anything, so that a page hands the key on
    // to its own modals only when it did not.
    closeMenuLayer() {
      if (this.menuOpen) this.closeMenu()
      else if (this.showChangelogModal) this.showChangelogModal = false
      else if (this.showFeedbackModal) this.closeFeedback()
      else return false
      return true
    },

    // --- Install (Android / desktop Chrome) ---
    // Read once here for the value the menu is built with; the binding on the
    // anchor below keeps it current. See installPrompt.js for the timing.
    canInstall: installAvailable(),
    install() {
      this.closeMenu()
      promptInstall()
    },

    // --- Pair a MIDI keyboard (iOS wrapper only) ---
    // Read once, like canInstall above: the shim offering the sheet is
    // installed at document start or never (see midi.js). It belongs in the
    // shared menu rather than a page's own header because everywhere else the
    // keyboard is connected in the OS, and there is nothing to offer at all.
    canPairMIDI: nativePairingAvailable(),
    pairMIDI() {
      this.closeMenu()
      openNativePairing()
    },

    // --- On-screen keyboard (keyHintSetting.js) ---
    // In the menu, on every page, because it is the profile's choice rather
    // than the score's; the strip calls this too, to put itself away for good.
    // The strip itself hears it through KEY_HINT_SETTING_EVENT.
    keyHintAllowed: keyHintAllowed(),
    setKeyHintAllowed(allowed) {
      storeKeyHintAllowed(allowed)
      this.keyHintAllowed = allowed
    },

    // --- Branch previews (previews.js) ---
    // Read again each time the menu opens: a pull request opened since the page
    // was is what the player has come to try. undefined until read, null when
    // it could not be.
    previewsShown: previewsWanted(),
    previewSlug,
    previewList: undefined,
    async loadPreviews() {
      this.previewList = await openPreviews()
    },
    openPreview(slug) {
      location.assign(previewUrl(slug))
    },
    leavePreview() {
      location.assign(productionUrl())
    },

    // --- Changelog ("Nouveautés") ---
    changelog: CHANGELOG,
    showChangelogModal: false,
    hasUnseenChangelog: !!latest && seen !== latest,

    openChangelog() {
      this.menuOpen = false
      this.showChangelogModal = true
      // Opening the changelog clears the "unseen" flag until the next entry.
      if (latest) {
        try {
          localStorage.setItem(CHANGELOG_SEEN_KEY, latest)
        } catch {
          /* localStorage unavailable: the dot just stays until next visit */
        }
      }
      this.hasUnseenChangelog = false
    },

    formatChangelogDate(iso) {
      return CHANGELOG_DATE_FORMATTER.format(startOfLocalDay(iso))
    },

    // Entries carry their items per language ({ fr: [...], en: [...] }),
    // falling back to English when a translation is missing.
    changelogItems(entry) {
      return entry.items?.[getLang()] ?? entry.items?.en ?? []
    },

    // --- Feedback ---
    feedbackEnabled,
    showFeedbackModal: false,
    feedback: { message: '', email: '' },
    feedbackStatus: 'idle', // 'idle' | 'sending' | 'sent' | 'error'
    feedbackError: '',
    // A picture of the screen the modal is covering — captureViewport's
    // `{ image, capture }` — or null when the capture could not be made.
    // Attached by default and shown in the form, so it is never a surprise —
    // the checkbox opts out.
    feedbackShot: null,
    feedbackShotWanted: true,

    async openFeedback() {
      this.feedback = { message: '', email: defaultFeedbackEmail() }
      this.feedbackStatus = 'idle'
      this.feedbackError = ''
      this.feedbackShot = null
      this.feedbackShotWanted = true
      this.menuOpen = false
      this.showFeedbackModal = true
      // Loaded and run only here: both pages carry this menu, and next to no
      // visit ever opens the form. Nothing waits on the result — null,
      // from a capture that failed or a browser that could not make one, simply
      // means the form offers no picture and the report goes as words alone.
      const { captureViewport } = await import('./screenshot.js?v=1e2349b26501')
      this.feedbackShot = await captureViewport()
    },

    // The picture goes when the dialog does: it is a few hundred kB of data URL
    // on a component that outlives the form, and the next report makes its own.
    closeFeedback() {
      this.showFeedbackModal = false
      this.feedbackShot = null
    },

    async sendFeedback() {
      const message = this.feedback.message.trim()
      if (!message || this.feedbackStatus === 'sending') return
      this.feedbackStatus = 'sending'
      this.feedbackError = ''
      const shot = this.feedbackShotWanted ? this.feedbackShot : null
      try {
        await submitFeedback({
          message,
          email: this.feedback.email,
          screenshot: shot?.image,
          context: {
            ...(await buildBaseContext()),
            ...(this.feedbackContext?.() ?? {}),
            // How the picture was drawn (drawSettled in screenshot.js).
            ...(shot && { capture: shot.capture }),
          },
        })
        this.feedbackStatus = 'sent'
      } catch (err) {
        recordError(err, 'Feedback could not be sent')
        this.feedbackStatus = 'error'
        this.feedbackError = err.message || String(err)
      }
    },
  }
}

// The settings trigger + popover. Replaces a [data-menu-slot] placeholder so it lands
// exactly where each page wants it in the header.
const TRIGGER_HTML = `
<div class="pt-popover-anchor"
     @${INSTALL_AVAILABLE_EVENT}.window="canInstall = $event.detail"
     @click.outside="closeMenu()">
  <button type="button" class="pt-icon-button pt-changelog-btn" data-icon="settings" :aria-pressed="menuOpen" :aria-label="$t('menu.open')" @click="toggleMenu()">
    <span class="pt-changelog-dot" x-show="hasUnseenChangelog" aria-hidden="true"></span>
  </button>
  <div class="pt-popover" x-show="menuOpen" x-cloak>
    <div class="pt-popover__section">
      <a href="score.html" class="pt-menu-item" @click="closeMenu()" data-icon="file" x-text="$t('library.loadScore')">Charger une partition</a>
      <button type="button" class="pt-menu-item" x-show="canInstall" @click="install()" data-icon="smartphone" x-text="$t('menu.install')">Installer l'application</button>
      <button type="button" class="pt-menu-item" x-show="canPairMIDI" @click="pairMIDI()" data-icon="piano" x-text="$t('score.connectMidi')">Connecter clavier MIDI</button>
      <button type="button" class="pt-menu-item" @click="openChangelog()" data-icon="sparkles">
        <span x-text="$t('library.changelog')">Nouveautés</span>
        <span class="pt-menu-dot" x-show="hasUnseenChangelog" aria-hidden="true"></span>
      </button>
      <button type="button" class="pt-menu-item" x-show="feedbackEnabled" @click="openFeedback()" data-icon="message" x-text="$t('library.feedback')">Avis</button>
      <a href="practice.html" class="pt-menu-item" @click="closeMenu()" data-icon="calendar" x-text="$t('menu.practice')">Assiduité</a>
      <a href="data.html" class="pt-menu-item" @click="closeMenu()" data-icon="data" x-text="$t('menu.data')">Données</a>
      <a href="support.html" class="pt-menu-item" @click="closeMenu()" data-icon="support" x-text="$t('menu.support')">Assistance</a>
      <a href="privacy.html" class="pt-menu-item" @click="closeMenu()" data-icon="lock" x-text="$t('menu.privacy')">Confidentialité</a>
    </div>
    <hr />
    <div class="pt-popover__section">
      <h4 x-text="$t('menu.language')">Langue</h4>
      <div class="pt-segmented" role="group" aria-label="Language">
        <button type="button" data-set-lang="fr">FR</button>
        <button type="button" data-set-lang="en">EN</button>
      </div>
    </div>
    <hr />
    <div class="pt-popover__section">
      <h4 x-text="$t('score.keyHintAria')">Clavier d’aide</h4>
      <div class="pt-segmented" role="group" :aria-label="$t('score.keyHintAria')">
        <button type="button" :aria-pressed="String(keyHintAllowed)" @click="setKeyHintAllowed(true)" x-text="$t('menu.keyHintAllowed')">Si besoin</button>
        <button type="button" :aria-pressed="String(!keyHintAllowed)" @click="setKeyHintAllowed(false)" x-text="$t('menu.keyHintNever')">Jamais</button>
      </div>
    </div>
    <hr x-show="previewsShown" />
    <div class="pt-popover__section" x-show="previewsShown">
      <h4 x-text="$t('previews.heading')">Préversions</h4>
      <!-- First of the section: below the list of previews it fell past the bottom
           of the menu on an iPad held sideways, where nothing says it scrolls. -->
      <a href="dev/mic-capture.html" class="pt-menu-item" data-icon="mic" x-text="$t('previews.micCapture')">Prise pour le mode micro</a>
      <a href="dev/mic-keys.html" class="pt-menu-item" data-icon="mic" x-text="$t('previews.micKeys')">Accords au micro (essai)</a>
      <button type="button" class="pt-menu-item" x-show="previewSlug" @click="leavePreview()" x-text="$t('previews.production')">↩︎ Version publiée</button>
      <template x-for="preview in previewList ?? []" :key="preview.slug">
        <button type="button" class="pt-menu-item pt-preview-item" :aria-current="String(preview.slug === previewSlug)" @click="openPreview(preview.slug)">
          <span class="pt-preview-item__number" x-text="'#' + preview.number"></span>
          <span x-text="preview.title"></span>
        </button>
      </template>
      <small class="pt-hint" x-show="previewList?.length === 0" x-text="$t('previews.none')"></small>
      <small class="pt-hint" x-show="previewList === null" x-text="$t('previews.unavailable')"></small>
    </div>
  </div>
</div>`

// The changelog and feedback dialogs, appended to <body> (inside the page's
// <html x-data> root, so the bindings resolve against the component).
const MODALS_HTML = `
<dialog class="pt-changelog-dialog" :open="showChangelogModal">
  <article>
    <header>
      <p><strong x-text="$t('library.changelog')">Nouveautés</strong></p>
      <button :aria-label="$t('common.close')" rel="prev" data-icon="x" @click="showChangelogModal = false"></button>
    </header>
    <div class="pt-modal-body">
      <template x-for="entry in changelog" :key="entry.date">
        <section class="pt-changelog-entry">
          <h4 x-text="formatChangelogDate(entry.date)"></h4>
          <ul>
            <template x-for="(item, i) in changelogItems(entry)" :key="i">
              <li x-text="item"></li>
            </template>
          </ul>
        </section>
      </template>
    </div>
  </article>
</dialog>
<dialog :open="showFeedbackModal">
  <article>
    <header>
      <p><strong x-text="$t('feedback.title')">Votre avis</strong></p>
      <button :aria-label="$t('common.close')" rel="prev" data-icon="x" @click="closeFeedback()"></button>
    </header>
    <div class="pt-modal-body">
    <template x-if="feedbackStatus === 'sent'">
      <div>
        <p x-text="$t('feedback.thanks')">Merci, c’est bien reçu !</p>
        <footer>
          <button type="button" @click="closeFeedback()" x-text="$t('common.close')">Fermer</button>
        </footer>
      </div>
    </template>
    <template x-if="feedbackStatus !== 'sent'">
      <form @submit.prevent="sendFeedback()">
        <p class="pt-feedback-intro" x-text="$t('feedback.intro')"></p>
        <label>
          <span x-text="$t('feedback.messageLabel')">Message</span>
          <textarea x-model="feedback.message" rows="6" maxlength="5000" required :disabled="feedbackStatus === 'sending'" :placeholder="$t('feedback.messagePlaceholder')"></textarea>
        </label>
        <label>
          <span x-text="$t('feedback.emailLabel')">E-mail (facultatif)</span>
          <input type="email" x-model="feedback.email" maxlength="320" :disabled="feedbackStatus === 'sending'" :placeholder="$t('feedback.emailPlaceholder')" />
          <small x-text="$t('feedback.emailHint')"></small>
        </label>
        <template x-if="feedbackShot">
          <div class="pt-feedback-shot">
            <label>
              <input type="checkbox" x-model="feedbackShotWanted" :disabled="feedbackStatus === 'sending'" />
              <span x-text="$t('feedback.screenshotLabel')">Joindre l’image de l’écran</span>
            </label>
            <img class="pt-feedback-shot__preview" x-show="feedbackShotWanted" :src="feedbackShot.image" :alt="$t('feedback.screenshotAlt')" />
          </div>
        </template>
        <small class="pt-feedback-privacy" x-text="$t('feedback.privacy')"></small>
        <p x-show="feedbackStatus === 'error'" role="alert" class="pt-feedback-error">
          <span x-text="$t('feedback.error')">L'envoi a échoué.</span>
          <span x-text="feedbackError"></span>
        </p>
        <footer>
          <button type="submit" :aria-busy="feedbackStatus === 'sending'" :disabled="!feedback.message.trim() || feedbackStatus === 'sending'" x-text="$t('feedback.send')">Envoyer</button>
        </footer>
      </form>
    </template>
    </div>
  </article>
</dialog>`

// Inject the shared chrome, as one of the mounts startAlpine() runs first
// (alpineBoot.js): Alpine has to find its bindings, and i18n its FR/EN buttons.
export function mountHeaderMenu() {
  const slot = document.querySelector('[data-menu-slot]')
  if (slot) slot.outerHTML = TRIGGER_HTML
  document.body.insertAdjacentHTML('beforeend', MODALS_HTML)
}
