import { useState } from 'react';
import { loginStudent, registerStudent, requestReset, confirmReset, changePassword } from './api.js';
import { logEvent } from './analytics.js';
import COURSE_CONFIG from '../../config/course.config.js';
import { LIGHT as D, FONT, MONO } from './brand.js';

// Local aliases mapped onto the shared DARK palette (see brand.js) so this page
// matches the dark-and-on-brand Landing/Dashboard. `blue` is the action colour
// and is now the brand amber; `yellow` is the amber-toned warning text.
const C = {
  bg: D.bgDeep, surface: D.surface, card: D.surfaceRaised, border: D.border,
  blue: D.amber, green: D.green, red: D.red, yellow: D.amberSoft, muted: D.inkMuted,
  text: D.ink, soft: D.inkSoft,
};

// Text colour that sits ON the amber action colour (buttons/toggle) — the deep
// navy panel tone, which reads far better on amber than white does.
const ON_ACCENT = '#111A2E';

export default function Login({ onLogin, onBack, notice }) {
  // 'signin' = existing account (a roll number the teacher added OR a previously
  // registered email). 'register' = brand-new public account. 'forgot' = the
  // emailed-code reset (Passwords.gs).
  const [mode, setMode] = useState('signin');

  const [rollNo, setRollNo]     = useState('');   // sign-in: email or roll number
  const [password, setPassword] = useState('');

  const [name, setName]                 = useState('');
  const [email, setEmail]               = useState('');
  const [newPassword, setNewPassword]   = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(false);
  // On by default; a learner on a shared lab computer unticks it.
  const [keep, setKeep] = useState(true);

  async function handleSignIn(e) {
    e.preventDefault();
    if (!rollNo.trim() || !password.trim()) { setError('Please enter your email/roll number and password.'); return; }
    setLoading(true); setError('');
    const result = await loginStudent(rollNo.trim(), password.trim());
    setLoading(false);
    // mustChange (top level of the reply): a teacher reset this password.
    if (result.success) { onLogin({ ...result.student, mustChange: !!result.mustChange }, { keep }); }
    else { setError(result.message || 'Invalid credentials. Please try again.'); }
  }

  async function handleRegister(e) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !newPassword.trim()) { setError('Please fill in your name, email, and a password.'); return; }
    if (newPassword.length < 6) { setError('Please choose a password with at least 6 characters.'); return; }
    if (newPassword !== confirmPassword) { setError('Passwords do not match.'); return; }
    setLoading(true); setError('');
    const result = await registerStudent(email.trim(), newPassword, name.trim());
    setLoading(false);
    if (result.success) {
      logEvent('signup', { userId: result.student.rollNo }); // only on a real new account, not every sign-in
      onLogin(result.student, { isNew: true, keep });
    }
    else { setError(result.message || 'Could not create your account. Please try again.'); }
  }

  if (mode === 'forgot') {
    return (
      <Card>
        <ForgotPassword initialLogin={rollNo} keep={keep} setKeep={setKeep}
          onDone={(student) => onLogin(student, { keep })}
          onBack={() => { setMode('signin'); setError(''); }} />
      </Card>
    );
  }

  return (
    <Card>
        {/* ── Sign in / Register toggle ── */}
        <div style={{ display: 'flex', border: `1px solid ${C.border}`, borderRadius: 10, marginBottom: 20, overflow: 'hidden' }}>
          {['signin', 'register'].map(m => (
            <button key={m} onClick={() => { setMode(m); setError(''); }}
              style={{
                flex: 1, padding: '10px 0', border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 700,
                background: mode === m ? C.blue : 'transparent', color: mode === m ? ON_ACCENT : C.muted,
                fontFamily: FONT,
              }}>
              {m === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          ))}
        </div>

        {notice && !error && (
          <div style={{ background: 'rgba(231,161,62,0.14)', border: `1px solid ${D.amber}`, borderRadius: 8, padding: '10px 14px', marginBottom: 16, color: C.text, fontSize: 13, lineHeight: 1.5 }}>
            {notice}
          </div>
        )}

        {mode === 'signin' ? (
          <form onSubmit={handleSignIn}>
            <div style={{ marginBottom: 16 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Email or Roll Number</label>
              <input type="text" value={rollNo} onChange={e => setRollNo(e.target.value)} placeholder="you@example.com"
                style={inputStyle} />
            </div>
            <div style={{ marginBottom: 20 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password"
                style={inputStyle} />
              <button type="button" onClick={() => { setMode('forgot'); setError(''); }} style={linkStyle}>
                Forgot password?
              </button>
            </div>
            {error && <ErrorBox text={error} />}
            <KeepBox keep={keep} setKeep={setKeep} />
            <SubmitButton loading={loading} label="Sign In →" loadingLabel="Signing in…" />
          </form>
        ) : (
          <form onSubmit={handleRegister}>
            <div style={{ marginBottom: 16 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Your Name</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Priya Sharma" style={inputStyle} />
            </div>
            <div style={{ marginBottom: 16 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Email (this becomes your username)</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" style={inputStyle} />
            </div>
            <div style={{ marginBottom: 8 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Choose a Password</label>
              <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 6 characters" style={inputStyle} />
            </div>
            {/* Important: make it unmistakable this isn't their real email password. */}
            <p style={{ color: C.yellow, fontSize: 12, lineHeight: 1.5, margin: '0 0 16px' }}>
              ⚠️ This is a new password just for Foothold — <strong>not</strong> the password for your email account.
            </p>
            <div style={{ marginBottom: 20 }}>
              <label style={{ color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 }}>Confirm Password</label>
              <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Re-enter your password" style={inputStyle} />
            </div>
            {error && <ErrorBox text={error} />}
            <KeepBox keep={keep} setKeep={setKeep} />
            <SubmitButton loading={loading} label="Create Account →" loadingLabel="Creating your account…" />
          </form>
        )}

        {/* Sheets-backed backend can be a little slow, especially the first request -- set expectations rather than let it look stuck. */}
        <p style={{ color: C.muted, fontSize: 11, textAlign: 'center', marginTop: 16, lineHeight: 1.5 }}>
          Signing in or creating an account can take a few seconds — thanks for your patience.
        </p>

        {onBack && (
          <button onClick={onBack} style={{ width: '100%', marginTop: 12, background: 'transparent', border: 'none', color: C.muted, fontSize: 13, cursor: 'pointer', textAlign: 'center' }}>
            ← Continue exploring without an account
          </button>
        )}
    </Card>
  );
}

// The centred card with the brand mark, shared by every screen in this file.
function Card({ children }) {
  return (
    <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT, padding: '24px 16px' }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: '40px 40px', width: '100%', maxWidth: 420, boxShadow: '0 8px 28px rgba(22,41,74,0.12)' }}>

        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          {/* Brand mark: the three climbing steps (see brand.js / logo handoff) */}
          <svg width="52" height="52" viewBox="0 0 100 100" aria-hidden="true" style={{ display: 'inline-block', marginBottom: 10 }}>
            <rect x="8" y="60" width="26" height="26" rx="7" fill={D.ink} />
            <rect x="37" y="37" width="26" height="26" rx="7" fill={D.ink} />
            <rect x="66" y="14" width="26" height="26" rx="7" fill={D.amber} />
          </svg>
          <h1 style={{ color: C.text, fontSize: 20, fontWeight: 700, margin: 0 }}>Foothold</h1>
          <p style={{ color: D.bronze, fontFamily: MONO, fontSize: 13, fontWeight: 700, margin: '6px 0 0' }}>{COURSE_CONFIG.courseTitle}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── Forgot password: ask for a code by email, then type it with a new password ──
// The server's answer to "send me a code" is the same whether or not the login
// exists, so this screen always moves on to the code step.
function ForgotPassword({ initialLogin, keep, setKeep, onDone, onBack }) {
  const [login, setLogin]       = useState(initialLogin || '');
  const [sent, setSent]         = useState('');      // the server's (generic) reply
  const [code, setCode]         = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);

  async function handleSend(e) {
    e && e.preventDefault();
    if (!login.trim()) { setError('Please enter your email or roll number.'); return; }
    setLoading(true); setError('');
    const r = await requestReset(login.trim());
    setLoading(false);
    if (r.success) { setSent(r.message); setCode(''); }
    else setError(r.message || 'Could not send a code. Please try again.');
  }

  async function handleConfirm(e) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) { setError('Please type the 6-digit code from the email.'); return; }
    if (password.trim().length < 6) { setError('Please choose a password with at least 6 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true); setError('');
    const r = await confirmReset(login.trim(), code.trim(), password);
    setLoading(false);
    if (r.success && r.student) onDone(r.student);
    else setError(r.message || 'Could not change your password. Please try again.');
  }

  return (
    <>
      <h2 style={{ color: C.text, fontSize: 17, fontWeight: 700, margin: '0 0 6px' }}>Reset your password</h2>
      {!sent ? (
        <form onSubmit={handleSend}>
          <p style={{ color: C.soft, fontSize: 13, lineHeight: 1.5, margin: '0 0 16px' }}>
            Type the email or roll number you sign in with. We will email you a 6-digit code.
          </p>
          <div style={{ marginBottom: 20 }}>
            <label style={labelStyle}>Email or Roll Number</label>
            <input type="text" value={login} onChange={e => setLogin(e.target.value)} placeholder="you@example.com" style={inputStyle} autoFocus />
          </div>
          {error && <ErrorBox text={error} />}
          <SubmitButton loading={loading} label="Email me a code" loadingLabel="Sending…" />
        </form>
      ) : (
        <form onSubmit={handleConfirm}>
          <div role="status" style={{ background: 'rgba(231,161,62,0.14)', border: `1px solid ${D.amber}`, borderRadius: 8, padding: '10px 14px', margin: '8px 0 16px', color: C.text, fontSize: 13, lineHeight: 1.5 }}>
            {sent}
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>6-digit code</label>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456"
              style={{ ...inputStyle, fontFamily: MONO, letterSpacing: 4 }} autoFocus />
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>New password</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" style={inputStyle} />
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={labelStyle}>Confirm new password</label>
            <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Re-enter your new password" style={inputStyle} />
          </div>
          {error && <ErrorBox text={error} />}
          <KeepBox keep={keep} setKeep={setKeep} />
          <SubmitButton loading={loading} label="Set new password →" loadingLabel="Saving…" />
          <button type="button" onClick={() => handleSend()} disabled={loading} style={{ ...linkStyle, display: 'block', margin: '12px auto 0' }}>
            Send a new code
          </button>
        </form>
      )}
      <button type="button" onClick={onBack} style={{ width: '100%', marginTop: 14, background: 'transparent', border: 'none', color: C.muted, fontSize: 13, cursor: 'pointer', textAlign: 'center', fontFamily: FONT }}>
        ← Back to sign in
      </button>
    </>
  );
}

// ── Change password (signed in) ──
// `forced`: a teacher reset the password, so the learner must choose their own
// before going on; the only other way out is signing off.
export function ChangePassword({ student, forced, onDone, onCancel, onSignOff }) {
  const [oldPassword, setOldPassword] = useState('');
  const [password, setPassword]       = useState('');
  const [confirm, setConfirm]         = useState('');
  const [error, setError]             = useState('');
  const [loading, setLoading]         = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!oldPassword.trim()) { setError(forced ? 'Please type the temporary password your teacher gave you.' : 'Please type your current password.'); return; }
    if (password.trim().length < 6) { setError('Please choose a password with at least 6 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true); setError('');
    const r = await changePassword(student, oldPassword.trim(), password);
    setLoading(false);
    if (r.success) onDone({ ...student, mustChange: false });   // this sign-in stays; other devices are signed out
    else if (r.code === 'SESSION') onSignOff('Your sign-in has expired. Please sign in again.');
    else setError(r.message || 'Could not change your password. Please try again.');
  }

  return (
    <Card>
      <h2 style={{ color: C.text, fontSize: 17, fontWeight: 700, margin: '0 0 6px' }}>
        {forced ? 'Choose a new password' : 'Change your password'}
      </h2>
      <p style={{ color: C.soft, fontSize: 13, lineHeight: 1.5, margin: '0 0 16px' }}>
        {forced
          ? <>Your teacher has reset your password. Choose your own before you go on, {student.name || student.rollNo}.</>
          : <>Signed in as <span style={{ fontFamily: MONO }}>{student.rollNo}</span>. You will stay signed in here and be signed out on other devices.</>}
      </p>
      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: 16 }}>
          <label style={labelStyle}>{forced ? 'Temporary password' : 'Current password'}</label>
          <input type="password" value={oldPassword} onChange={e => setOldPassword(e.target.value)} style={inputStyle} autoFocus />
        </div>
        <div style={{ marginBottom: 8 }}>
          <label style={labelStyle}>New password</label>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" style={inputStyle} />
        </div>
        <p style={{ color: C.yellow, fontSize: 12, lineHeight: 1.5, margin: '0 0 16px' }}>
          ⚠️ A password just for Foothold — <strong>not</strong> the password for your email account.
        </p>
        <div style={{ marginBottom: 20 }}>
          <label style={labelStyle}>Confirm new password</label>
          <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Re-enter your new password" style={inputStyle} />
        </div>
        {error && <ErrorBox text={error} />}
        <SubmitButton loading={loading} label="Save new password →" loadingLabel="Saving…" />
      </form>
      <button type="button" onClick={forced ? () => onSignOff() : onCancel}
        style={{ width: '100%', marginTop: 14, background: 'transparent', border: 'none', color: C.muted, fontSize: 13, cursor: 'pointer', textAlign: 'center', fontFamily: FONT }}>
        {forced ? 'Sign off' : '← Back to the dashboard'}
      </button>
    </Card>
  );
}

const labelStyle = { color: C.soft, fontSize: 13, display: 'block', marginBottom: 6 };

const linkStyle = {
  background: 'transparent', border: 'none', padding: 0, marginTop: 8, color: D.bronze, fontSize: 13,
  fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', fontFamily: FONT,
};

const inputStyle = {
  width: '100%', padding: '10px 14px', borderRadius: 8, background: C.card, border: `1px solid ${C.border}`,
  color: C.text, fontSize: 15, outline: 'none', boxSizing: 'border-box',
};

function KeepBox({ keep, setKeep }) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, margin: '0 0 16px', color: C.soft, fontSize: 13, lineHeight: 1.45, cursor: 'pointer' }}>
      <input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} style={{ marginTop: 2, accentColor: D.amber }} />
      <span>Keep me signed in on this device <span style={{ color: C.muted }}>(untick on a shared or lab computer)</span></span>
    </label>
  );
}

function ErrorBox({ text }) {
  return (
    <div style={{ background: 'rgba(176,50,47,0.08)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '10px 14px', marginBottom: 16, color: C.red, fontSize: 13 }}>
      {text}
    </div>
  );
}

function SubmitButton({ loading, label, loadingLabel }) {
  return (
    <button type="submit" disabled={loading}
      style={{ width: '100%', padding: '12px', borderRadius: 8, background: loading ? C.muted : C.blue, color: ON_ACCENT, fontWeight: 700, fontSize: 15, border: 'none', cursor: loading ? 'not-allowed' : 'pointer', fontFamily: FONT }}>
      {loading ? loadingLabel : label}
    </button>
  );
}
