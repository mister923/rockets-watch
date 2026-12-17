import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

/** Labelled input for the account forms: hint and error are tied to the field for screen readers. */
interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** Shown inside the box on the right, such as a show-password button. */
  action?: ReactNode;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, action, className = '', ...input }, ref) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="acct-field">
      <label htmlFor={id}>{label}</label>
      <div className={`acct-box${error ? ' error' : ''}${input.readOnly ? ' fixed' : ''}`}>
        <input {...input} ref={ref} id={id} className={className} aria-invalid={error ? true : undefined} aria-describedby={describedBy} />
        {action}
      </div>
      {error && <p id={`${id}-error`} className="acct-field-error">{error}</p>}
      {hint && <p id={`${id}-hint`} className="acct-hint">{hint}</p>}
    </div>
  );
});

export const PasswordField = forwardRef<HTMLInputElement, Omit<FieldProps, 'type' | 'action'>>(function PasswordField(props, ref) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      ref={ref}
      type={shown ? 'text' : 'password'}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      action={
        <button type="button" className="acct-show" onClick={() => setShown((s) => !s)} aria-pressed={shown} aria-label={shown ? 'Hide password' : 'Show password'}>
          {shown ? 'Hide' : 'Show'}
        </button>
      }
    />
  );
});

/** What just happened, announced to screen readers as well as shown. */
export function Notice({ kind = 'info', children }: { kind?: 'info' | 'ok' | 'error'; children: ReactNode }) {
  return <div className={`acct-notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}
