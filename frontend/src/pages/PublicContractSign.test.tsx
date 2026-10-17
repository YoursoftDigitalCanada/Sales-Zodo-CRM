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

const contract = {
  contract: {
    contractNumber: "CT-001", title: "Service agreement", clientName: "Example Client",
    value: 2500, currency: "CAD", startDate: "2026-05-01", endDate: "2026-06-01", terms: "Net 30",
  },
  company: { name: "Example Company", logoUrl: "/uploads/tenant-1/logo.png" },
  expiresAt: "2026-06-15", signedAt: null, canSign: true,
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

  it("shows tenant branding, contract terms, and a PDF review link", async () => {
    await renderPage();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://api.example.test/uploads/tenant-1/logo.png");
    expect(container.textContent).toContain("Example Company");
    expect(container.textContent).toContain("Net 30");
    expect(container.querySelector('a[href$="/public/contracts/secure-token/pdf"]')).not.toBeNull();
    expect(container.querySelector(".bg-\\[\\#50abd7\\]")).not.toBeNull();
    expect(container.querySelector("button")?.disabled).toBe(true);
  });

  it("shows the frozen custom sections instead of legacy terms", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({
      ...contract,
      contract: {
        ...contract.contract,
        design: {
          version: 1,
          theme: { accentColor: "#287FA0", fontFamily: "times", pageSize: "A4", showLogo: false },
          sections: [
            { id: "scope", type: "CLAUSE", title: "Services", body: "Deliver {{contract.title}} for {{counterparty.name}}." },
            { id: "payment", type: "BULLETS", title: "Payment", items: ["Pay {{contract.value}}", "Due on completion"] },
          ],
        },
      },
    }) });
    await renderPage();
    expect(container.textContent).toContain("Deliver Service agreement for Example Client.");
    expect(container.textContent).toContain("Pay $2,500.00");
    expect(container.textContent).not.toContain("Net 30");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector('div[style*="background-color: rgb(40, 127, 160)"]')).not.toBeNull();
  });

  it("requires an explicit agreement and submits the typed signer name", async () => {
    await renderPage();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ signedAt: "2026-05-02T10:30:00.000Z" }) });
    const input = container.querySelector<HTMLInputElement>('input[id="signer-name"]')!;
    const agreement = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Buyer Person");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      agreement.click();
    });
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Sign contract"))!;
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/v1/public/contracts/secure-token/sign",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ signerName: "Buyer Person", agreed: true }) }),
    );
    expect(container.textContent).toContain("Contract signed");
  });
});
