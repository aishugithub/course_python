// ============================================================
//  PASSWORDS.GS — forgotten passwords, teacher resets, changing a password.
//
//  Where this goes: the SAME Apps Script project as Code.gs (the one bound to
//  the course Sheet). Add a new script file named Passwords, paste this in.
//  It uses the hash helpers in Code.gs (newPasswordHash, passwordMatches),
//  its sessions (Sessions tab) and the Students tab:
//    A RollNo | B Password | C Name | D Batch | E Email | F MustChange
//  Column F is new: "yes" means the student must choose a new password at
//  their next sign-in (set by a teacher reset). Empty means nothing to do.
//
//  1. Forgot password (actions requestReset, confirmReset)
//     The student types their login. A 6-digit code goes by email to the
//     Email column, or to the login itself when the login is an email. Only
//     a hash of the code is kept, in the Resets tab:
//       Login | CodeHash | ExpiresAt | Tries
//     A code works for 15 minutes and for 5 tries. A login can ask for a
//     code once a minute and 5 times a day. The reply never says whether
//     the login exists.
//  2. Teacher reset (menu  Foothold → Reset a student's password)
//     Sets a temporary password; the student must change it at sign-in.
//  3. Change password (action changePassword) for a signed-in student.
//  A reset ends all of that student's sign-ins; changing a password ends
//  every sign-in except the one it was changed from.
//
//  Emails are sent from the account that deployed the web app ("Execute as
//  me"), so Google asks once for permission to send email as you.
// ============================================================

const RESET_TAB = 'Resets';
const RESET_MINUTES = 15;          // a code works this long
const RESET_TRIES = 5;             // wrong codes allowed before it stops working
const RESET_GAP_SECONDS = 60;      // one request per login per minute
const RESET_PER_DAY = 5;           // and at most this many per login per day
const MIN_PASSWORD_LENGTH = 6;
const MUST_CHANGE_COL = 6;         // column F of Students

// Same names and wording as Foothold Java's Passwords.gs.
const RESET_SENT_MESSAGE = 'If this login has an email address with us, we have sent a 6-digit code to it. '
  + 'It works for 15 minutes. Check your spam folder too. '
  + 'No email after a few minutes? Ask your teacher to reset your password.';
const RESET_BAD_CODE = 'That code is not right, or it has expired. Check the code, or ask for a new one.';
const PASSWORD_TOO_SHORT = 'Please choose a password with at least ' + MIN_PASSWORD_LENGTH + ' characters.';

// ------------------------------------------------------------
// Students tab helpers
// ------------------------------------------------------------
function normLogin(login) {
  return String(login || '').trim().toLowerCase();
}

// { sheet, row (1-based), rollNo, name, batch, email, mustChange } or null.
function findStudent(login) {
  const who = normLogin(login);
  if (!who) return null;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Students');
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() !== who) continue;
    return {
      sheet: sheet, row: i + 1, rollNo: String(data[i][0]).trim(), name: data[i][2], batch: data[i][3],
      email: String(data[i][4] || '').trim(), mustChange: String(data[i][MUST_CHANGE_COL - 1] || '').trim().toLowerCase() === 'yes',
    };
  }
  return null;
}

// Writes a new password hash and the MustChange flag ('yes' or '').
function setStudentPassword(student, password, mustChange) {
  const sheet = student.sheet;
  if (String(sheet.getRange(1, MUST_CHANGE_COL).getValue() || '') !== 'MustChange') {
    sheet.getRange(1, MUST_CHANGE_COL).setValue('MustChange');
  }
  sheet.getRange(student.row, 2).setValue(newPasswordHash(password));
  sheet.getRange(student.row, MUST_CHANGE_COL).setValue(mustChange ? 'yes' : '');
}

function studentReply(student) {
  return {
    rollNo: student.rollNo, name: student.name, batch: student.batch, email: student.email,
    token: createSession(student.rollNo),
  };
}

// Signs the login out everywhere (except keepToken, if given): removes its rows
// from the Sessions tab and forgets the tokens Code.gs remembers for 6 hours.
// Returns how many ended.
function endSessions(login, keepToken) {
  const who = normLogin(login);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sessions');
  if (!sheet || !who) return 0;
  const data = sheet.getDataRange().getValues();
  const cache = CacheService.getScriptCache();
  let ended = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][1]).trim().toLowerCase() !== who) continue;
    if (keepToken && String(data[i][0]) === String(keepToken)) continue;
    cache.remove('s:' + String(data[i][0]));
    sheet.deleteRow(i + 1);
    ended++;
  }
  return ended;
}

