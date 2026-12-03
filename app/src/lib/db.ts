// Shared IndexedDB plumbing for Library files, Library groups, and History
// — one database, three object stores, same schema legacy/unified-tool.js
// used. No server, no shared backend (see CLAUDE.md, Access & ownership).

export const DB_NAME = "wiredCioUnifiedLeadScannerLibrary_v1";
export const DB_VERSION = 26;
export const STORE_LIBRARY = "files";
export const STORE_GROUPS = "groups";
export const STORE_HISTORY = "history";
export const STORE_RULE_OVERRIDES = "ruleOverrides";
export const STORE_TASKS = "tasks";
export const STORE_CONTACTS = "contacts";
export const STORE_PLATFORM_NOTES = "platformNotes";
export const STORE_PROFILE = "profile";
export const STORE_LEAD_LISTS = "leadLists";
export const STORE_SEQUENCES = "sequences";
export const STORE_SEQUENCE_ENROLLMENTS = "sequenceEnrollments";
export const STORE_WEEKLY_GOALS = "weeklyGoals";
export const STORE_USERS = "users";
export const STORE_SEQUENCE_GROUPS = "sequenceGroups";
export const STORE_EMAIL_ACCOUNTS = "emailAccounts";
export const STORE_DISPOSITIONS = "dispositions";
export const STORE_COMPANY_PROFILES = "companyProfiles";
export const STORE_OUTREACH_ATTEMPTS = "outreachAttempts";
/** Every lead ever scanned, from all three scanners — the Library's
 *  source of truth. Keyed by the lead match key (email, else
 *  first-name+company), so re-uploading the same person merges rather
 *  than duplicating. See lib/leadStore.ts. */
export const STORE_LEADS = "leads";
/** Apollo's own sequences and their step funnels — the aggregate half of
 *  campaign oversight. Keyed by sequence name, which is what a synced lead
 *  carries; Apollo's ids never reach a StoredLead. */
export const STORE_APOLLO_FUNNELS = "apolloFunnels";
/** Lead type -> target Apollo sequence. One record, id "routing". */
export const STORE_ROUTING = "routing";
/** Each lead's RAW note text, dated per upload. Kept apart from the lead
 *  store on purpose: CSP notes average ~4,000 characters, and 25,000 of
 *  them inline would ride along in every list render and filter pass. Read
 *  one lead at a time, when its record is opened. */
export const STORE_RAW_NOTES = "rawNotes";
/** Everyone an imported Apollo sync has ever named, matched or not — the
 *  mirror a new upload is checked against. See lib/apolloRoster.ts. */
export const STORE_APOLLO_ROSTER = "apolloRoster";
/** Verifier results per email (catch-all / valid / invalid + score), kept
 *  so an address is paid for once. See lib/deliverability.ts. */
export const STORE_DELIVERABILITY = "deliverability";
/** Deals and sales meetings from HubSpot, Notion and Echo. A lead that
 *  matches one is Account manager only — see lib/engagements.ts. */
export const STORE_ENGAGEMENTS = "engagements";
/** Saved email prompts (subject, system and user prompt, verdict). See lib/emailPrompts.ts. */
export const STORE_EMAIL_PROMPTS = "emailPrompts";
// Scanner 2 — its own stores, so nothing it writes can touch the Lead
// Library, Lists or History that Scanner 1 owns (see lib/scanner2.ts).
export const STORE_SCANNER2_RULESETS = "scanner2RuleSets";
export const STORE_SCANNER2_RUNS = "scanner2Runs";
// Curation decisions, keyed by lead identity rather than by row, so a
// keep/reject survives re-uploading the same list — the same reasoning as
// Scanner 1's sticky crossed-out/disposition state.
export const STORE_SCANNER2_CURATION = "scanner2Curation";
/** The Apollo credit budget — one record, id "apollo-credits". Holds the
 *  monthly cap and every spend, so the running total is derived rather
 *  than stored. See lib/apolloCredits.ts. */
