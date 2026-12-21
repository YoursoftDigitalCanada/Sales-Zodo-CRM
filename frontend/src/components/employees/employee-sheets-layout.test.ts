import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const shell = read("../../styles/planora/shell.css");
const addEmployee = read("./AddEmployeeDialog.tsx");
const addDepartment = read("./AddDepartmentDialog.tsx");

function keyframes(name: string) {
  const start = shell.indexOf(`@keyframes ${name}`);
  expect(start).toBeGreaterThan(-1);
  const end = shell.indexOf("\n}\n", start);
  return shell.slice(start, end);
}

describe("dialog open/close animation", () => {
  // P1: the keyframes hard-coded translate(-50%, -50%), and with fill-mode both
  // that beat the bottom sheet's translate-x-0/translate-y-0, so the Add Employee
  // and Add Department sheets rendered at x=-172, y=-309 on a 375 px phone.
  it.each(["pl-dialog-in", "pl-dialog-out"])("%s follows the element's own Tailwind translate", (name) => {
    const block = keyframes(name);
    expect(block).not.toMatch(/translate\(-50%,\s*-50%\)/);
    expect(block).toMatch(/translate\(var\(--tw-translate-x, -50%\), var\(--tw-translate-y, -50%\)\)/);
  });
});

describe("employee and department phone sheets", () => {
  it.each([
    ["AddEmployeeDialog", addEmployee],
    ["AddDepartmentDialog", addDepartment],
  ])("%s sheet is full width and pinned to the bottom", (_name, src) => {
    expect(src).toMatch(/"left-0 top-auto bottom-0 w-full [^"]*translate-x-0 translate-y-0/);
  });

  // UX-645: the form is a grid item of the dialog; without min-w-0 the sideways
  // scrolling TabsList widened the whole form past the 375 px sheet.
  it("lets the Add Employee tab list scroll instead of widening the form", () => {
    expect(addEmployee).toMatch(/className="min-w-0 space-y-6"/);
    expect(addEmployee).toMatch(/<TabsList className={`flex w-full justify-start overflow-x-auto/);
  });
});

describe("leave request duration box (UX-664)", () => {
  it("draws the Total Duration label in ink-2 in light mode (about 9.3:1 on the lavender box)", () => {
    const leave = read("./AddLeaveRequestDialog.tsx");
    expect(leave).toMatch(/<span className="text-pl-ink-2 dark:text-muted-foreground">Total Duration<\/span>/);
  });
});
