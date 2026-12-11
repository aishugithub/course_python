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
//  Every password change ends all of that student's sign-ins.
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

const RESET_SENT_MESSAGE = 'If this login has an account with an email address, we have sent a 6-digit code to that email. '
  + 'It can take a few minutes, so check your spam folder too. You can ask for a new code once a minute. '
  + 'If no email arrives, ask your teacher to reset your password.';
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

// Signs the login out everywhere: removes its rows from the Sessions tab and
// forgets the tokens Code.gs remembers for 6 hours. Returns how many ended.
function endSessions(login) {
  const who = normLogin(login);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sessions');
  if (!sheet || !who) return 0;
  const data = sheet.getDataRange().getValues();
  const cache = CacheService.getScriptCache();
  let ended = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][1]).trim().toLowerCase() !== who) continue;
    cache.remove('s:' + String(data[i][0]));
    sheet.deleteRow(i + 1);
    ended++;
  }
  return ended;
}

// ------------------------------------------------------------
// Sign-in: tells the site when a teacher reset means a new password is due.
// Code.gs routes 'login' through this.
// ------------------------------------------------------------
function withMustChange(result) {
  if (result && result.success && result.student) {
    const s = findStudent(result.student.rollNo);
    if (s && s.mustChange) result.student.mustChange = true;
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
  // Only the newest row for a login counts, so an older code stops working.
  sheet.appendRow([login, newPasswordHash(code), new Date(now + RESET_MINUTES * 60 * 1000).toISOString(), 0]);
  try {
    MailApp.sendEmail({
      to: to,
      subject: 'Your Foothold password reset code',
      name: 'Foothold',
      body: 'Hello ' + (student.name || '') + ',\n\n'
        + 'Your code to reset your Foothold password is: ' + code + '\n\n'
        + 'It works for ' + RESET_MINUTES + ' minutes. Type it on the "Forgot password?" screen, '
        + 'together with your new password.\n\n'
        + 'If you did not ask for this, ignore this email: your password has not changed.\n',
    });
  } catch (e) {
    console.log('Reset email failed: ' + e);   // e.g. the daily email quota is used up
  }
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

  const student = findStudent(login);
  sheet.getRange(row + 1, 2, 1, 3).setValues([['', expiresAt, RESET_TRIES]]);   // used: never again
  if (!student) return { success: false, message: RESET_BAD_CODE };
  setStudentPassword(student, password, false);
  endSessions(student.rollNo);
  return { success: true, message: 'Your password has been changed.', student: studentReply(student) };
}

// ------------------------------------------------------------
// 2. Teacher reset
// ------------------------------------------------------------
// Sets a temporary password. The student signs in with it and must then
// choose their own. Returns { success, message }.
function teacherResetPassword(login, tempPassword) {
  const temp = String(tempPassword || '').trim();
  if (temp.length < MIN_PASSWORD_LENGTH) return { success: false, message: 'The temporary password needs at least ' + MIN_PASSWORD_LENGTH + ' characters.' };
  const student = findStudent(login);
  if (!student) return { success: false, message: 'No student with the login "' + String(login || '').trim() + '" is in the Students tab.' };
  setStudentPassword(student, temp, true);
  const ended = endSessions(student.rollNo);
  return {
    success: true,
    message: student.rollNo + ' (' + (student.name || 'no name') + ') can now sign in with the temporary password and will be asked to choose a new one.'
      + (ended ? ' They have been signed out on ' + ended + ' device' + (ended === 1 ? '' : 's') + '.' : ''),
  };
}

// A temporary password that is easy to read out: no 0/O or 1/l/I.
function newTempPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const hex = Utilities.getUuid().replace(/-/g, '');
  let out = '';
  for (let i = 0; i < 8; i++) out += letters[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % letters.length];
  return out;
}

// The menu item  Foothold → Reset a student's password.
function menuResetStudentPassword() {
  const ui = SpreadsheetApp.getUi();
  const who = ui.prompt("Reset a student's password",
    'Type the login the student signs in with (their roll number, or their email if they registered with one).',
    ui.ButtonSet.OK_CANCEL);
  if (who.getSelectedButton() !== ui.Button.OK || !who.getResponseText().trim()) return;
  const login = who.getResponseText().trim();
  if (!findStudent(login)) { ui.alert('No student with the login "' + login + '" is in the Students tab. Nothing was changed.'); return; }

  const pick = ui.prompt("Reset a student's password",
    'Type a temporary password (at least ' + MIN_PASSWORD_LENGTH + ' characters), or leave this empty and one will be made for you.',
    ui.ButtonSet.OK_CANCEL);
  if (pick.getSelectedButton() !== ui.Button.OK) return;
  const temp = pick.getResponseText().trim() || newTempPassword();
  const result = teacherResetPassword(login, temp);
  ui.alert(result.success
    ? 'Done. Give the student this temporary password:\n\n    ' + temp + '\n\n' + result.message
    : result.message + ' Nothing was changed.');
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
  if (password === oldPassword) return { success: false, message: 'Please choose a password different from the current one.' };
  setStudentPassword(student, password, false);
  endSessions(student.rollNo);
  return { success: true, message: 'Your password has been changed.', student: studentReply(student) };
}
