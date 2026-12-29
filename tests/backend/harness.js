import vm from 'node:vm';
import crypto from 'node:crypto';
import { bundleBackend } from '../../scripts/bundle-backend.js';

const CACHE_VALUE_MAX_BYTES = 100 * 1024;
// Real CacheService stores UTF-8; a lone surrogate would not survive it.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

function formatDate(date, tz, pattern) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  if (pattern === 'yyyy-MM-dd') return day;
  if (pattern === 'yyyy-MM-dd HH:mm:ss') return `${day} ${parts.hour}:${parts.minute}:${parts.second}`;
  throw new Error(`formatDate: unsupported pattern ${pattern}`);
}

function toBytes(input) {
  return Array.from(typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input));
}

// Apps Script returns signed bytes (-128..127).
function signed(buf) {
  return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
}

function makeUtilities() {
  return {
    computeHmacSha256Signature: (value, key) =>
      signed(crypto.createHmac('sha256', Buffer.from(toBytes(key))).update(Buffer.from(toBytes(value))).digest()),
    base64EncodeWebSafe: (input) => Buffer.from(toBytes(input)).toString('base64url'),
    // Real Apps Script requires '=' padding on decode.
    base64DecodeWebSafe: (str) => {
      if (String(str).length % 4 !== 0) throw new Error('Input is not a valid base64 string (missing padding)');
      return signed(Buffer.from(str, 'base64url'));
    },
    newBlob: (bytes) => ({
      getDataAsString: () => Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))).toString('utf8')
    }),
    formatDate,
    getUuid: () => crypto.randomUUID()
  };
}

function makeProps(initial) {
  const store = { ...initial };
  return {
    store,
    getProperty: (k) => (k in store ? store[k] : null),
    setProperty: (k, v) => { store[k] = String(v); }
  };
}

function makeCache() {
  const store = new Map();
  const put = (k, v) => {
    if (Buffer.byteLength(String(v), 'utf8') > CACHE_VALUE_MAX_BYTES) {
      throw new Error('Argument too large: value');
    }
    if (LONE_SURROGATE.test(String(v))) throw new Error('Invalid value: lone surrogate');
    store.set(k, String(v));
  };
  return {
    store,
    get: (k) => (store.has(k) ? store.get(k) : null),
    getAll: (keys) => Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)])),
    put: (k, v) => put(k, v),
    putAll: (obj) => { for (const [k, v] of Object.entries(obj)) put(k, v); },
    remove: (k) => { store.delete(k); }
  };
}

// Models how Range.setValues treats a plain string like typed input:
// a leading apostrophe marks text (the apostrophe itself is not stored);
// otherwise number-, percent-, boolean- and short-date-looking strings are converted.
function sheetsParse(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  const t = v.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  if (/^[+-]?(\d+\.?\d*|\.\d+)%$/.test(t)) return Number(t.slice(0, -1)) / 100;
  if (/^(true|false)$/i.test(t)) return t.toUpperCase() === 'TRUE';
  const md = /^(\d{1,2})\/(\d{1,2})$/.exec(t);
  if (md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= 31) {
    return new Date(Date.UTC(2026, +md[1] - 1, +md[2]) - 7 * 3600 * 1000);
  }
  return v;
}

