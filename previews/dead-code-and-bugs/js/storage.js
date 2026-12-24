import { scopedKey, listProfiles, pruneRemovedProfileKeys, SCOPE_SEPARATOR } from './profiles.js?v=b27d2e12bb85'
import { recordError, watchStall } from './errorLog.js?v=b27d2e12bb85'

// Each profile has a database of its own, named from this (profiles.js). The
// main profile's is the bare name — the one this device had before profiles.
const DB_BASE_NAME = 'arabesque'
// The name the database carried before the app was renamed. Its contents are
// moved over on first open (see readLegacyDatabase) so nobody has to re-import
// a backup.
const LEGACY_DB_NAME = 'piano-trainer'
export const DB_VERSION = 7
const FINGERINGS_STORE = 'fingerings'
const CIRCLES_STORE = 'circles'
const SESSIONS_STORE = 'sessions'
const AGGREGATES_STORE = 'aggregates'
const NOTE_LOGS_STORE = 'noteLogs'
const KEPT_NOTE_LOGS_STORE = 'keptNoteLogs'
const DELETED_SESSIONS_STORE = 'deletedSessions'

// Without `synced` in a backup: it is this device's own exchange with the
// server, as meaningless to another device as its last-sync time.
const withoutSynced = ({ synced, ...record }) => record

// The kinds of data a profile keeps, a store each: how its records are keyed,
// what they are looked up by, and how a backup carries them, under the store's
// own name. Whatever goes over every store — creating them, moving the
// pre-rename database, exporting a backup — reads this list, so a store added
// here is in all of them, once DB_VERSION is raised: the upgrade is what
// creates it where the database already exists. storage.test.js holds a
// backup to restoring every store it carries, which is what makes sync.js's
// importBackup learn a new one. Backups made outside the app write the same
// keys: landing-video/capture/fetch-backup.mjs and scripts/demo/seed.js.
const STORE_DEFS = [
  { name: FINGERINGS_STORE, keyPath: 'scoreUrl', toBackup: withoutSynced },
  // The notes circled on a score, each with the few words of a reminder ('' for
  // none), kept as fingerings are (noteMaps below) but in a store of their own
  // rather than as a second map in the fingering record. That record is written
  // whole by code that knows only fingerings: by a build from before circles,
  // which a branch preview's production twin is, on the same database, and so
  // is an iPad that has not reloaded yet — its sync writes back what it read
  // with its own fields alone, and would drop the circles. By the translation
  // of keys from before #350 too (migrateFingeringRecord), which circles, born
  // after, never need. And fingerings are what a score can be given
  // (scripts/import-fingerings.mjs), where a circle is the player's own.
  { name: CIRCLES_STORE, keyPath: 'scoreUrl', toBackup: withoutSynced },
  { name: SESSIONS_STORE, keyPath: 'id', indexes: ['scoreId', 'startedAt'] },
  // Derived from the sessions, and rebuilt from them on import: a backup's
  // copy only lends its names (sync.js).
  { name: AGGREGATES_STORE, keyPath: 'scoreId' },
  // Every key played, a segment of a session's at a time (noteLog.js), until
  // the server has it. Kept out of a backup: it is raw material for the
  // analysis, megabytes of it, where a backup is the practice history — and
  // this store only holds what is not on the server yet, the last weeks at
  // most.
  { name: NOTE_LOGS_STORE, keyPath: 'id', backup: false },
  // Segments the server has, kept here for the analysis of the score they
  // were played on (noteLogAnalysis.js): moved over once pushed, or fetched
  // from the server for the sessions another device played. Out of a backup
  // for the same reason, and only a score's last sessions' (keepScoreNoteLogs
  // in noteLog.js).
  { name: KEPT_NOTE_LOGS_STORE, keyPath: 'id', backup: false },
  // The ids of the sessions a player took back (deleteSessions), kept for good
  // so that no sync, pull or backup brings one back. Out of a backup: what a
  // backup is made from no longer holds them.
  { name: DELETED_SESSIONS_STORE, keyPath: 'id', backup: false },
]
export const STORES = STORE_DEFS.map((def) => def.name)
// The stores kept as maps of notes per score (noteMaps), which sync.js
// reconciles alike.
export const NOTE_MAPS = [FINGERINGS_STORE, CIRCLES_STORE]
const BACKUP_DEFS = STORE_DEFS.filter((def) => def.backup !== false)
// What an operation fails with when the connection under it is gone rather
// than the operation being wrong: InvalidStateError from transaction() on a
// connection the browser has closed ("The database connection is closing"),
// UnknownError from a request the loss cut off ("Connection to Indexed
// Database server lost"). See withDb.
const CONNECTION_LOST = new Set(['InvalidStateError', 'UnknownError'])

