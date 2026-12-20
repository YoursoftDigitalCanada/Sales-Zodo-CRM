/**
 * Split a full name into first and last name. Single-word names stay single-word: the last
 * name is left empty instead of being padded with a placeholder such as "Member".
 */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const [firstName = "", ...rest] = fullName.trim().split(/\s+/);
  return {
    firstName,
    lastName: rest.join(" ").trim(),
  };
}
