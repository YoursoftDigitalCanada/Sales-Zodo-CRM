// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ContractSignaturePad } from "./ContractSignaturePad";

describe("ContractSignaturePad", () => {
  it("keeps a white pad that the dark-mode bg-white override does not match", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<ContractSignaturePad onChange={vi.fn()} />));
    const pad = container.querySelector('canvas[aria-label="Signature drawing area"]');
    // html.dark [class~="bg-white"] repaints bg-white with the dark card colour, which hides the dark ink.
    expect(pad?.classList.contains("bg-white")).toBe(false);
    expect(pad?.className).toContain("bg-[#FFFFFF]");
    act(() => root.unmount());
    container.remove();
  });
});