// An operation that neither succeeds nor fails is recorded for a report once
// it has stalled (errorLog.js). One at a time: every operation on the same
// stores queues behind a hung one.
const STALL_MS = 5000
const stalls = {}

const watched = (what, promise) =>
  watchStall(promise, { what: `IndexedDB ${what}`, where: 'Storage', ms: STALL_MS, gate: stalls })

// The version a record of `field` new to this device last exchanged with the
// server: none, and nothing in it. sync.js merges the server's copy against
// it, so what was entered here joins what other devices entered first rather
// than replacing it.
export const neverSynced = (field) => ({ [field]: {}, updatedAt: -1 })

// A session's segments, by their ids — `<session id>:<n>` (noteLog.js): ';'
// sorts right after ':'. Read back in their order, which a string key does
// not keep past the ninth.
const sessionRange = (sessionId) => IDBKeyRange.bound(`${sessionId}:`, `${sessionId};`, false, true)
const segmentNumber = (id) => Number(id.slice(id.lastIndexOf(':') + 1))

// The records of `store` under `keys`, a key with none left out.
async function getMany(store, keys) {
  return (await Promise.all(keys.map((key) => promisifyRequest(store.get(key))))).filter(Boolean)
}

// The ids of the note log segments held, sent or not: all of them, or `id`
// alone if it is one.
async function heldIds(pending, kept, id) {
  return (await Promise.all([pending, kept].map((store) => promisifyRequest(store.getAllKeys(id))))).flat()
}

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

function promisifyTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve
    // The failed request's error: transaction.error is only set by the abort
    // that follows this event, and withDb needs the name.
    transaction.onerror = (event) => reject(event.target.error)
    // An abort with no request left to fail fires nothing else.
    transaction.onabort = () => reject(transaction.error ?? new DOMException('The transaction was aborted', 'AbortError'))
  })
}

function putAllToStore(transaction, storeName, items) {
  if (!items || !Array.isArray(items)) return 0
  const store = transaction.objectStore(storeName)
  for (const item of items) {
    store.put(item)
  }
  return items.length
}

// Everything the pre-rename database holds, or null when there is nothing to
// move. indexedDB.databases() is the only way to ask whether a database exists
// without creating an empty one as a side effect — and creating one here would
// make every future first-time visitor pay for a database they never had.
// Browsers that can run this app at all (Web MIDI, or the iOS wrapper's
// WKWebView) support it; anywhere else we simply start fresh.
async function readLegacyDatabase() {
  if (!indexedDB.databases) return null
  const existing = await indexedDB.databases()
  if (!existing.some((entry) => entry.name === LEGACY_DB_NAME)) return null

  // No version passed: this opens the database as it stands, never upgrading it.
  const legacy = await promisifyRequest(indexedDB.open(LEGACY_DB_NAME))
  const names = STORES.filter((name) => legacy.objectStoreNames.contains(name))
  const data = {}
  if (names.length > 0) {
    const transaction = legacy.transaction(names, 'readonly')
    for (const name of names) {
      data[name] = await promisifyRequest(transaction.objectStore(name).getAll())
    }
  }
  legacy.close()
  return data
}

