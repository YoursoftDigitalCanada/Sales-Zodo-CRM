// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicContractSign from "./PublicContractSign";

vi.mock("@/services/api", () => ({
  API_ORIGIN: "https://api.example.test",
  buildApiUrl: (endpoint: string) => `https://api.example.test/api/v1${endpoint}`,
}));

vi.mock("@/features/contracts/components/ContractSigningPdfViewer", async () => {
  const { useEffect } = await import("react");
  return { ContractSigningPdfViewer: ({ url, onPlace, onPlaceDate, onReady, version }: { url: string; onPlace: (value: unknown) => void; onPlaceDate: (value: unknown) => void; onReady: (ready: boolean) => void; version: number }) => {
    useEffect(() => { onReady(true); }, [onReady]);
    return <div data-testid="pdf-viewer" data-url={url} data-version={version}><button type="button" onClick={() => onPlace({ page: 2, x: 0.4, y: 0.5, width: 0.32, height: 0.08 })}>Place signature on page 2</button><button type="button" onClick={() => onPlaceDate({ page: 2, x: 0.2, y: 0.7, width: 0.32, height: 0.08 })}>Place date on page 2</button></div>;
  } };
});

vi.mock("@/features/contracts/components/ContractSignaturePad", () => ({
  ContractSignaturePad: ({ onChange }: { onChange: (value: string) => void }) => <button type="button" onClick={() => onChange("data:image/png;base64,aGVsbG8=")}>Draw signature</button>,
}));

const contract = {
  contract: { contractNumber: "CT-001", title: "Service agreement", clientName: "Example Client", value: 2500, showValue: true, currency: "CAD" },
  company: { name: "Example Company", logoUrl: "/uploads/tenant-1/logo.png" },
  role: "customer" as const, expiresAt: "2026-06-15", customerSignedAt: null, signedAt: null, canSign: true, canDecline: true, serverNow: "2026-05-02T10:30:00.000Z",
};

