import { describe, expect, it } from "vitest";
import { getPasswordError, getUnmetPasswordRules, isPasswordValid } from "./password-policy";

describe("password policy", () => {
  it("accepts a password that meets every rule", () => {
    expect(isPasswordValid("Sunrise#2026")).toBe(true);
    expect(getPasswordError("Sunrise#2026")).toBeNull();
  });

  it("rejects the old 6-character signup minimum", () => {
    expect(isPasswordValid("abc123")).toBe(false);
    expect(getUnmetPasswordRules("abc123").map((r) => r.id)).toEqual(["length", "uppercase", "special"]);
  });

  it("only counts special characters the server accepts", () => {
    expect(isPasswordValid("Sunrise_2026")).toBe(false);
    expect(isPasswordValid("Sunrise!2026")).toBe(true);
  });

  it("explains what is missing", () => {
    expect(getPasswordError("")).toBe("Enter a password.");
    expect(getPasswordError("sunrise#2026")).toBe("Password needs: an uppercase letter.");
  });
});
