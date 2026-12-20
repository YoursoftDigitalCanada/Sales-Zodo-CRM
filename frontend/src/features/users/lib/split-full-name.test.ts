import { describe, expect, it } from "vitest";
import { splitFullName } from "./split-full-name";

describe("splitFullName", () => {
  it("keeps single-word names without a placeholder last name", () => {
    expect(splitFullName("Madonna")).toEqual({ firstName: "Madonna", lastName: "" });
    expect(splitFullName("jo")).toEqual({ firstName: "jo", lastName: "" });
  });

  it("splits on the first space and keeps the rest as the last name", () => {
    expect(splitFullName("  Ana  de la Cruz ")).toEqual({ firstName: "Ana", lastName: "de la Cruz" });
  });

  it("returns empty parts for a blank name", () => {
    expect(splitFullName("   ")).toEqual({ firstName: "", lastName: "" });
  });
});
