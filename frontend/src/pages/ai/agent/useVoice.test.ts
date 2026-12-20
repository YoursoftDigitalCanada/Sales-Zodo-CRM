import { describe, expect, it } from "vitest";
import { voiceErrorMessage } from "./useVoice";

describe("voiceErrorMessage", () => {
  it("explains a blocked microphone", () => {
    expect(voiceErrorMessage("not-allowed")).toMatch(/Microphone access is blocked/);
  });
  it("says when no speech was heard", () => {
    expect(voiceErrorMessage("no-speech")).toMatch(/No speech/);
  });
  it("stays quiet when the user stopped listening", () => {
    expect(voiceErrorMessage("aborted")).toBe("");
    expect(voiceErrorMessage(undefined)).toBe("");
  });
  it("has a fallback for other errors", () => {
    expect(voiceErrorMessage("something-new")).toMatch(/Voice input stopped/);
  });
});