// Removes every Resets row of a login (its codes stop working).
function clearResets(login) {
  const who = normLogin(login);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(RESET_TAB);
  if (!sheet || !who) return;
  const data = sheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (normLogin(data[i][0]) === who) sheet.deleteRow(i + 1);
  }
}

// ------------------------------------------------------------
// Sign-in: the reply gains a top-level mustChange (true when a teacher reset
// means a new password is due). Code.gs routes 'login' through this.
// ------------------------------------------------------------
function withMustChange(result) {
  if (result && result.success && result.student) {
    const s = findStudent(result.student.rollNo);
    result.mustChange = !!(s && s.mustChange);
  }
  return result;
}

// ------------------------------------------------------------
// 1. Forgot password
// ------------------------------------------------------------
function resetSheet() {
  return sheetWithHeader(RESET_TAB, ['Login', 'CodeHash', 'ExpiresAt', 'Tries']);
}

function newResetCode() {
  const n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16) % 1000000;
  return String(n).padStart(6, '0');
}

// When a row's code was asked for (its expiry minus the 15 minutes).
function requestedAt(row) {
  return new Date(row[2]).getTime() - RESET_MINUTES * 60 * 1000;
}

function handleRequestReset(body) {
  const reply = { success: true, message: RESET_SENT_MESSAGE };
  const login = normLogin(body.login);
  if (!login) return { success: false, message: 'Please enter your email or roll number.' };

  const student = findStudent(login);
  const to = student ? (student.email.indexOf('@') > 0 ? student.email : (login.indexOf('@') > 0 ? login : '')) : '';
  if (!to) return reply;   // no account, or nowhere to send a code: same answer

  const sheet = resetSheet();
  const data = sheet.getDataRange().getValues();
  const now = Date.now();
  const dayAgo = now - 24 * 3600 * 1000;
  let today = 0, latest = 0;
  // Rows older than a day are no longer needed for the daily limit: tidy them away.
  for (let i = data.length - 1; i >= 1; i--) {
    const at = requestedAt(data[i]);
    if (!(at > dayAgo)) { sheet.deleteRow(i + 1); continue; }
    if (normLogin(data[i][0]) !== login) continue;
    today++;
    latest = Math.max(latest, at);
  }
  if (today >= RESET_PER_DAY || now - latest < RESET_GAP_SECONDS * 1000) return reply;

  const code = newResetCode();
  try {
    MailApp.sendEmail({
      to: to,
      subject: 'Your Foothold password code: ' + code,
      name: 'Foothold',
      body: 'Your code to reset your Foothold password is ' + code + '.\n\n'
        + 'Type it on the sign-in page, under "Forgot password?". It works for '
        + RESET_MINUTES + ' minutes.\n\n'
        + 'Sign-in name: ' + student.rollNo + '\n\n'
        + 'Did not ask for this? Ignore this email. Your password stays the same.',
    });
  } catch (e) {
    console.log('Reset email failed: ' + e);   // e.g. the daily email quota is used up
    return reply;                               // no row: the student can try again at once
  }
  // Only the newest row for a login counts, so an older code stops working.
  sheet.appendRow([login, newPasswordHash(code), new Date(now + RESET_MINUTES * 60 * 1000).toISOString(), 0]);
  return reply;
}

function handleConfirmReset(body) {
  const login = normLogin(body.login);
  const code = String(body.code || '').replace(/\s/g, '');
  const password = String(body.newPassword || '').trim();
  if (!login || !code) return { success: false, message: 'Please enter your login and the 6-digit code from the email.' };
  if (password.length < MIN_PASSWORD_LENGTH) return { success: false, message: PASSWORD_TOO_SHORT };

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(RESET_TAB);
  if (!sheet) return { success: false, message: RESET_BAD_CODE };
  const data = sheet.getDataRange().getValues();
  let row = -1;
  for (let i = data.length - 1; i >= 1; i--) {
    if (normLogin(data[i][0]) === login) { row = i; break; }
  }
  if (row < 0) return { success: false, message: RESET_BAD_CODE };
  const [, hash, expiresAt, triesCell] = data[row];
  const tries = Number(triesCell) || 0;
  if (!hash || tries >= RESET_TRIES || !(new Date(expiresAt).getTime() > Date.now())) {
    return { success: false, message: RESET_BAD_CODE };
  }
  if (!/^\d{6}$/.test(code) || !passwordMatches(hash, code)) {
    sheet.getRange(row + 1, 4).setValue(tries + 1);
    return { success: false, message: RESET_BAD_CODE };
  }

  clearResets(login);   // used: this code (and any older one) never works again
  const student = findStudent(login);
  if (!student) return { success: false, message: RESET_BAD_CODE };
  setStudentPassword(student, password, false);
  endSessions(student.rollNo);
  return { success: true, message: 'Your password has been changed.', student: studentReply(student) };
}

