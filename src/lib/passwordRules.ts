/** Password rules, shared by the forms and the server so both say the same thing. */

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

/** The choices every guessing list starts with (compared without case, spaces or punctuation). */
const TOO_COMMON = new Set([
  '12345678', '123456789', '1234567890', '11111111', '00000000', '87654321', '12341234', '123123123', '1q2w3e4r',
  '1q2w3e4r5t', '1qaz2wsx', 'abcd1234', 'abc12345', 'asdfghjkl', 'qwertyui', 'qwertyuiop', 'qwerty12', 'qwerty123',
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'iloveyou', 'sunshine', 'princess', 'football',
  'baseball', 'superman', 'trustno1', 'welcome1', 'welcome123', 'letmein1', 'changeme', 'changeme1', 'administrator',
  'admin123', 'rocket123', 'rockets1', 'rockets123', 'rocketry', 'rocketwatch', 'rocketswatch', 'irec2026', 'launchday',
]);

/** Why this password cannot be used, in words for the person choosing it; null when it is fine. */
export function passwordProblem(password: string, email = ''): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  const plain = password.toLowerCase().replace(/[^a-z0-9]/g, '');
  const [name = '', domain = ''] = email.toLowerCase().split('@');
  const fromEmail = [email, name, name + domain].map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (TOO_COMMON.has(plain) || /^(.)\1*$/.test(password)) return 'That password is too easy to guess. A few unrelated words work well.';
  if (plain && fromEmail.includes(plain)) return 'Do not use your email address as your password.';
  return null;
}
