import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// UX-213: /crm stays a route (old links keep working) but goes straight to the dashboard.
const app = readFileSync(fileURLToPath(new URL("./App.tsx", import.meta.url)), "utf8");

describe("/crm route", () => {
  it("redirects to the dashboard instead of showing the marketing page", () => {
    expect(app).toMatch(/<Route path="\/crm" element={<Navigate to="\/dashboard" replace \/>} \/>/);
    expect(app).not.toMatch(/<CRMPage\s*\/>/);
  });

  it("keeps the CRM sub-routes such as notes", () => {
    expect(app).toMatch(/path="\/notes"|path="\/crm\//);
  });
});
