/*
 * One password rule for every screen where a user sets a password
 * (signup and reset/setup). Mirrors the backend rule in
 * backend/src/modules/auth/auth.validators.ts (strongPasswordSchema):
 * 8+ characters with a lowercase letter, an uppercase letter, a number
 * and one of the special characters the server accepts.
 */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_SPECIAL_CHARACTERS = '!@#$%^&*(),.?":{}|<>';
const SPECIAL_CHARACTER_PATTERN = /[!@#$%^&*(),.?":{}|<>]/;

export const PASSWORD_HINT =
  `Use ${PASSWORD_MIN_LENGTH}+ characters with uppercase, lowercase, a number, and a special character (${PASSWORD_SPECIAL_CHARACTERS}).`;

export interface PasswordRule {
  id: "length" | "lowercase" | "uppercase" | "number" | "special";
  label: string;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  { id: "length", label: `At least ${PASSWORD_MIN_LENGTH} characters`, test: (p) => p.length >= PASSWORD_MIN_LENGTH },
  { id: "lowercase", label: "A lowercase letter", test: (p) => /[a-z]/.test(p) },
  { id: "uppercase", label: "An uppercase letter", test: (p) => /[A-Z]/.test(p) },
  { id: "number", label: "A number", test: (p) => /[0-9]/.test(p) },
  { id: "special", label: `A special character (${PASSWORD_SPECIAL_CHARACTERS})`, test: (p) => SPECIAL_CHARACTER_PATTERN.test(p) },
];

export function getUnmetPasswordRules(password: string): PasswordRule[] {
  return PASSWORD_RULES.filter((rule) => !rule.test(password));
}

export function isPasswordValid(password: string): boolean {
  return getUnmetPasswordRules(password).length === 0;
}

/* Returns a single sentence describing what is missing, or null when valid. */
export function getPasswordError(password: string): string | null {
  if (!password) return "Enter a password.";
  const unmet = getUnmetPasswordRules(password);
  if (unmet.length === 0) return null;
  return `Password needs: ${unmet.map((rule) => rule.label.toLowerCase()).join(", ")}.`;
}
