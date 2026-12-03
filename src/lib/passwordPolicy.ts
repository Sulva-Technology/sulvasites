export const MIN_PASSWORD_LENGTH = 10;

export function canResetLegacyPassword(
  user: { email_confirmed_at?: string; phone?: string },
  methods: unknown,
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!user.email_confirmed_at || user.phone || !Array.isArray(methods) || methods.length !== 1) return false;
  const [proof] = methods;
  return proof?.method === "otp" && Number.isInteger(proof.timestamp)
    && proof.timestamp <= now + 60 && proof.timestamp >= now - 900;
}

/**
 * Returns an error message for an unacceptable new password, or null if it is fine.
 * `defaultPassword` is the shared first-login password that must never be kept.
 */
export function validateNewPassword(
  password: string,
  defaultPassword?: string,
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (defaultPassword && password === defaultPassword) {
    return "Choose a password different from the default one.";
  }
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}