export const STORE_APOLLO_CREDITS = "apolloCredits";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("This browser doesn't support local file storage."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_EMAIL_PROMPTS)) db.createObjectStore(STORE_EMAIL_PROMPTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SCANNER2_RULESETS)) db.createObjectStore(STORE_SCANNER2_RULESETS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SCANNER2_RUNS)) db.createObjectStore(STORE_SCANNER2_RUNS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SCANNER2_CURATION)) db.createObjectStore(STORE_SCANNER2_CURATION, { keyPath: "key" });
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) db.createObjectStore(STORE_LIBRARY, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_GROUPS)) db.createObjectStore(STORE_GROUPS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_HISTORY)) db.createObjectStore(STORE_HISTORY, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_RULE_OVERRIDES)) db.createObjectStore(STORE_RULE_OVERRIDES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_TASKS)) db.createObjectStore(STORE_TASKS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_CONTACTS)) db.createObjectStore(STORE_CONTACTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_PLATFORM_NOTES)) db.createObjectStore(STORE_PLATFORM_NOTES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_PROFILE)) db.createObjectStore(STORE_PROFILE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_LEAD_LISTS)) db.createObjectStore(STORE_LEAD_LISTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SEQUENCES)) db.createObjectStore(STORE_SEQUENCES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SEQUENCE_ENROLLMENTS)) db.createObjectStore(STORE_SEQUENCE_ENROLLMENTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_WEEKLY_GOALS)) db.createObjectStore(STORE_WEEKLY_GOALS, { keyPath: "weekKey" });
      if (!db.objectStoreNames.contains(STORE_USERS)) db.createObjectStore(STORE_USERS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_SEQUENCE_GROUPS)) db.createObjectStore(STORE_SEQUENCE_GROUPS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_EMAIL_ACCOUNTS)) db.createObjectStore(STORE_EMAIL_ACCOUNTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_DISPOSITIONS)) db.createObjectStore(STORE_DISPOSITIONS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_COMPANY_PROFILES)) db.createObjectStore(STORE_COMPANY_PROFILES, { keyPath: "key" });
      if (!db.objectStoreNames.contains(STORE_OUTREACH_ATTEMPTS)) db.createObjectStore(STORE_OUTREACH_ATTEMPTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_LEADS)) db.createObjectStore(STORE_LEADS, { keyPath: "key" });
      if (!db.objectStoreNames.contains(STORE_APOLLO_FUNNELS)) db.createObjectStore(STORE_APOLLO_FUNNELS, { keyPath: "name" });
      if (!db.objectStoreNames.contains(STORE_ROUTING)) db.createObjectStore(STORE_ROUTING, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_RAW_NOTES)) db.createObjectStore(STORE_RAW_NOTES, { keyPath: "key" });
      if (!db.objectStoreNames.contains(STORE_APOLLO_ROSTER)) db.createObjectStore(STORE_APOLLO_ROSTER, { keyPath: "key" });
      if (!db.objectStoreNames.contains(STORE_DELIVERABILITY)) db.createObjectStore(STORE_DELIVERABILITY, { keyPath: "email" });
      if (!db.objectStoreNames.contains(STORE_ENGAGEMENTS)) db.createObjectStore(STORE_ENGAGEMENTS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_APOLLO_CREDITS)) db.createObjectStore(STORE_APOLLO_CREDITS, { keyPath: "id" });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab opening a NEWER version later would otherwise leave
      // this connection blocking it forever. Close on demand so the other
      // tab can upgrade, and tell this one to reload rather than sitting
      // on a dead handle.
      db.onversionchange = () => {
        db.close();
        if (typeof window !== "undefined") {
          window.alert("This app was updated in another tab. Reload this tab to continue.");
        }
      };
      resolve(db);
    };
    // Fires when ANOTHER tab still holds an older version open. Without
    // this handler neither onsuccess nor onerror ever fires and the whole
    // app hangs on its loading state with no message at all — the one
    // storage failure mode that looks like a frozen page rather than an
    // error. Found by the code audit.
    req.onblocked = () =>
      reject(
        new Error(
          "Another tab has an older version of this app open. Close the other tabs and reload."
        )
      );
    req.onerror = () => {
      // A VersionError means THIS build is older than the database already
      // in the browser — a stale cached tab after a store was added. The
      // generic message ("could not open local file storage") reads like
      // data loss; it is only a reload.
      const err = req.error;
      if (err && err.name === "VersionError") {
        reject(new Error("This tab is running an older version of the app. Reload the page to continue — your data is fine."));
        return;
      }
      reject(err || new Error("Could not open local file storage."));
    };
  });
}

