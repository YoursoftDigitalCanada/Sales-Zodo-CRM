// @vitest-environment jsdom
import { useState } from "react";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interceptablePath, useUnsavedChangesGuard } from "./useUnsavedChangesGuard";

const { confirmDialog } = vi.hoisted(() => ({ confirmDialog: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onDiscard = vi.fn();

function Editor() {
  const [dirty, setDirty] = useState(false);
  const { navigate } = useUnsavedChangesGuard(dirty, { onDiscard: () => { onDiscard(); setDirty(false); } });
  return (
    <div>
      <p data-testid="page">Editor {dirty ? "dirty" : "clean"}</p>
      <button type="button" data-testid="edit" onClick={() => setDirty(true)}>Edit</button>
      <button type="button" data-testid="save" onClick={() => { setDirty(false); void navigate("/saved", { replace: true }); }}>Save</button>
      <button type="button" data-testid="save-stay" onClick={() => setDirty(false)}>Save and stay</button>
      <Link to="/other" data-testid="other-link">Other</Link>
      <a href="#section" data-testid="hash-link">Section</a>
    </div>
  );
}

function TestApp() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/start" element={<div><p data-testid="page">Start</p><Link to="/editor" data-testid="editor-link">Open editor</Link></div>} />
        <Route path="/editor" element={<Editor />} />
        <Route path="/other" element={<p data-testid="page">Other</p>} />
        <Route path="/saved" element={<p data-testid="page">Saved</p>} />
      </Routes>
    </BrowserRouter>
  );
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function waitFor(check: () => boolean, label: string) {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await act(async () => { await flush(); });
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

describe("useUnsavedChangesGuard", () => {
  let root: Root;
  let container: HTMLDivElement;

  const page = () => container.querySelector("[data-testid=page]")?.textContent || "";
  const click = async (testId: string, init: MouseEventInit = {}) => {
    const element = container.querySelector(`[data-testid=${testId}]`);
    if (!element) throw new Error(`Missing ${testId}`);
    await act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }));
      await flush();
    });
  };
  const back = async () => {
    await act(async () => { window.history.back(); await flush(); });
  };

  async function openDirtyEditor() {
    await click("editor-link");
    await waitFor(() => page() === "Editor clean", "editor page");
    await click("edit");
    await waitFor(() => page() === "Editor dirty" && Boolean(window.history.state?.__unsavedChangesSentinel), "sentinel armed");
  }

  beforeEach(async () => {
    confirmDialog.mockReset();
    onDiscard.mockReset();
    window.history.replaceState(null, "", "/start");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<TestApp />); });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("does not prompt for links while the page is clean", async () => {
    await click("editor-link");
    await waitFor(() => page() === "Editor clean", "editor page");
    await click("other-link");
    await waitFor(() => page() === "Other", "other page");
    expect(confirmDialog).not.toHaveBeenCalled();
  });

  it("keeps the draft when the user chooses Keep editing on an in-app link", async () => {
    await openDirtyEditor();
    confirmDialog.mockResolvedValueOnce(false);
    await click("other-link");
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ title: "Discard unsaved changes?", confirmLabel: "Leave without saving", cancelLabel: "Keep editing" });
    await act(async () => { await flush(); });
    expect(window.location.pathname).toBe("/editor");
    expect(page()).toBe("Editor dirty");
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it("navigates after Leave without saving, without leaving the sentinel in history", async () => {
    await openDirtyEditor();
    confirmDialog.mockResolvedValueOnce(true);
    await click("other-link");
    await waitFor(() => page() === "Other", "other page");
    expect(onDiscard).toHaveBeenCalledTimes(1);
    await back();
    await waitFor(() => page() === "Editor clean", "back to the editor entry");
    expect(window.history.state?.__unsavedChangesSentinel).toBeFalsy();
  });

  it("ignores hash-only links", async () => {
    await openDirtyEditor();
    await click("hash-link");
    expect(confirmDialog).not.toHaveBeenCalled();
  });

  it("asks on browser Back and restores the sentinel on Keep editing", async () => {
    await openDirtyEditor();
    confirmDialog.mockResolvedValueOnce(false);
    await back();
    await waitFor(() => confirmDialog.mock.calls.length === 1, "back prompt");
    await waitFor(() => Boolean(window.history.state?.__unsavedChangesSentinel), "sentinel restored");
    expect(window.location.pathname).toBe("/editor");
    expect(page()).toBe("Editor dirty");

    // Back again prompts again.
    confirmDialog.mockResolvedValueOnce(true);
    await back();
    await waitFor(() => page() === "Start", "left to previous page");
    expect(confirmDialog).toHaveBeenCalledTimes(2);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("does not prompt for the page's own navigation after a save and keeps history clean", async () => {
    await openDirtyEditor();
    await click("save");
    await waitFor(() => page() === "Saved", "saved page");
    expect(confirmDialog).not.toHaveBeenCalled();
    // The replace landed on the editor's original entry, so Back returns to the start page.
    await back();
    await waitFor(() => page() === "Start", "start page");
    expect(confirmDialog).not.toHaveBeenCalled();
  });

  it("removes the sentinel when the page becomes clean without navigating", async () => {
    await openDirtyEditor();
    await click("save-stay");
    await waitFor(() => page() === "Editor clean" && !window.history.state?.__unsavedChangesSentinel, "sentinel removed");
    await back();
    await waitFor(() => page() === "Start", "start page");
    expect(confirmDialog).not.toHaveBeenCalled();
  });
});

describe("interceptablePath", () => {
  const anchor = (attrs: Record<string, string>) => {
    const a = document.createElement("a");
    Object.entries(attrs).forEach(([key, value]) => a.setAttribute(key, value));
    document.body.appendChild(a);
    return a;
  };
  const eventOn = (target: Element, init: MouseEventInit = {}) => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
    Object.defineProperty(event, "target", { value: target });
    return event;
  };

  beforeEach(() => {
    window.history.replaceState(null, "", "/editor");
    document.body.innerHTML = "";
  });

  it("returns the route for plain same-origin links, including clicks on child elements", () => {
    const a = anchor({ href: "/clients?tab=all" });
    const span = document.createElement("span");
    a.appendChild(span);
    expect(interceptablePath(eventOn(a))).toBe("/clients?tab=all");
    expect(interceptablePath(eventOn(span))).toBe("/clients?tab=all");
  });

  it("ignores modified clicks, new tabs, downloads, hash-only, same URL and other origins", () => {
    expect(interceptablePath(eventOn(anchor({ href: "/clients" }), { metaKey: true }))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "/clients" }), { ctrlKey: true }))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "/clients" }), { button: 1 }))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "/clients", target: "_blank" })))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "/file.pdf", download: "" })))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "#top" })))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "/editor#top" })))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "https://example.com/clients" })))).toBeNull();
    expect(interceptablePath(eventOn(anchor({ href: "mailto:a@example.com" })))).toBeNull();
    expect(interceptablePath(eventOn(document.createElement("div")))).toBeNull();
  });
});
