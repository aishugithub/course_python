// ============================================================
//  TEST-PASSWORDS — checks Passwords.gs without Google.
//
//    node scripts/test-passwords.cjs
//
//  Loads Code.gs + Passwords.gs into a Node sandbox with stand-ins for
//  SpreadsheetApp, MailApp, CacheService and the clock, then walks
//  forgot-password, teacher reset and change-password.
// ============================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..');

function makeWorld() {
  let now = Date.UTC(2026, 11, 11, 9, 0, 0);
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  }

  const sheets = {};
  function makeSheet(name) {
    const rows = [];
    const cell = (r, c) => (rows[r - 1] && rows[r - 1][c - 1] !== undefined ? rows[r - 1][c - 1] : '');
    return {
      name, rows,
      appendRow(r) { rows.push(r.slice()); },
      getDataRange() {
        const w = Math.max(0, ...rows.map(r => r.length));
        return { getValues: () => rows.map(r => Array.from({ length: w }, (_, i) => (r[i] === undefined ? '' : r[i]))) };
      },
      getRange(row, col, nr = 1, nc = 1) {
        const put = (r, c, v) => { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; };
        return {
          getValue: () => cell(row, col),
          setValue: (v) => put(row, col, v),
          getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(row + i, col + j))),
          setValues: (v) => v.forEach((r, i) => r.forEach((x, j) => put(row + i, col + j, x))),
        };
      },
      deleteRow(r) { rows.splice(r - 1, 1); },
      getLastRow() { return rows.length; },
      getLastColumn() { return Math.max(0, ...rows.map(r => r.length)); },
      clearContents() { rows.length = 0; },
    };
  }
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
  const cache = {};
  const mail = [];
  let mailFails = false;

  const ctx = {
    Date: FakeDate,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    MailApp: { sendEmail: (m) => { if (mailFails) throw new Error('quota'); mail.push(m); } },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => [...crypto.createHash(alg).update(text, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) },
    // setupSheets() switches on the weekly usage signal in a teacher's copy.
    ScriptApp: (() => { const t = { timeBased: () => t, everyWeeks: () => t, onWeekDay: () => t, atHour: () => t, create: () => t };
      return { getProjectTriggers: () => [], newTrigger: () => t, WeekDay: { MONDAY: 'MONDAY' } }; })(),
    UrlFetchApp: { fetch: () => ({}) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { createTextOutput: (t) => ({ setMimeType() { return t; } }), MimeType: { JSON: 'json' } },
    console: { log() {} },
  };
  vm.createContext(ctx);
  for (const f of ['Code.gs', 'Passwords.gs']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });

  ctx.setupSheets();
  const st = sheets.Students;
  st.rows.length = 1;
  st.appendRow(['E0125001', 'test1', 'Priya S', '2025-2029', 'priya@example.com']);   // plain text, not yet hashed
  st.appendRow(['ravi@example.com', ctx.newPasswordHash('ravipass'), 'Ravi K', 'Self-registered', 'ravi@example.com']);
  st.appendRow(['E0125003', ctx.newPasswordHash('noemail'), 'No Mail', '2025-2029', '']);

  // Calls go through doPost, exactly like the site's requests.
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) }, parameter: {} }));
  const get = (body) => JSON.parse(ctx.doGet({ parameter: body }));
  return {
    ctx, sheets, cache, mail, post, get,
    tick: (ms) => { now += ms; },
    failMail: (v) => { mailFails = v; },
    codeIn: (m) => /(\d{6})/.exec(m.body)[1],
    student: (login) => st.rows.find(r => String(r[0]).toLowerCase() === login.toLowerCase()),
    sessionsOf: (login) => (sheets.Sessions ? sheets.Sessions.rows.slice(1).filter(r => r[1] === login).length : 0),
  };
}

const MIN = 60 * 1000;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('the reply never says whether an account exists', () => {
  const w = makeWorld();
  const real = w.post({ action: 'requestReset', login: 'E0125001' });
  const ghost = w.post({ action: 'requestReset', login: 'nobody@example.com' });
  const noEmail = w.post({ action: 'requestReset', login: 'E0125003' });
  assert.deepEqual(ghost, real);
  assert.deepEqual(noEmail, real);
  assert.equal(real.success, true);
  assert.match(real.message, /Ask your teacher/);
  assert.equal(w.mail.length, 1, 'only the real account with an email gets one');
  assert.equal(w.mail[0].to, 'priya@example.com', 'sent to the Email column');
  // Rate-limited and mail failures give the same answer too.
  assert.deepEqual(w.post({ action: 'requestReset', login: 'E0125001' }), real);
  w.tick(2 * MIN); w.failMail(true);
  assert.deepEqual(w.post({ action: 'requestReset', login: 'E0125001' }), real);
  assert.equal(w.sheets.Resets.rows.length, 2, 'a failed email leaves no row');
  w.failMail(false);
  w.post({ action: 'requestReset', login: 'E0125001' });
  assert.equal(w.mail.length, 2, 'so the student can try again at once');
});

