import { describe, expect, it } from "vitest";
import { timerElapsedSeconds } from "./utils";

const start = new Date("2026-12-01T10:00:00Z");

describe("timerElapsedSeconds (NEW-062)", () => {
  it("counts from the start minus earlier pauses while running", () => {
    expect(timerElapsedSeconds({ isRunning: true, isPaused: false, startTime: start, pausedTime: 60 }, null, start.getTime() + 600_000)).toBe(540);
  });

  it("stays frozen at the pause start while paused, even after a reload much later", () => {
    const pausedAt = start.getTime() + 300_000;
    expect(timerElapsedSeconds({ isRunning: true, isPaused: true, startTime: start, pausedTime: 0 }, pausedAt, pausedAt + 3_600_000)).toBe(300);
  });

  it("is zero when the timer is stopped", () => {
    expect(timerElapsedSeconds({ isRunning: false, isPaused: false, startTime: null, pausedTime: 0 }, null)).toBe(0);
  });
});