// ------------------------------------------------------------
// 2. Teacher reset
// ------------------------------------------------------------
// Sets a temporary password. The student signs in with it and must then
// choose their own. Returns { success, name, message }.
function teacherResetPassword(login, tempPassword) {
  const student = findStudent(login);
  if (!student) return { success: false, message: 'No student with the login "' + String(login || '').trim() + '" in the Students tab.' };
  const temp = String(tempPassword || '').trim();
  if (temp.length < MIN_PASSWORD_LENGTH) return { success: false, message: 'The temporary password needs at least ' + MIN_PASSWORD_LENGTH + ' characters.' };
  setStudentPassword(student, temp, true);
  endSessions(student.rollNo);
  clearResets(student.rollNo);
  const name = String(student.name || student.rollNo);
  return { success: true, name: name, message: 'Password reset for ' + name + '.' };
}

// A temporary password that is easy to read out: a word and 4 digits, e.g. maple4821.
function newTempPassword() {
  const words = ['maple', 'river', 'cloud', 'stone', 'tiger', 'mango', 'pearl', 'cedar'];
  const n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16);
  return words[n % words.length] + ('0000' + (Math.floor(n / words.length) % 10000)).slice(-4);
}

// The menu item  Foothold → Reset a student's password.
function menuResetPassword() {
  const ui = SpreadsheetApp.getUi();
  const who = ui.prompt("Reset a student's password",
    'Type the login the student signs in with (their roll number, or their email if they registered with one).',
    ui.ButtonSet.OK_CANCEL);
  if (who.getSelectedButton() !== ui.Button.OK || !who.getResponseText().trim()) return;
  const login = who.getResponseText().trim();
  if (!findStudent(login)) { ui.alert("Reset a student's password", 'No student with the login "' + login + '" in the Students tab. Nothing was changed.', ui.ButtonSet.OK); return; }

  const pick = ui.prompt("Reset a student's password",
    'Type a temporary password (at least ' + MIN_PASSWORD_LENGTH + ' characters), or leave this empty and one will be made for you.',
    ui.ButtonSet.OK_CANCEL);
  if (pick.getSelectedButton() !== ui.Button.OK) return;
  const temp = pick.getResponseText().trim() || newTempPassword();
  const result = teacherResetPassword(login, temp);
  ui.alert("Reset a student's password", result.success
    ? 'Done. Tell ' + result.name + ' to sign in with:\n\n  login: ' + login + '\n  temporary password: ' + temp
      + '\n\nThey will be asked to choose their own password straight away. They have been signed out on every device.'
    : result.message + ' Nothing was changed.', ui.ButtonSet.OK);
}

// ------------------------------------------------------------
// 3. Change password (signed in)
// ------------------------------------------------------------
function handleChangePassword(body) {
  const rollNo = sessionRollNo(body.token);
  if (!rollNo) return SESSION_EXPIRED;
  const student = findStudent(rollNo);
  if (!student) return SESSION_EXPIRED;
  const oldPassword = String(body.oldPassword || '').trim();
  const password = String(body.newPassword || '').trim();
  const stored = student.sheet.getRange(student.row, 2).getValue();
  if (!oldPassword || !passwordMatches(stored, oldPassword)) return { success: false, message: 'Your current password is not right.' };
  if (password.length < MIN_PASSWORD_LENGTH) return { success: false, message: PASSWORD_TOO_SHORT };
  if (password === oldPassword) return { success: false, message: 'Please choose a new password, different from the old one.' };
  setStudentPassword(student, password, false);
  endSessions(student.rollNo, body.token);   // this device stays signed in
  return { success: true, message: 'Your password has been changed.' };
}