test('the code is stored hashed in Resets [Login | CodeHash | ExpiresAt | Tries]', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: '  RAVI@example.com ' });
  const code = w.codeIn(w.mail[0]);
  assert.equal(w.mail[0].to, 'ravi@example.com');
  const r = w.sheets.Resets.rows;
  assert.deepEqual([...r[0]], ['Login', 'CodeHash', 'ExpiresAt', 'Tries']);
  assert.equal(r[1][0], 'ravi@example.com');
  assert.ok(r[1][1].startsWith('sha256$') && !r[1][1].includes(code));
  assert.equal(new Date(r[1][2]).getTime() - Date.UTC(2026, 11, 11, 9, 0, 0), 15 * MIN);
  assert.equal(r[1][3], 0);
});

test('a good code sets the password, clears MustChange and ends every session', () => {
  const w = makeWorld();
  const a = w.post({ action: 'login', rollNo: 'E0125001', password: 'test1' });
  const b = w.post({ action: 'login', rollNo: 'e0125001', password: 'test1' });
  assert.ok(a.success && b.success);
  assert.ok(w.student('E0125001')[1].startsWith('sha256$'), 'plain-text cell upgraded on sign-in');
  assert.equal(w.post({ action: 'getProgress', token: a.student.token, courseId: 'course_python' }).success, true);   // token now cached
  w.student('E0125001')[5] = 'yes';
  w.post({ action: 'requestReset', login: 'E0125001' });
  const res = w.post({ action: 'confirmReset', login: 'E0125001', code: w.codeIn(w.mail[0]), newPassword: 'brandnew' });
  assert.equal(res.success, true);
  assert.ok(res.student.token);
  assert.equal(w.student('E0125001')[5], '', 'MustChange cleared');
  assert.equal(w.post({ action: 'getProgress', token: a.student.token, courseId: 'course_python' }).code, 'SESSION', 'old token ended (cache too)');
  assert.equal(w.post({ action: 'getProgress', token: b.student.token, courseId: 'course_python' }).code, 'SESSION');
  assert.equal(w.post({ action: 'getProgress', token: res.student.token, courseId: 'course_python' }).success, true, 'the new sign-in works');
  assert.equal(w.post({ action: 'login', rollNo: 'E0125001', password: 'test1' }).success, false);
  assert.equal(w.post({ action: 'login', rollNo: 'E0125001', password: 'brandnew' }).success, true);
  // A used code never works again.
  assert.equal(w.post({ action: 'confirmReset', login: 'E0125001', code: w.codeIn(w.mail[0]), newPassword: 'another1' }).success, false);
});

test('a code expires after 15 minutes', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  w.tick(15 * MIN + 1000);
  const res = w.post({ action: 'confirmReset', login: 'ravi@example.com', code: w.codeIn(w.mail[0]), newPassword: 'brandnew' });
  assert.equal(res.success, false);
  assert.equal(w.post({ action: 'login', rollNo: 'ravi@example.com', password: 'ravipass' }).success, true, 'password unchanged');
});

test('works at 14 minutes', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  w.tick(14 * MIN);
  assert.equal(w.post({ action: 'confirmReset', login: 'ravi@example.com', code: w.codeIn(w.mail[0]), newPassword: 'brandnew' }).success, true);
});

test('5 wrong tries and the code stops working', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  const code = w.codeIn(w.mail[0]);
  const wrong = code === '000000' ? '111111' : '000000';
  const msgs = [];
  for (let i = 0; i < 5; i++) msgs.push(w.post({ action: 'confirmReset', login: 'ravi@example.com', code: wrong, newPassword: 'brandnew' }));
  assert.ok(msgs.every(m => m.success === false));
  assert.equal(w.sheets.Resets.rows[1][3], 5);
  const late = w.post({ action: 'confirmReset', login: 'ravi@example.com', code, newPassword: 'brandnew' });
  assert.equal(late.success, false, 'the right code after 5 misses is refused');
  assert.equal(late.message, msgs[0].message, 'same wording: nothing to learn from it');
  assert.equal(w.post({ action: 'confirmReset', login: 'nobody@example.com', code, newPassword: 'brandnew' }).message, msgs[0].message);
});

test('4 wrong tries, then the right code still works', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  const code = w.codeIn(w.mail[0]);
  for (let i = 0; i < 4; i++) w.post({ action: 'confirmReset', login: 'ravi@example.com', code: code === '123456' ? '654321' : '123456', newPassword: 'brandnew' });
  assert.equal(w.post({ action: 'confirmReset', login: 'ravi@example.com', code, newPassword: 'brandnew' }).success, true);
});

