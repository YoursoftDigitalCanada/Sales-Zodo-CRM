import { describe, expect, it } from "vitest";
import { getReplayUnavailableState } from "./replay-availability";

describe("getReplayUnavailableState", () => {
  const base = { isLoading: false, isError: false, status: "READY" };

  it("does not tell users to wait when later chunks are missing the page snapshot", () => {
    const state = getReplayUnavailableState({ ...base, chunks: [{ events: [{ type: 3 }] }] });
    expect(state.title).toBe("Page snapshot missing");
    expect(state.message).toContain("refreshing will not restore it");
  });

  it("shows a temporary state only when the recording has no chunks yet", () => {
    expect(getReplayUnavailableState({ ...base, status: "RECORDING", chunks: [] }).title).toBe("Waiting for recording");
  });

  it("separates loading and API errors from missing replay data", () => {
    expect(getReplayUnavailableState({ ...base, isLoading: true }).title).toBe("Loading replay");
    expect(getReplayUnavailableState({ ...base, isError: true }).title).toBe("Could not load replay");
  });

  it("recognizes a saved full snapshot", () => {
    expect(getReplayUnavailableState({
      ...base,
      chunks: [{ events: [{ type: 2, data: { node: { id: 1 } } }] }],
    }).title).toBe("Recording too short");
  });
});