// `inCache` is initStorage's: whether the page is in the back/forward cache.
async function openDatabase(name, inCache) {
  // Only the main profile's database descends from the pre-rename one: a
  // second profile starts empty by definition.
  const legacy = name === DB_BASE_NAME ? await readLegacyDatabase() : null
  // Only a database we just created may be filled from the old one: if this
  // browser already has data under the new name, it is the newer of the two.
  let created = false

  const database = await new Promise((resolve, reject) => {
    // A page left while its upgrade is still running can be frozen into the
    // back/forward cache with the upgrade half done, and Chrome keeps every
    // later open of the database waiting behind it — no blocked event, no
    // error, forever: the next page's score never drew. So no upgrade runs on
    // a page in the cache. One under way when the pagehide comes is abandoned;
    // one that would start after it — Chrome dispatches upgradeneeded in the
    // moment between the pagehide and the freeze — is abandoned before it
    // begins; and an open asked for after it is not sent at all, since its
    // upgrade could begin after the freeze, where no line of this page runs to
    // abandon it. In each case the open waits for the page to come back from
    // the cache (initStorage's pageshow listener, registered first, has said
    // so by then); a page that never comes back has nothing waiting on it. Not
    // a rejection: nothing on a page being left would catch it, and it would
    // land in the errors a feedback report carries.
    const open = () => {
      if (inCache()) return globalThis.addEventListener('pageshow', open, { once: true })
      const request = indexedDB.open(name, DB_VERSION)
      let abandoned = false

      request.onerror = () => {
        if (abandoned) globalThis.addEventListener('pageshow', open, { once: true })
        else if (request.error?.name === 'VersionError') openAsItStands()
        else reject(request.error)
      }
      request.onsuccess = () => resolve(request.result)
      // Another page holds the database at an older version and has not let
      // go: the upgrade, and this page with it, waits until it does.
      request.onblocked = () => recordError(new Error(`IndexedDB open of version ${DB_VERSION} blocked by another connection`), 'Storage')

      request.onupgradeneeded = (event) => {
        const upgrade = request.transaction
        const abandon = () => {
          try {
            upgrade.abort()
            abandoned = true
          } catch {
            /* Over already. An upgrade is finished a moment before its complete
               event is dispatched, and abort() throws in between ("The
               transaction has finished"): nothing but the throw can tell the page
               so, the complete event being the first sign it gets. */
          }
        }
        if (inCache()) return abandon()

        created ||= event.oldVersion === 0
        const database = event.target.result
        for (const { name, keyPath, indexes = [] } of STORE_DEFS) {
          if (database.objectStoreNames.contains(name)) continue
          const store = database.createObjectStore(name, { keyPath })
          for (const index of indexes) store.createIndex(index, index, { unique: false })
        }
        // (Optional: there is no page to leave where the unit tests run.)
        globalThis.addEventListener?.('pagehide', abandon)
        const settled = () => globalThis.removeEventListener?.('pagehide', abandon)
        upgrade.addEventListener('complete', settled)
        upgrade.addEventListener('abort', settled)
      }
    }
    // A newer build has upgraded the database past DB_VERSION: a branch
    // preview, served from the same origin and so on the same database. A
    // version only ever adds stores (STORE_DEFS), so every store this build
    // knows is there: it is opened as it stands, rather than refused with a
    // VersionError that left production without its data until the branch
    // shipped.
    const openAsItStands = () => {
      const request = indexedDB.open(name)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
    }
    open()
  })

  if (legacy) {
    if (created) {
      const transaction = database.transaction(STORES, 'readwrite')
      for (const [name, items] of Object.entries(legacy)) putAllToStore(transaction, name, items)
      await promisifyTransaction(transaction)
    }
    // Dropped only once its contents are safely committed under the new name.
    indexedDB.deleteDatabase(LEGACY_DB_NAME)
  }

  return database
}

