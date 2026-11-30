// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ForgotPasswordPage from "./ForgotPassword";
import ResetPasswordPage from "./ResetPassword";

const { requestUserPasswordReset } = vi.hoisted(() => ({ requestUserPasswordReset: vi.fn() }));
vi.mock("@/features/users", () => ({ requestUserPasswordReset, resetUserPassword: vi.fn() }));

describe("password reset entry flow", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    requestUserPasswordReset.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("asks for an email and sends the request without showing password inputs", async () => {
    requestUserPasswordReset.mockResolvedValueOnce(undefined);
    await act(async () => root.render(<MemoryRouter initialEntries={["/forgot-password"]}><ForgotPasswordPage /></MemoryRouter>));
    const email = container.querySelector<HTMLInputElement>('input[type="email"]')!;
    expect(email).not.toBeNull();
    expect(container.querySelector('input[type="password"]')).toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(email, "saad.s@yoursoftdigital.ca");
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(requestUserPasswordReset).toHaveBeenCalledWith("saad.s@yoursoftdigital.ca");
    expect(container.textContent).toContain("Check your inbox");
  });

  it("does not show a new-password form without a reset token", async () => {
    await act(async () => root.render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPasswordPage /></MemoryRouter>));
    expect(container.textContent).toContain("Reset link required");
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(container.querySelector('a[href="/forgot-password"]')).not.toBeNull();
  });
});
