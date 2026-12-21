import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./Chat.css", import.meta.url)), "utf8");

describe("/chats row menu on touch screens (UX-554)", () => {
  it("keeps the time clear of the always-visible 44px menu button", () => {
    const touch = css.slice(css.indexOf("@media (hover: none)"));
    const padding = touch.match(/\.ch-conv-li \.ms-conv-top \{\s*padding-right: (\d+)px;/);
    expect(padding).not.toBeNull();
    // 44px button + 8px inset from the row edge.
    expect(Number(padding![1])).toBeGreaterThanOrEqual(52);
  });
});