// Drops the databases of profiles this device no longer lists — removed here,
// or removed elsewhere and learnt by sync — and the keys scoped to them. Done
// on the way in rather than at removal time: a profile removed while its own
// page is open cannot drop the database that page holds, and the next open
// can. Only ever another profile's database, never the one being opened: a
// page keeps its own even once a sync has learnt it was removed, and the next
// page, on another profile, drops it. Best effort, and nobody waits for it: a
// browser without indexedDB.databases() keeps the orphans, which cost nothing.
async function pruneProfileStorage() {
  pruneRemovedProfileKeys()
  if (!indexedDB.databases) return
  const known = new Set([scopedKey(DB_BASE_NAME), ...listProfiles().map((p) => scopedKey(DB_BASE_NAME, p.id))])
  for (const { name } of await indexedDB.databases()) {
    if (name?.startsWith(DB_BASE_NAME + SCOPE_SEPARATOR) && !known.has(name)) indexedDB.deleteDatabase(name)
  }
}

export function initStorage() {
  // The open, held as the promise rather than as its result, so that a caller
  // arriving while it is still in flight joins it instead of starting one of
  // its own — legacy migration and deleteDatabase included. They do arrive
  // together: the score page reads its fingerings while the practice tracker
  // starts up. Dropped if the open fails, so a later call may try again.
  let dbReady = null

  function ensureDb() {
    dbReady ??= watched('open', openDatabase(scopedKey(DB_BASE_NAME), () => inCache))
      .then((db) => {
        pruneProfileStorage().catch(() => {})
        // Storage left best-effort is what a browser clears first when the
        // disk fills up, the whole origin at once: the journal of a player who
        // never signed in, the fingerings not synced yet. Asked at every open,
        // which costs nothing once granted; Chrome and Safari answer without a
        // prompt, from how the site is used, and Firefox asks once.
        globalThis.navigator?.storage?.persist?.().catch(() => {})
        return db
      })
      .catch((error) => {
        dbReady = null
        throw error
      })
    return dbReady
  }

  // What cuts each operation under way short, and a promise pending while the
  // page is in the back/forward cache (see withDb) — read as a flag where an
  // answer is needed at once (openDatabase).
  const underWay = new Set()
  let shown = Promise.resolve()
  let inCache = false
  globalThis.addEventListener?.('pagehide', (event) => {
    if (!event.persisted) return
    inCache = true
    shown = new Promise((resolve) => {
      const show = () => {
        inCache = false
        resolve()
      }
      globalThis.addEventListener('pageshow', show, { once: true })
    })
    for (const cut of underWay) cut()
  })

  // A page keeps its connection for as long as it lives, and in the iOS app
  // that is days: the app is suspended and woken, never reloaded. WebKit does
  // not keep a connection that long — when iOS reclaims the process serving
  // IndexedDB, every connection is closed under the page, and each transaction
  // after that fails. Held for good, the dead connection failed every read
  // until the page was reloaded by hand: the library woke up with its practice
  // columns empty (feedback be332d4d). So an operation that fails on a lost
  // connection drops it and runs once more on a fresh one; concurrent failures
  // on the same connection share that one reopen.
  //
  // A page put in the back/forward cache is frozen as it stands, and so is
  // any transaction it has under way: WebKit commits one only once its page
  // has dispatched the events of its requests, which a page in the cache never
  // does. And WebKit runs one transaction at a time over a whole database, so
  // every other page waited behind it for as long as the page stayed there —
  // the library, opened from a score that was still writing as it was left
  // (endSession, the note log), never got its practice data until the app was
  // quit (feedback 35e475a4, 0467f65c). So a page going into the cache aborts
  // the operations it has under way and starts nothing more until it is shown
  // again, when what was cut short runs again. A page being unloaded is left
  // alone: its transactions end with it. (An upgrade is abandoned on any
  // pagehide, by openDatabase, for a reason of Chrome's.)
  //
  // `operation` is given a transaction over `stores` (a name or a list).
  async function withDb(stores, mode, operation) {
    await shown
    const what = `${mode} ${[stores].flat().join(', ')}`
    const run = async (db) => {
      const transaction = db.transaction(stores, mode)
      let cutShort = false
      const cut = () => {
        try {
          transaction.abort()
          cutShort = true
        } catch {
          /* Over already: its requests answered, its commit on the way. */
        }
      }
      underWay.add(cut)
      try {
        return await watched(what, operation(transaction))
      } catch (error) {
        if (!cutShort) throw error
        await shown
        return run(db)
      } finally {
        underWay.delete(cut)
      }
    }
    const ready = ensureDb()
    const db = await ready
    try {
      return await run(db)
    } catch (error) {
      if (!CONNECTION_LOST.has(error?.name)) throw error
      if (dbReady === ready) {
        dbReady = null
        db.close()
      }
      return run(await ensureDb())
    }
  }

  function withStore(storeName, mode, operation) {
    return withDb(storeName, mode, (transaction) => operation(transaction.objectStore(storeName)))
  }

  function dbGet(storeName, key) {
    return withStore(storeName, 'readonly', (store) => promisifyRequest(store.get(key)))
  }

  // Every record, or with `index` those whose key there matches `query` (a
  // value or an IDBKeyRange).
  function dbGetAll(storeName, { index, query } = {}) {
    return withStore(storeName, 'readonly', (store) => promisifyRequest((index ? store.index(index) : store).getAll(query)))
  }

  // A store's keys, and nothing else of it: the whole history reads as
  // megabytes, its keys as a few kilobytes.
  function dbGetAllKeys(storeName) {
    return withStore(storeName, 'readonly', (store) => promisifyRequest(store.getAllKeys()))
  }

  // The records under `keys`, in one transaction; a key with none is left out.
  function dbGetMany(storeName, keys) {
    return withStore(storeName, 'readonly', (store) => getMany(store, keys))
  }

  // Both note log stores in one transaction — the segments still to send and
  // those kept — resolved once it has committed, with what `operation` did.
  function withNoteLogStores(mode, operation) {
    return withDb([NOTE_LOGS_STORE, KEPT_NOTE_LOGS_STORE], mode, async (transaction) => {
      // Together, so that when a request fails, the transaction's own failure
      // that follows has somewhere to go.
      const [result] = await Promise.all([
        operation(transaction.objectStore(NOTE_LOGS_STORE), transaction.objectStore(KEPT_NOTE_LOGS_STORE)),
        promisifyTransaction(transaction),
      ])
      return result
    })
  }

  function dbPut(storeName, data) {
    return withStore(storeName, 'readwrite', (store) => promisifyRequest(store.put(data)))
  }

  // One record per score, `{ scoreUrl, [field]: { [note key]: value },
  // updatedAt, synced }`, the field named as the store. A score with no record
  // yet gets one that has never met the server (neverSynced). A fingering
  // record written before `synced` existed carries none, and is left to its
  // own rule (sync.js).
  function noteMaps(field) {
    const get = async (scoreUrl) => (await dbGet(field, scoreUrl)) || { scoreUrl, [field]: {}, synced: neverSynced(field) }

    async function update(scoreUrl, updateFn) {
      const record = await get(scoreUrl)
      // Edited as a copy: a record a sync wrote back holds one map for both
      // its notes and `synced` (IndexedDB stores the two references as one
      // object), and an edit in place would move the version the next sync
      // merges against along with it.
      record[field] = { ...record[field] }
      updateFn(record[field])
      record.updatedAt = Date.now()
      await dbPut(field, record)
    }

    return {
      get,

      set: (scoreUrl, noteKey, value) =>
        update(scoreUrl, (notes) => {
          notes[noteKey] = value
        }),

      remove: (scoreUrl, noteKey) =>
        update(scoreUrl, (notes) => {
          delete notes[noteKey]
        }),

      getAll: () => dbGetAll(field),

      // Overwrite a whole record.
      put: (record) => dbPut(field, record),

      // Overwrite records, each only if the stored one still carries the stamp
      // it was read with (`read`, 0 for none), all read and written in one
      // transaction: a writer that read a record earlier — sync writing back
      // what it exchanged, the score page translating old keys — must not
      // write over a note entered since.
      putIfUnchanged: (entries) =>
        withStore(field, 'readwrite', (store) =>
          Promise.all(entries.map(async ({ record, read }) => {
            const stored = await promisifyRequest(store.get(record.scoreUrl))
            if ((stored?.updatedAt ?? 0) === read) await promisifyRequest(store.put(record))
          }))),
    }
  }

  return {
    init: ensureDb,

    // Per score, a map from a note's fingering key to what the player put on
    // it — a fingering, a circle's reminder — in the store of that name, whose
    // record carries it under the same name (noteMaps).
    fingerings: noteMaps(FINGERINGS_STORE),
    circles: noteMaps(CIRCLES_STORE),

    // Sessions methods
    async saveSession(session) {
      await dbPut(SESSIONS_STORE, session)
      return session
    },

    async getSession(id) {
      return (await dbGet(SESSIONS_STORE, id)) || null
    },

    getSessions(scoreId = null) {
      return dbGetAll(SESSIONS_STORE, scoreId ? { index: 'scoreId', query: scoreId } : {})
    },

    getSessionIds() {
      return dbGetAllKeys(SESSIONS_STORE)
    },

    // The sessions of `ids`; an id with none is left out.
    getSessionsById(ids) {
      return dbGetMany(SESSIONS_STORE, ids)
    },

    // The sessions started from `from` up to, not including, `to` (Dates).
    // `startedAt` is always an ISO string in UTC, so its index sorts by time.
    getSessionsStartedBetween(from, to) {
      return dbGetAll(SESSIONS_STORE, { index: 'startedAt', query: IDBKeyRange.bound(from.toISOString(), to.toISOString(), false, true) })
    },

    // Aggregates methods
    async saveAggregate(aggregate) {
      await dbPut(AGGREGATES_STORE, aggregate)
      return aggregate
    },

    async getAggregate(scoreId) {
      return (await dbGet(AGGREGATES_STORE, scoreId)) || null
    },

    // The rows of `scoreIds`; a score with none is left out.
    getAggregates(scoreIds) {
      return dbGetMany(AGGREGATES_STORE, scoreIds)
    },

    async getAllAggregates() {
      return (await dbGetAll(AGGREGATES_STORE)) || []
    },

    // Sessions taken back, gone with the notes played in them. Their ids stay,
    // for sync.js to carry to the other devices.
    deleteSessions(ids) {
      return withDb([SESSIONS_STORE, NOTE_LOGS_STORE, KEPT_NOTE_LOGS_STORE, DELETED_SESSIONS_STORE], 'readwrite', (transaction) => {
        for (const id of ids) {
          transaction.objectStore(SESSIONS_STORE).delete(id)
          transaction.objectStore(NOTE_LOGS_STORE).delete(sessionRange(id))
          transaction.objectStore(KEPT_NOTE_LOGS_STORE).delete(sessionRange(id))
          transaction.objectStore(DELETED_SESSIONS_STORE).put({ id })
        }
        return promisifyTransaction(transaction)
      })
    },

    getDeletedSessionIds() {
      return dbGetAllKeys(DELETED_SESSIONS_STORE)
    },

    // Every store a backup carries, each under its own name (see STORE_DEFS).
    async exportBackup() {
      const backup = { exportDate: new Date().toISOString() }
      for (const { name, toBackup = (record) => record } of BACKUP_DEFS) {
        backup[name] = (await dbGetAll(name)).map(toBackup)
      }
      return backup
    },

    // Sessions from elsewhere — a backup's, a sync's pull — that this device
    // neither has yet nor had taken back, by id, in one transaction. Resolves
    // to how many were new.
    importSessions(sessions) {
      return withDb([SESSIONS_STORE, DELETED_SESSIONS_STORE], 'readwrite', async (transaction) => {
        const keys = (name) => promisifyRequest(transaction.objectStore(name).getAllKeys())
        const known = new Set((await Promise.all([keys(SESSIONS_STORE), keys(DELETED_SESSIONS_STORE)])).flat())
        const imported = putAllToStore(transaction, SESSIONS_STORE, sessions.filter((s) => !known.has(s.id)))
        await promisifyTransaction(transaction)
        return imported
      })
    },

    // Note logs methods (noteLog.js): every segment in NOTE_LOGS_STORE is one
    // the server does not have yet, every one in KEPT_NOTE_LOGS_STORE one it
    // has.
    saveNoteLog(segment) {
      return dbPut(NOTE_LOGS_STORE, segment)
    },

    // Unless one is held under the same id already, sent or not.
    addNoteLog(segment) {
      return withNoteLogStores('readwrite', async (pending, kept) => {
        if ((await heldIds(pending, kept, segment.id)).length === 0) pending.put(segment)
      })
    },

    // The segments' ids, and nothing else of them: their sessions are in them.
    getNoteLogIds() {
      return dbGetAllKeys(NOTE_LOGS_STORE)
    },

    getNoteLogsById(ids) {
      return dbGetMany(NOTE_LOGS_STORE, ids)
    },

    // The server has them: from the segments to send to those kept, in one
    // transaction, so that none is ever in both or in neither.
    keepNoteLogs(ids) {
      return withNoteLogStores('readwrite', async (pending, kept) => {
        for (const segment of await getMany(pending, ids)) kept.put(segment)
        for (const id of ids) pending.delete(id)
      })
    },

    // Segments fetched from the server.
    saveKeptNoteLogs(segments) {
      return withNoteLogStores('readwrite', (pending, kept) => {
        for (const segment of segments) kept.put(segment)
      })
    },

    // The segments of each of these sessions, sent or not, in order: an array
    // per session, as noteLogAnalysis.js reads one.
    getNoteLogsOfSessions(sessionIds) {
      return withNoteLogStores('readonly', (pending, kept) => {
        const read = (store, id) => promisifyRequest(store.getAll(sessionRange(id)))
        return Promise.all(
          sessionIds.map(async (id) =>
            (await Promise.all([read(kept, id), read(pending, id)])).flat().sort((a, b) => segmentNumber(a.id) - segmentNumber(b.id)),
          ),
        )
      })
    },

    // The ids of every segment held, sent or not.
    getHeldNoteLogIds() {
      return withNoteLogStores('readonly', (pending, kept) => heldIds(pending, kept))
    },

    // The kept segments of these sessions: the server still has them.
    deleteKeptNoteLogsOfSessions(sessionIds) {
      return withNoteLogStores('readwrite', (pending, kept) => {
        for (const id of sessionIds) kept.delete(sessionRange(id))
      })
    },

    // The segments of the sessions started before `epochMs`, sent or not, by
    // their ids, which open on it (noteLog.js).
    deleteNoteLogsBefore(epochMs) {
      return withNoteLogStores('readwrite', (pending, kept) => {
        const before = IDBKeyRange.upperBound(String(epochMs), true)
        pending.delete(before)
        kept.delete(before)
      })
    },

    // Swap the whole aggregates store for `aggregates`, in one transaction.
    // Aggregates are derived from sessions, and a rebuild replaces them all:
    // nothing reads a store half cleared, half written.
    replaceAggregates(aggregates) {
      return withDb(AGGREGATES_STORE, 'readwrite', (transaction) => {
        transaction.objectStore(AGGREGATES_STORE).clear()
        putAllToStore(transaction, AGGREGATES_STORE, aggregates)
        return promisifyTransaction(transaction)
      })
    },
  }
}
