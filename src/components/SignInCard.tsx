import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { authClient, useAuth, type ApiResult, type Session } from '../lib/auth';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../lib/passwordRules';
import { Field, Notice, PasswordField } from './AccountFields';
import '../styles/gate.css';

/**
 * The whole sign-in journey in one card, usable on any page:
 *   sign in   email + password
 *   start     email (and name, for a new account) → we email a code
 *   code      the code + a new password → signed in
 * Once signed in, useAuth() updates and the page around the card moves on.
 */
type Step = 'signin' | 'start' | 'code';
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Props {
  title?: string;
  /** Why the person is being asked to sign in. */
  note?: ReactNode;
  initialEmail?: string;
  /** Open on "start": a new account, or the first visit from an invitation. */
  first?: boolean;
  /** Ask for a name as well, because this is a new account. */
  newAccount?: boolean;
  /** Replaces "New here? Create an account" under the form. */
  footer?: ReactNode;
}

export function SignInCard({ title, note, initialEmail = '', first = false, newAccount = false, footer }: Props) {
  const { startSession, sessionEnded } = useAuth();
  const [step, setStep] = useState<Step>(first ? 'start' : 'signin');
  const [email, setEmail] = useState(initialEmail);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field?: 'email' | 'password' | 'code' | 'name'; text: string } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const fields = { email: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null), code: useRef<HTMLInputElement>(null), name: useRef<HTMLInputElement>(null) };
  const address = email.trim();

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Put the cursor where the typing starts on each step.
  useEffect(() => {
    const target = step === 'code' ? 'code' : step === 'start' && newAccount ? 'name' : step === 'signin' && initialEmail ? 'password' : 'email';
    fields[target].current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const go = (next: Step) => {
    setStep(next);
    setProblem(null);
    setInfo(null);
    setPassword('');
    setCode('');
  };
  const fail = (text: string, field?: keyof typeof fields) => {
    setProblem({ text, field });
    if (field) fields[field].current?.focus();
  };
  const emailOk = (): boolean => {
    if (LOOKS_LIKE_EMAIL.test(address)) return true;
    fail('Enter your full email address, like name@school.edu.', 'email');
    return false;
  };

  const sendCode = async () => {
    if (busy || !emailOk()) return;
    setBusy(true);
    setProblem(null);
    const r = await authClient.sendCode(address);
    setBusy(false);
    // A code sent moments ago is still good, so carry on to the next step with it.
    if (!r.ok && r.code !== 'code_just_sent') {
      fail(r.error!, r.code === 'bad_email' ? 'email' : undefined);
      return;
    }
    if (step !== 'code') go('code');
    setCode('');
    setInfo(r.ok ? (step === 'code' ? 'A new code is on its way. Only the newest one works.' : null) : 'We sent you a code less than a minute ago. That one still works.');
    setResendIn(r.retryAfter ?? 60);
  };

  const finish = (r: ApiResult<Session>) => startSession(r as unknown as Session);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setInfo(null);
    if (step === 'start') {
      if (newAccount && !name.trim()) return fail('Enter your name.', 'name');
      return void sendCode();
    }
    if (!emailOk()) return;
    if (step === 'signin' && !password) return fail('Enter your password.', 'password');
    if (step === 'code') {
      if (!/^\d{6}$/.test(code)) return fail('Enter the 6 numbers from the email.', 'code');
      const weak = passwordProblem(password, address);
      if (weak) return fail(weak, 'password');
    }
    setBusy(true);
    setProblem(null);
    const r = step === 'signin'
      ? await authClient.login(address, password)
      : await authClient.setPassword({ email: address, code, password, displayName: name.trim() || undefined });
    setBusy(false);
    if (r.ok) return finish(r);
    fail(r.error!, r.code === 'bad_code' ? 'code' : r.code === 'weak_password' || r.code === 'bad_login' ? 'password' : undefined);
  };

  const err = (field: keyof typeof fields) => (problem?.field === field ? problem.text : null);
  const heading = step === 'code' ? 'Check your email' : step === 'start' ? (title ?? (first ? 'Welcome' : 'Choose a password')) : (title ?? 'Sign in');

  return (
    <form className="acct-card" onSubmit={(e) => void submit(e)} noValidate>
      <p className="gate-kicker">ROCKETS.WATCH</p>
      <h1>{heading}</h1>
      {sessionEnded && step === 'signin' && <Notice>You have been signed out. Sign in again to carry on.</Notice>}
      {note && step !== 'code' && <div className="acct-lede">{note}</div>}
      {step === 'start' && <p className="acct-lede">We will email you a code to check this address is yours. Then you choose a password.</p>}
      {step === 'code' && <p className="acct-lede">We sent a 6-digit code to the address below. Enter it, then choose the password you will sign in with from now on.</p>}
      {problem && !problem.field && <Notice kind="error">{problem.text}</Notice>}
      {info && <Notice>{info}</Notice>}

      {step === 'start' && newAccount && (
        <Field ref={fields.name} label="Your name" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={err('name')} />
      )}
      <Field
        ref={fields.email}
        label="Email"
        type="email"
        name="email"
        autoComplete="username"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        readOnly={step === 'code'}
        error={err('email')}
      />
      {step === 'code' && (
        <Field
          ref={fields.code}
          label="Code from the email"
          name="code"
          className="acct-code"
          autoComplete="one-time-code"
          inputMode="numeric"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          error={err('code')}
        />
      )}
      {step !== 'start' && (
        <PasswordField
          key={step}
          ref={fields.password}
          label={step === 'code' ? 'Choose a password' : 'Password'}
          name="password"
          autoComplete={step === 'code' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={err('password')}
          hint={step === 'code' ? `At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words are easy to remember.` : undefined}
        />
      )}

      <button type="submit" className="gate-btn" disabled={busy}>
        {busy ? 'One moment…' : step === 'signin' ? 'Sign in' : step === 'start' ? 'Email me a code' : 'Save password and sign in'}
      </button>

      {step === 'signin' && (
        <div className="acct-first">
          <p><strong>First time here, or forgot your password?</strong> We will email you a code so you can choose one.</p>
          <button type="button" className="acct-btn" disabled={busy} onClick={() => (address ? void sendCode() : go('start'))}>Email me a code</button>
        </div>
      )}
      {step === 'code' && (
        <div className="acct-links">
          <button type="button" className="acct-link" disabled={busy || resendIn > 0} onClick={() => void sendCode()}>
            {resendIn > 0 ? `Send a new code (in ${resendIn}s)` : 'Send a new code'}
          </button>
          <button type="button" className="acct-link" onClick={() => go('start')}>Use a different email</button>
          <p className="acct-hint">Nothing yet? Look in your junk or spam folder. The code lasts 10 minutes.</p>
        </div>
      )}
      {step === 'start' && (
        <div className="acct-links">
          <button type="button" className="acct-link" onClick={() => go('signin')}>I already have a password</button>
        </div>
      )}
      {footer && step !== 'code' && <div className="acct-foot">{footer}</div>}
    </form>
  );
}
