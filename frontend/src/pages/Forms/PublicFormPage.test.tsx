// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicFormPage from "./PublicFormPage";

vi.mock("@/features/forms/services/forms-service", () => ({
  getPublicForm: vi.fn(async () => ({
    name: "Contact us",
    description: "",
    thankYouMessage: "Thanks",
    fields: [{ id: "f1", type: "text", label: "Full Name", internalName: "full_name", required: true, width: "FULL", order: 0 }],
  })),
  recordPublicFormView: vi.fn(async () => undefined),
  submitPublicForm: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("PublicFormPage submit error", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the error as a readable destructive alert, not red text on a solid red background", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/f/abc"]}>
          <Routes>
            <Route path="/f/:publicId" element={<PublicFormPage />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Full Name");
    const classes = alert?.className.split(/\s+/) ?? [];
    expect(classes).toContain("bg-destructive/10");
    expect(classes).toContain("text-destructive");
    expect(classes).not.toContain("bg-destructive");
  });

  it("ties labels to inputs and does not block on a required file upload field", async () => {
    const service = await import("@/features/forms/services/forms-service");
    vi.mocked(service.getPublicForm).mockResolvedValueOnce({
      name: "Apply",
      description: "",
      thankYouMessage: "Thanks",
      fields: [
        { id: "f1", type: "text", label: "Full Name", internalName: "full_name", required: true, width: "FULL", order: 0, defaultValue: "Jane" },
        { id: "f2", type: "file_upload", label: "Resume", internalName: "resume", required: true, width: "FULL", order: 1 },
      ],
    } as never);
    vi.mocked(service.submitPublicForm).mockResolvedValueOnce({ thankYouMessage: "Got it" } as never);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/f/abc"]}>
          <Routes>
            <Route path="/f/:publicId" element={<PublicFormPage />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const label = Array.from(container.querySelectorAll("label")).find((el) => el.textContent?.includes("Full Name"));
    const input = container.querySelector("#public-form-f1");
    expect(label?.getAttribute("for")).toBe("public-form-f1");
    expect(input?.tagName).toBe("INPUT");

    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(service.submitPublicForm).toHaveBeenCalled();
    expect(container.textContent).toContain("Got it");
  });
});