// Every call below opens its own fresh connection via openDB() (simplest
// way to share one function across a page that's never tracking a long-
// lived handle) — closed once its transaction settles, either way, so a
// long editing session doesn't accumulate hundreds of open connections,
// and a future DB_VERSION bump isn't stalled behind old open ones.
export async function dbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
    // An aborted transaction fires onabort, NOT onerror — and the most
    // common cause is the browser's storage quota. Closing without
    // settling left the promise pending forever, so an await on a write
    // that failed for lack of space simply hung, with nothing shown
    // anywhere. Reject, and name the quota case so it reads as "out of
    // room" rather than a mystery stall.
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}

// IndexedDB reports a full store as an AbortError/QuotaExceededError on
// the transaction. Neither name means anything to someone looking at a
// lead list, so translate it once, here.
function describeTxError(err: DOMException | null): Error {
  const name = err?.name || "";
  if (name === "QuotaExceededError" || /quota/i.test(err?.message || "")) {
    return new Error(
      "This browser is out of storage for the app, so the change could not be saved. " +
      "Back up from the Lead library, then clear old History imports to free space."
    );
  }
  // DOMException is not an Error subclass in the TS lib types, so just
  // carry its message across rather than trying to narrow it.
  return new Error(err?.message || "The local database rejected the write.");
}

export async function dbPut<T>(storeName: string, entry: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(entry);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    // An aborted transaction fires onabort, NOT onerror — and the most
    // common cause is the browser's storage quota. Closing without
    // settling left the promise pending forever, so an await on a write
    // that failed for lack of space simply hung, with nothing shown
    // anywhere. Reject, and name the quota case so it reads as "out of
    // room" rather than a mystery stall.
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}

/**
 * Write many records in ONE transaction.
 *
 * Every other helper here opens its own connection, which is right for a
 * single task or library file but fatal at lead-store volume: one cycle of
 * the real scanner files is ~37,000 rows, and `dbPut` per row would open
 * 37,000 connections and 37,000 transactions. This opens one of each.
 *
 * Writes are fired without awaiting each request — IndexedDB queues them on
 * the transaction and `oncomplete` only fires once they have all landed, so
 * the single completion handler is the real "all written" signal.
 */
export async function dbBulkPut<T>(storeName: string, entries: T[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const e of entries) store.put(e);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}

/** Many records by key in ONE transaction, in the order asked. */
export async function dbGetMany<T>(storeName: string, keys: string[]): Promise<(T | undefined)[]> {
  if (keys.length === 0) return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const out: (T | undefined)[] = new Array(keys.length);
    keys.forEach((k, i) => { const r = store.get(k); r.onsuccess = () => { out[i] = r.result as T | undefined; }; });
    tx.oncomplete = () => { db.close(); resolve(out); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    // An aborted read fires neither of the above; without this the caller
    // (the note refresh, a lead's raw notes) would wait forever.
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Read was aborted")); };
  });
}

/** One record by key, or undefined. */
export async function dbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => { db.close(); resolve(req.result as T | undefined); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

/**
 * Read-modify-write many records in ONE transaction: for each key, read
 * what is stored, hand it to `merge`, write the result. An upload appends
 * raw notes to thousands of leads at once, and a get+put per lead through
 * separate connections is the 37,000-connection shape dbBulkPut exists to
 * avoid.
 */
export async function dbUpdateMany<T>(
  storeName: string,
  keys: string[],
  merge: (key: string, existing: T | undefined) => T | null,
): Promise<void> {
  if (keys.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const key of keys) {
      const req = store.get(key);
      req.onsuccess = () => {
        const next = merge(key, req.result as T | undefined);
        if (next) store.put(next);
      };
    }
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}

/** Delete many records by key in ONE transaction. */
export async function dbBulkDelete(storeName: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}

export async function dbDelete(storeName: string, id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    // An aborted transaction fires onabort, NOT onerror — and the most
    // common cause is the browser's storage quota. Closing without
    // settling left the promise pending forever, so an await on a write
    // that failed for lack of space simply hung, with nothing shown
    // anywhere. Reject, and name the quota case so it reads as "out of
    // room" rather than a mystery stall.
    tx.onabort = () => { db.close(); reject(describeTxError(tx.error)); };
  });
}
