// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSignupWizard } from "@/hooks/useSignupWizard";

const { sendSignupOtp } = vi.hoisted(() => ({ sendSignupOtp: vi.fn() }));
vi.mock("@/features/auth/services/auth-service", () => ({
  sendSignupOtp,
  signup: vi.fn(),
  verifySignupOtp: vi.fn(),
}));
vi.mock("@/features/auth", () => ({ setAuthSession: vi.fn() }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

type Wizard = ReturnType<typeof useSignupWizard>;
let wizard: Wizard;
function Harness() {
  wizard = useSignupWizard();
  return null;
}

describe("signup wizard email code", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    sendSignupOtp.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<MemoryRouter><Harness /></MemoryRouter>));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const fillAndReachVerify = async (email: string) => {
    await act(async () => {
      wizard.setField("name", "Alex Morgan");
      wizard.setField("email", email);
      wizard.setField("password", "Sunrise#2026");
      wizard.setField("confirmPassword", "Sunrise#2026");
      wizard.setField("companyName", "Acme");
      wizard.setField("phone", "555 010 2200");
    });
    for (let i = 0; i < 4; i += 1) await act(async () => wizard.goNext());
  };

  it("uses the same password rule as reset password", async () => {
    await act(async () => {
      wizard.setField("password", "abc123");
      wizard.markTouched(["password"]);
    });
    expect(wizard.validations.password).toBe(false);
    expect(wizard.fieldError("password")).toContain("at least 8 characters");
  });

  it("sends a new code after the email changes and enforces the resend cooldown", async () => {
    sendSignupOtp.mockResolvedValue({ data: { expiresIn: 300, destination: "al**@example.com" } });
    await fillAndReachVerify("alex@example.com");
    expect(wizard.step).toBe(5);
    expect(sendSignupOtp).toHaveBeenCalledTimes(1);
    expect(wizard.otpStatus).toBe("sent");
    expect(wizard.resendCooldown).toBe(30);

    await act(async () => wizard.requestOtp());
    expect(sendSignupOtp).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 4; i += 1) await act(async () => wizard.goBack());
    await act(async () => wizard.setField("email", "alex@newco.com"));
    expect(wizard.hasSentOtp).toBe(false);
    for (let i = 0; i < 4; i += 1) await act(async () => wizard.goNext());
    expect(sendSignupOtp).toHaveBeenCalledTimes(2);
    expect(sendSignupOtp).toHaveBeenLastCalledWith({ email: "alex@newco.com", channel: "email" });
    expect(wizard.otpStatus).toBe("sent");
  });

  it("shows the code as not sent when sending fails", async () => {
    sendSignupOtp.mockRejectedValueOnce(new Error("SMTP unavailable"));
    await fillAndReachVerify("alex@example.com");
    expect(wizard.otpStatus).toBe("failed");
    expect(wizard.otpError).toBe("SMTP unavailable");
    expect(wizard.stepValid[5]).toBe(false);
  });
});
