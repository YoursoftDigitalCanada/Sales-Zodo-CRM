// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { compact, money, usd } from "@/components/planora/tpl/format";
import { currencySymbol, formatWorkspaceMoney, getWorkspaceCurrency, setWorkspaceCurrency, useWorkspaceCurrency } from "./workspace-currency";

describe("workspace currency", () => {
  it("formats tpl money with the workspace currency and ignores unknown codes", () => {
    act(() => setWorkspaceCurrency("USD"));
    expect(usd(1250)).toBe("$1,250");
    act(() => setWorkspaceCurrency("eur"));
    expect(getWorkspaceCurrency()).toBe("EUR");
    expect(usd(1250)).toBe("€1,250");
    expect(money(-3.5)).toBe("-€3.50");
    expect(compact(2500000)).toBe("€2.5m");
    expect(formatWorkspaceMoney(-1200)).toBe("-€1,200");
    act(() => setWorkspaceCurrency("NOT-A-CODE"));
    expect(getWorkspaceCurrency()).toBe("EUR");
    expect(currencySymbol("INR")).toBe("₹");
    expect(currencySymbol("CAD")).toBe("$");
    act(() => setWorkspaceCurrency("USD"));
  });

  it("re-renders subscribers when the currency changes", () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    const root = createRoot(host);
    function Probe() {
      return <span>{useWorkspaceCurrency()}</span>;
    }
    act(() => root.render(<Probe />));
    expect(host.textContent).toBe("USD");
    act(() => setWorkspaceCurrency("GBP"));
    expect(host.textContent).toBe("GBP");
    act(() => setWorkspaceCurrency("USD"));
    act(() => root.unmount());
  });
});