function makeSpreadsheet(sheets, ctxRef, toasts, { backgrounds = {}, timeZone = 'Asia/Bangkok', name = 'Sheet' } = {}) {
  const ss = { readCount: 0, writeCount: 0, lastWrite: null, tabs: {}, backgrounds: {} };
  // Dates cross into the vm context as context Dates so `instanceof Date` works there.
  const intoCtx = (v) => (v instanceof Date ? new ctxRef.ctx.Date(v.getTime()) : v);
  const addTab = (tabName, rows, fills) => {
    let data = rows.map((r) => r.slice());
    ss.tabs[tabName] = data;
    ss.backgrounds[tabName] = (fills || []).map((r) => r.slice());
    ss[tabName] = {
      getName: () => tabName,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      clear: () => { data.length = 0; },
      getRange: (r, c, nr, nc) => ({
        getValues: () => {
          ss.readCount++;
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) {
              const v = (data[r - 1 + i] || [])[c - 1 + j];
              row.push(v === undefined ? '' : intoCtx(v));
            }
            out.push(row);
          }
          return out;
        },
        // Unfilled cells read as white, like the real Range.getBackgrounds().
        getBackgrounds: () => {
          const fill = ss.backgrounds[tabName];
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) row.push((fill[r - 1 + i] || [])[c - 1 + j] || '#ffffff');
            out.push(row);
          }
          return out;
        },
        setValues: (vals) => {
          ss.writeCount++;
          ss.lastWrite = vals.map((vr) => vr.slice());
          vals.forEach((vr, i) => {
            const target = (data[r - 1 + i] = data[r - 1 + i] || []);
            vr.forEach((v, j) => { target[c - 1 + j] = sheetsParse(v); });
          });
        }
      })
    };
    return ss[tabName];
  };
  for (const [tabName, rows] of Object.entries(sheets)) addTab(tabName, rows, backgrounds[tabName]);
  ss.getSheetByName = (n) => ss[n] && n in ss.tabs ? ss[n] : null;
  ss.insertSheet = (n) => {
    if (n in ss.tabs) throw new Error(`A sheet with the name "${n}" already exists.`);
    return addTab(n, []);
  };
  ss.getName = () => name;
  ss.getSpreadsheetTimeZone = () => timeZone;
  ss.toast = (message, title) => { toasts.push([message, title]); };
  ss.getActiveSpreadsheet = () => ss;
  return ss;
}

