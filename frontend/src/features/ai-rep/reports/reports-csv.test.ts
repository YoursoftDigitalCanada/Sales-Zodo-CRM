import { describe, expect, it } from "vitest";
import { buildResultsCsv, csvCell, csvFileName, csvLine } from "./reports-csv";
import { sampleReport } from "./reports-fixture";

describe("csvCell: formula injection", () => {
  it.each(["=SUM(A1:A9)", "+1+1", "-2+3", "@cmd", "\tTab", "\rReturn", '=HYPERLINK("http://evil.example","click")'])("neutralises %j", (text) => {
    const cell = csvCell(text);
    const inner = cell.startsWith('"') ? cell.slice(1) : cell;
    expect(inner.startsWith("'")).toBe(true);
    expect(/^[=+\-@\t\r]/.test(inner)).toBe(false);
  });
  it("leaves normal text, and real numbers (even negative ones), alone", () => {
    expect(csvCell("Roof repair")).toBe("Roof repair");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(null)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });
  it("quotes commas, quotes and line breaks, and doubles the quotes", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvLine(["a", "b,c", 1])).toBe('a,"b,c",1');
  });
});

describe("buildResultsCsv", () => {
  it("writes every section, and a product a lead could have named with a formula is neutralised", () => {
    const report = sampleReport();
    report.products[0].product = "=cmd|' /C calc'!A0";
    const csv = buildResultsCsv(report);
    for (const title of ["Funnel", "Email", "Calls", "Messages", "By product", "By step", "Opt-outs", "Meetings", "Lookups during calls", "Cost estimate"]) expect(csv).toContain(title);
    expect(csv).toContain("'=cmd");
    expect(csv.split("\n").some((line) => /^[=+\-@]/.test(line))).toBe(false);
    expect(csv).toContain("not measured");
  });
  it("names the file after the dates", () => {
    expect(csvFileName(sampleReport())).toBe("ai-sales-rep-results-2026-12-01-to-2026-12-07.csv");
  });
});
