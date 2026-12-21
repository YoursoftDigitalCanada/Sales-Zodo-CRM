import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(fileURLToPath(new URL("./WebsiteAnalytics.tsx", import.meta.url)), "utf8");

describe("/website-analytics field labels (UX-701)", () => {
  it.each(["name", "type", "operator", "value"])("labels each funnel step's %s field with its step number", (field) => {
    expect(page).toContain(`aria-label={\`Step \${index + 1} ${field}\`}`);
  });

  it("labels the AI Insights question and the read-only tracking snippet", () => {
    expect(page).toMatch(/<Textarea aria-label="Question for AI insights" value=\{aiPrompt\}/);
    expect(page).toMatch(/<Textarea readOnly aria-label="Tracking snippet"/);
  });
});