describe("public contract signing", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => contract });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const renderPage = async () => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/contract/sign/secure-token"]}>
        <Routes><Route path="/contract/sign/:token" element={<PublicContractSign />} /></Routes>
      </MemoryRouter>,
    ));
    await vi.waitFor(() => expect(container.textContent).toContain("Service agreement"));
  };

  const click = async (label: string) => {
    const button = [...document.body.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };

  it("shows tenant branding and the frozen PDF without editable contract text", async () => {
    await renderPage();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://api.example.test/uploads/tenant-1/logo.png");
    expect(container.textContent).toContain("Example Company");
    expect(container.querySelector('[data-testid="pdf-viewer"]')?.getAttribute("data-url"))
      .toBe("https://api.example.test/api/v1/public/contracts/secure-token/pdf");
    expect(container.querySelector('a[href$="/public/contracts/secure-token/pdf"]')).not.toBeNull();
    expect(container.querySelector("textarea, [contenteditable=true]")).toBeNull();
    expect([...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Agree and sign"))?.disabled).toBe(true);
  });

  it("requires a signature location and consent before signing", async () => {
    await renderPage();
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const signButton = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Agree and sign"))!;
    expect(signButton.disabled).toBe(true);
    await click("Place signature on page 2");
    expect(signButton.disabled).toBe(true);
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(signButton.disabled).toBe(false);
  });

  it("previews a locked server date and sends independent date placement with optional time", async () => {
    await renderPage();
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click("Add current date");
    expect(container.querySelector('output[aria-label="Current signing date"]')?.textContent).toContain("May 2, 2026");
    expect(container.querySelector('input[aria-label="Current signing date"]')).toBeNull();
    const signButton = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Agree and sign"))!;
    expect(signButton.disabled).toBe(true);
    await click("Include time");
    expect(container.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("true");
    await click("Place date on page 2");
    expect(signButton.disabled).toBe(false);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => contract });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ customerSignedAt: "2026-05-02T10:30:00.000Z" }) });
    await click("Agree and sign");
    expect(JSON.parse(fetchMock.mock.lastCall![1].body).dateStamp).toEqual({
      placement: { page: 2, x: 0.2, y: 0.7, width: 0.32, height: 0.08 },
      includeTime: true,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
  });

  it("requires another review if the date changes before signing", async () => {
    await renderPage();
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click("Add current date");
    await click("Place date on page 2");
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, serverNow: "2026-05-03T10:30:00.000Z" }) });
    await click("Agree and sign");
    expect(container.textContent).toContain("The date changed while this page was open");
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/sign"))).toHaveLength(0);
  });

  it("updates the signed placement when width and height controls change", async () => {
    await renderPage();
    await click("Type");
    const name = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Buyer Person");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    const width = container.querySelector<HTMLInputElement>('#signature-width')!;
    const height = container.querySelector<HTMLInputElement>('#signature-height')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(width, "50");
      width.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(height, "20");
      height.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(width.value).toBe("50");
    expect(height.value).toBe("20");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ customerSignedAt: "2026-05-02T10:30:00.000Z", awaitingOwner: true }) });
    await click("Agree and sign");
    expect(JSON.parse(fetchMock.mock.lastCall![1].body).placement).toEqual({ page: 2, x: 0.4, y: 0.5, width: 0.5, height: 0.2 });
  });

  it("records the customer signature and waits for the company before offering the final copy", async () => {
    await renderPage();
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ customerSignedAt: "2026-05-02T10:30:00.000Z", awaitingOwner: true }) });
    await click("Agree and sign");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/v1/public/contracts/secure-token/sign",
      expect.objectContaining({ method: "POST", body: JSON.stringify({
        signerName: "Buyer Person", agreed: true, placement: { page: 2, x: 0.4, y: 0.5, width: 0.32, height: 0.08 }, signature: { kind: "TYPED" },
      }) }),
    );
    expect(container.textContent).toContain("You have signed");
    expect(container.textContent).toContain("Waiting for Example Company to sign");
    expect(container.querySelector('[data-testid="pdf-viewer"]')?.getAttribute("data-version")).toBe("1");
    expect(container.textContent).not.toContain("Contract fully signed");
    expect([...container.querySelectorAll("a")].some((item) => item.textContent?.includes("Download signed PDF"))).toBe(false);
    expect([...container.querySelectorAll("button")].some((item) => item.textContent?.includes("Agree and sign"))).toBe(false);
  });

  it("shows the waiting state on a return visit without a final download", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, customerSignedAt: "2026-05-02T10:30:00.000Z", canSign: false }) });
    await renderPage();
    expect(container.textContent).toContain("You have signed");
    expect(container.querySelector('a[href$="/pdf"]')).toBeNull();
  });

  it("confirms a customer decline and displays the read-only result", async () => {
    await renderPage();
    await click("Decline contract");
    expect(document.body.textContent).toContain("Stop this signing request");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const reason = document.body.querySelector<HTMLTextAreaElement>('#decline-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reason, "Please revise pricing");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ declinedAt: "2026-05-02T10:30:00.000Z", declinedByRole: "CUSTOMER", declineReason: "Please revise pricing" }) });
    await click("Confirm decline");
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/decline"), expect.objectContaining({
      method: "POST", body: JSON.stringify({ reason: "Please revise pricing" }),
    }));
    expect(container.textContent).toContain("Contract declined");
    expect(container.textContent).not.toContain("Agree and sign");
    expect(container.querySelector('[data-testid="pdf-viewer"]')).toBeNull();
  });

  it.each(["customer", "owner"] as const)("allows %s to decline while the company signature is pending", async (role) => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, role, customerSignedAt: "2026-05-02T10:30:00.000Z", canSign: role === "owner", canDecline: true }) });
    await renderPage();
    expect(container.textContent).toContain("Decline contract");
  });

  it("shows a previously declined contract without another signing action", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, canSign: false, canDecline: false, declinedAt: "2026-05-02T10:30:00.000Z", declinedByRole: "OWNER", declineReason: "Terms changed" }) });
    await renderPage();
    expect(container.textContent).toContain("Contract declined");
    expect(container.textContent).toContain("Terms changed");
    expect(container.textContent).not.toContain("Agree and sign");
  });

  it("lets the company sign the customer-signed PDF and then download the final copy", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, role: "owner", customerSignedAt: "2026-05-02T10:30:00.000Z" }) });
    await renderPage();
    expect(container.textContent).toContain("The customer has signed. Review their signed PDF");
    expect(container.textContent).toContain("Open customer-signed PDF");
    expect(container.textContent).not.toContain("Download signed PDF");
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Company Owner");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ signedAt: "2026-05-03T10:30:00.000Z", fileId: "final-file" }) });
    await click("Agree and sign");
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/sign"), expect.objectContaining({
      method: "POST", body: JSON.stringify({ signerName: "Company Owner", agreed: true, placement: { page: 2, x: 0.4, y: 0.5, width: 0.32, height: 0.08 }, signature: { kind: "TYPED" } }),
    }));
    expect(container.textContent).toContain("Contract fully signed");
    expect(container.querySelector('a[href$="/pdf"]')?.textContent).toContain("Download signed PDF");
    expect(container.querySelector('[data-testid="pdf-viewer"]')?.getAttribute("data-version")).toBe("1");
  });

  it("shows a completed contract without another signing action", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, customerSignedAt: "2026-05-02T10:30:00.000Z", signedAt: "2026-05-03T10:30:00.000Z", canSign: false }) });
    await renderPage();
    expect(container.textContent).toContain("Both parties have signed");
    expect(container.textContent).toContain("Download signed PDF");
    expect(container.textContent).not.toContain("Agree and sign");
  });

  it("hides contract value when it is excluded from the signing snapshot", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, contract: { ...contract.contract, showValue: false } }) });
    await renderPage();
    expect(container.textContent).not.toContain("$2,500.00");
    expect(container.textContent).toContain("Prepared for Example Client");
  });

  it("tells the signer which steps are still missing", async () => {
    await renderPage();
    const hint = () => container.querySelector("#sign-missing-steps")?.textContent ?? "";
    expect(hint()).toContain("enter your full legal name");
    expect(hint()).toContain("tick the agreement box");
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(hint()).toContain("place your signature on the PDF");
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click("Add current date");
    expect(hint()).toContain("place the date on the PDF");
    await click("Place date on page 2");
    expect(container.querySelector("#sign-missing-steps")).toBeNull();
  });

  it("locks the form when the server accepts a signature without timestamps", async () => {
    await renderPage();
    await click("Type");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Place signature on page 2");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    await click("Agree and sign");
    expect(container.textContent).toContain("Your signature was submitted");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect([...container.querySelectorAll("button")].some((item) => item.textContent?.includes("Agree and sign"))).toBe(false);
  });

  it("tells the owner to wait for the customer before countersigning", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...contract, role: "owner", canSign: false }) });
    await renderPage();
    expect(container.textContent).toContain("Waiting for the customer to sign");
  });

  it("keeps the document unsigned when the server rejects the request", async () => {
    await renderPage();
    await click("Draw signature");
    await click("Place signature on page 2");
    const input = container.querySelector<HTMLInputElement>('#signer-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    });
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ message: "Document changed" }) });
    await click("Agree and sign");
    expect(container.textContent).toContain("Document changed");
    expect(container.textContent).not.toContain("You have signed");
  });
});
