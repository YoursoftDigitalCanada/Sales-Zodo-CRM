import { describe, expect, it } from "vitest";
import { formatBytes, isValidWebhookUrl, parseWebhookEvents } from "./webhook-form";

describe("parseWebhookEvents", () => {
  it("reads a comma separated list", () => {
    expect(parseWebhookEvents("session.started, behavior.detected,js_error.detected")).toEqual(["session.started", "behavior.detected", "js_error.detected"]);
  });
  it("reads a JSON array without keeping brackets or quotes", () => {
    expect(parseWebhookEvents('["session.started", "behavior.detected"]')).toEqual(["session.started", "behavior.detected"]);
  });
  it("cleans a broken JSON-looking list", () => {
    expect(parseWebhookEvents('["session.started", "behavior.detected"')).toEqual(["session.started", "behavior.detected"]);
  });
  it("reads one name per line and drops duplicates and blanks", () => {
    expect(parseWebhookEvents("session.started\n\nsession.started\nbehavior.detected")).toEqual(["session.started", "behavior.detected"]);
  });
  it("returns nothing for an empty field", () => {
    expect(parseWebhookEvents("  ")).toEqual([]);
  });
});

describe("isValidWebhookUrl", () => {
  it("accepts http and https URLs", () => {
    expect(isValidWebhookUrl("https://example.com/hook")).toBe(true);
    expect(isValidWebhookUrl("http://localhost:3000/x")).toBe(true);
  });
  it("rejects empty, relative and other schemes", () => {
    expect(isValidWebhookUrl("")).toBe(false);
    expect(isValidWebhookUrl("example.com/hook")).toBe(false);
    expect(isValidWebhookUrl("ftp://example.com")).toBe(false);
  });
});

describe("formatBytes", () => {
  it("picks a readable unit", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5242880)).toBe("5.0 MB");
    expect(formatBytes(50 * 1024 * 1024)).toBe("50 MB");
  });
});