// ui.prompt / ui.alert answers are scripted: ui.prompts holds { button, text } and ui.alerts holds button names, used in order.
// An alert answer may be a function: it is called while the dialog is open (to change the Sheet) and returns the button.
// An alert with only an OK button answers OK without using the script; any other unscripted dialog throws.
function makeUi(script, menus, uiCalls) {
  const ButtonSet = { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO', YES_NO_CANCEL: 'YES_NO_CANCEL' };
  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', CLOSE: 'CLOSE' };
  return {
    ButtonSet,
    Button,
    createMenu: (title) => {
      const menu = { title, items: [] };
      const chain = {
        addItem: (caption, fn) => { menu.items.push([caption, fn]); return chain; },
        addToUi: () => { menus.push(menu); }
      };
      return chain;
    },
    prompt: (title, message, buttons) => {
      uiCalls.push(['prompt', title, message, buttons]);
      if (!script.prompts.length) throw new Error('ui.prompt called without a scripted answer');
      const { button = 'OK', text = '' } = script.prompts.shift();
      return { getSelectedButton: () => button, getResponseText: () => text };
    },
    alert: (...args) => {
      const [title, message, buttons] = args.length >= 2 ? args : [null, args[0], undefined];
      uiCalls.push(['alert', title, message, buttons]);
      if (buttons === undefined || buttons === ButtonSet.OK) return Button.OK;
      if (!script.alerts.length) throw new Error('ui.alert called without a scripted answer');
      const answer = script.alerts.shift();
      return typeof answer === 'function' ? answer() : answer;
    }
  };
}

// Drive iterators: hasNext() / next(), over a snapshot.
function iterate(items) {
  const rest = items.slice();
  return {
    hasNext: () => rest.length > 0,
    next: () => {
      if (!rest.length) throw new Error('Cannot retrieve the next object: iterator has reached the end.');
      return rest.shift();
    }
  };
}

// folders: [{ name, trashed, files: [{ name, created: ms, trashed }] }]. Like the real DriveApp,
// lookups by name and folder listings include trashed items.
function makeDrive(folders, ctxRef, now) {
  const drive = { folders: [] };
  const addFile = (folder, { name, created = now, trashed = false, sourceId = null }) => {
    const file = {
      name, created, trashed, sourceId,
      getName: () => file.name,
      getDateCreated: () => new ctxRef.ctx.Date(file.created),
      setTrashed: (t) => { file.trashed = t; return file; }
    };
    folder.files.push(file);
    return file;
  };
  const addFolder = ({ name, trashed = false, files = [] }) => {
    const folder = {
      name, trashed, files: [],
      getName: () => folder.name,
      isTrashed: () => folder.trashed,
      getFiles: () => iterate(folder.files)
    };
    files.forEach((f) => addFile(folder, f));
    drive.folders.push(folder);
    return folder;
  };
  folders.forEach(addFolder);
  drive.api = {
    getFoldersByName: (name) => iterate(drive.folders.filter((f) => f.name === name)),
    createFolder: (name) => addFolder({ name }),
    getFileById: (id) => ({
      makeCopy: (name, folder) => addFile(folder, { name, sourceId: id })
    })
  };
  return drive;
}

function makeScriptApp(handlers) {
  const app = { triggers: [] };
  const addTrigger = (spec) => {
    const trigger = { ...spec, getHandlerFunction: () => spec.handler };
    app.triggers.push(trigger);
    return trigger;
  };
  handlers.forEach((handler) => addTrigger({ handler }));
  app.api = {
    getProjectTriggers: () => app.triggers.slice(),
    deleteTrigger: (t) => {
      const i = app.triggers.indexOf(t);
      if (i < 0) throw new Error('Unknown trigger');
      app.triggers.splice(i, 1);
    },
    newTrigger: (handler) => {
      const spec = { handler };
      const builder = {
        timeBased: () => builder,
        everyDays: (n) => { spec.everyDays = n; return builder; },
        atHour: (h) => { spec.atHour = h; return builder; },
        nearMinute: (m) => { spec.nearMinute = m; return builder; },
        inTimezone: (tz) => { spec.timezone = tz; return builder; },
        create: () => addTrigger(spec)
      };
      return builder;
    }
  };
  return app;
}

function defaultFetch() {
  throw new Error('UrlFetchApp.fetch called without a fetch fake');
}

// sources: { [id]: { sheets, backgrounds, timeZone, name } } for SpreadsheetApp.openById.
export function loadBackend({ sheets = {}, props = {}, now = Date.now(), fetch = defaultFetch, sources = {}, ui = {}, sheetName = 'Sheet', folders = [], triggers = [] } = {}) {
  const ctxRef = {};
  const menus = [];
  const toasts = [];
  const uiCalls = [];
  const uiScript = { prompts: (ui.prompts || []).slice(), alerts: (ui.alerts || []).slice() };
  const ss = makeSpreadsheet(sheets, ctxRef, toasts, { name: sheetName });
  ss.getId = () => 'active-sheet-id';
  const drive = makeDrive(folders, ctxRef, now);
  const scriptApp = makeScriptApp(triggers);
  const opened = {};
  const openById = (id) => {
    if (!(id in sources)) throw new Error('Unexpected error while getting the method or property openById on object SpreadsheetApp.');
    if (!opened[id]) {
      const src = sources[id];
      opened[id] = makeSpreadsheet(src.sheets || {}, ctxRef, toasts, src);
    }
    return opened[id];
  };
  const uiFake = makeUi(uiScript, menus, uiCalls);
  const propsFake = makeProps(props);
  const cache = makeCache();
  const logs = [];
  const lock = { waitCalls: [], releaseCount: 0 };

  class PatchedDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
    static now() { return now; }
  }

  const sandbox = {
    Date: PatchedDate,
    console: {
      log: (...a) => logs.push(['log', ...a]),
      error: (...a) => logs.push(['error', ...a]),
      warn: (...a) => logs.push(['warn', ...a])
    },
    Utilities: makeUtilities(),
    PropertiesService: { getScriptProperties: () => propsFake },
    CacheService: { getScriptCache: () => cache },
    LockService: {
      getScriptLock: () => ({
        waitLock: (ms) => { lock.waitCalls.push(ms); }, tryLock: () => true, releaseLock: () => { lock.releaseCount++; }, hasLock: () => true
      })
    },
    UrlFetchApp: { fetch: (...a) => fetch(...a) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      getUi: () => uiFake,
      openById
    },
    DriveApp: drive.api,
    ScriptApp: scriptApp.api,
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (text) => ({
        getContent: () => text,
        mimeType: null,
        setMimeType(m) { this.mimeType = m; return this; }
      })
    },
    Session: { getScriptTimeZone: () => 'Asia/Bangkok' }
  };

  const ctx = vm.createContext(sandbox);
  ctxRef.ctx = ctx;
  vm.runInContext(bundleBackend(), ctx, { filename: 'Code.gs' });

  return {
    ctx,
    ss,
    props: propsFake,
    cache,
    lock,
    menus,
    toasts,
    uiCalls,
    uiScript,
    drive,
    scriptApp,
    opened,
    logs,
    call: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()),
    get: () => JSON.parse(ctx.doGet().getContent())
  };
}