test('rate limit: once a minute, 5 a day; a new code replaces the old one', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  w.tick(30 * 1000);
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  assert.equal(w.mail.length, 1, 'second request within 60 s sends nothing');
  w.tick(31 * 1000);
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  assert.equal(w.mail.length, 2);
  const first = w.codeIn(w.mail[0]), second = w.codeIn(w.mail[1]);
  if (first !== second) {
    assert.equal(w.post({ action: 'confirmReset', login: 'ravi@example.com', code: first, newPassword: 'brandnew' }).success, false, 'older code no longer works');
  }
  for (let i = 0; i < 6; i++) { w.tick(2 * MIN); w.post({ action: 'requestReset', login: 'ravi@example.com' }); }
  assert.equal(w.mail.length, 5, 'at most 5 a day');
  w.post({ action: 'requestReset', login: 'E0125001' });
  assert.equal(w.mail.length, 6, 'the limit is per login');
  w.tick(24 * 60 * MIN);
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  assert.equal(w.mail.length, 7, 'a day later it works again');
  assert.ok(w.sheets.Resets.rows.length <= 3, 'rows older than a day are tidied away');
});

test('confirmReset refuses a short password before touching the code', () => {
  const w = makeWorld();
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  const res = w.post({ action: 'confirmReset', login: 'ravi@example.com', code: w.codeIn(w.mail[0]), newPassword: '12345' });
  assert.equal(res.success, false);
  assert.match(res.message, /6 characters/);
  assert.equal(w.sheets.Resets.rows[1][3], 0, 'no try used up');
});

test('teacher reset: temp password, MustChange = yes, sessions ended; login reports mustChange', () => {
  const w = makeWorld();
  const a = w.post({ action: 'login', rollNo: 'ravi@example.com', password: 'ravipass' });
  assert.equal(a.mustChange, false, 'mustChange is at the top level of the login reply');
  assert.equal(w.ctx.teacherResetPassword('nobody', 'temp123').success, false);
  assert.equal(w.ctx.teacherResetPassword('ravi@example.com', 'abc').success, false, 'too short');
  w.post({ action: 'requestReset', login: 'ravi@example.com' });
  const r = w.ctx.teacherResetPassword(' Ravi@Example.com ', 'temp123');
  assert.equal(r.success, true);
  assert.equal(r.name, 'Ravi K');
  assert.equal(w.sheets.Resets.rows.length, 1, 'pending codes cleared');
  assert.equal(w.sheets.Students.rows[0][5], 'MustChange');
  assert.equal(w.student('ravi@example.com')[5], 'yes');
  assert.ok(w.student('ravi@example.com')[1].startsWith('sha256$'));
  assert.equal(w.sessionsOf('ravi@example.com'), 0);
  assert.equal(w.post({ action: 'getProgress', token: a.student.token, courseId: 'course_python' }).code, 'SESSION');
  assert.equal(w.post({ action: 'login', rollNo: 'ravi@example.com', password: 'ravipass' }).success, false);
  const b = w.post({ action: 'login', rollNo: 'ravi@example.com', password: 'temp123' });
  assert.equal(b.mustChange, true);
  // The student now picks their own; MustChange clears.
  const c = w.post({ action: 'changePassword', token: b.student.token, oldPassword: 'temp123', newPassword: 'mychoice' });
  assert.equal(c.success, true);
  assert.equal(w.student('ravi@example.com')[5], '');
  assert.equal(w.post({ action: 'login', rollNo: 'ravi@example.com', password: 'mychoice' }).mustChange, false);
});

test('changePassword: needs a live sign-in and the current password', () => {
  const w = makeWorld();
  const a = w.post({ action: 'login', rollNo: 'E0125001', password: 'test1' });
  const other = w.post({ action: 'login', rollNo: 'E0125001', password: 'test1' });
  assert.equal(w.post({ action: 'changePassword', token: 'nope', oldPassword: 'test1', newPassword: 'brandnew' }).code, 'SESSION');
  assert.match(w.post({ action: 'changePassword', token: a.student.token, oldPassword: 'wrong', newPassword: 'brandnew' }).message, /current password/);
  assert.match(w.post({ action: 'changePassword', token: a.student.token, oldPassword: 'test1', newPassword: 'short' }).message, /6 characters/);
  assert.equal(w.post({ action: 'changePassword', token: a.student.token, oldPassword: 'test1', newPassword: 'test1' }).success, false);
  w.post({ action: 'getProgress', token: other.student.token, courseId: 'course_python' });   // cache the other token
  const ok = w.post({ action: 'changePassword', token: a.student.token, oldPassword: 'test1', newPassword: 'brandnew' });
  assert.equal(ok.success, true);
  assert.equal(ok.message, 'Your password has been changed.');
  assert.equal(w.sessionsOf('E0125001'), 1, 'only this sign-in is left');
  assert.equal(w.post({ action: 'getProgress', token: other.student.token, courseId: 'course_python' }).code, 'SESSION', 'other devices signed out');
  assert.equal(w.post({ action: 'getProgress', token: a.student.token, courseId: 'course_python' }).success, true, 'this device stays signed in');
});

test('the new actions refuse GET (passwords never in a web address)', () => {
  const w = makeWorld();
  for (const action of ['requestReset', 'confirmReset', 'changePassword']) assert.equal(w.get({ action, login: 'x' }).code, 'OLD_PAGE');
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); }
}
console.log(failed ? `\n${failed} of ${tests.length} failed` : `\nall ${tests.length} passed`);
process.exit(failed ? 1 : 0);
