import { describe, expect, it } from "vitest";
import { pageWindow } from "./utils";

describe("pageWindow", () => {
  it("lists every page when there are few", () => {
    expect(pageWindow(0, 5)).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps first, last and neighbours with gaps between", () => {
    expect(pageWindow(5, 12)).toEqual([0, null, 4, 5, 6, null, 11]);
  });

  it("does not add a gap next to the ends", () => {
    expect(pageWindow(1, 10)).toEqual([0, 1, 2, null, 9]);
  });
});
