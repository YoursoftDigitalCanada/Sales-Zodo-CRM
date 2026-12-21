import { afterEach, describe, expect, it, vi } from "vitest";
import { loadFailureKind, loadFailureMessage } from "./load-error";

const axiosError = (status?: number, data?: unknown) => ({
  isAxiosError: true,
  message: status ? `Request failed with status code ${status}` : "Network Error",
  request: {},
  ...(status ? { response: { status, data } } : {}),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadFailureMessage (UX-058)", () => {
  it("only blames the connection when no response came back", () => {
    expect(loadFailureKind(axiosError())).toBe("network");
    expect(loadFailureMessage(axiosError(), "tasks")).toBe("Could not reach the server to load tasks. Check your connection and try again.");
  });

  it("reports a 5xx as a server problem and keeps the server's own message", () => {
    expect(loadFailureMessage(axiosError(500, { message: "QA forced load failure" }), "events")).toBe(
      "The server had a problem loading events: QA forced load failure. Try again.",
    );
    expect(loadFailureMessage(axiosError(503), "employees")).toBe("The server had a problem loading employees. Try again.");
    expect(loadFailureMessage(axiosError(500), "employees")).not.toMatch(/connection/i);
  });

  it("explains sign-in and permission failures", () => {
    expect(loadFailureMessage(axiosError(401), "tasks")).toBe("Your session has ended. Sign in again to see your tasks.");
    expect(loadFailureMessage(axiosError(403), "tasks")).toBe("You do not have permission to view tasks.");
  });

  it("treats a browser that is offline as a connection problem", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(loadFailureKind(new Error("boom"))).toBe("network");
  });

  it("falls back to a plain message for other errors", () => {
    expect(loadFailureMessage(new Error("boom"), "departments")).toBe("Departments could not be loaded. Try again.");
  });
});
