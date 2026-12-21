// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DuplicateInvoiceDialog, duplicateInvoiceDraftPath } from "./DuplicateInvoiceDialog";

describe("DuplicateInvoiceDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const renderDialog = async () => {
    const props = { onOpenChange: vi.fn(), onSaveNow: vi.fn(), onOpenDraft: vi.fn() };
    await act(async () => root.render(<DuplicateInvoiceDialog open invoiceNumber="INV-0007" {...props} />));
    return props;
  };

  const clickOption = async (label: string) => {
    const button = [...document.body.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
    expect(button, `missing option ${label}`).toBeDefined();
    await act(async () => button!.click());
  };

  it("offers both choices for the invoice", async () => {
    await renderDialog();
    expect(document.body.textContent).toContain("INV-0007");
    expect(document.body.textContent).toContain("Save copy now");
    expect(document.body.textContent).toContain("Open as draft to review");
  });

  it("Save copy now creates right away", async () => {
    const props = await renderDialog();
    await clickOption("Save copy now");
    expect(props.onSaveNow).toHaveBeenCalledOnce();
    expect(props.onOpenDraft).not.toHaveBeenCalled();
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("Open as draft only opens the review form", async () => {
    const props = await renderDialog();
    await clickOption("Open as draft to review");
    expect(props.onOpenDraft).toHaveBeenCalledOnce();
    expect(props.onSaveNow).not.toHaveBeenCalled();
  });

  it("links the review form to the source invoice", () => {
    expect(duplicateInvoiceDraftPath("abc 1")).toBe("/invoice/create?duplicateOf=abc%201");
  });
});
