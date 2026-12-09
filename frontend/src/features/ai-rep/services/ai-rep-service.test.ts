// QA tests for the AI Sales Rep API client: paths, verbs, bodies, unwrap and id encoding.
import { beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: http }));

import { aiRepApi } from "./ai-rep-service";

const wrapped = (data: unknown) => ({ data: { success: true, data } });

beforeEach(() => {
  http.get.mockReset().mockResolvedValue(wrapped({ ok: 1 }));
  http.post.mockReset().mockResolvedValue(wrapped({ ok: 1 }));
  http.put.mockReset().mockResolvedValue(wrapped({ ok: 1 }));
});

describe("aiRepApi", () => {
  it("unwraps { success, data } responses", async () => {
    http.get.mockResolvedValueOnce(wrapped({ settings: { enabled: false } }));
    expect(await aiRepApi.getSettings()).toEqual({ settings: { enabled: false } });
    expect(http.get).toHaveBeenCalledWith("/ai-rep/settings");
  });

  it("falls back to the raw body when there is no data envelope", async () => {
    http.get.mockResolvedValueOnce({ data: { counts: {} } });
    expect(await aiRepApi.overview()).toEqual({ counts: {} });
    expect(http.get).toHaveBeenCalledWith("/ai-rep/overview");
  });

  it("uses the documented verbs and paths", async () => {
    await aiRepApi.updateSettings({ enabled: true });
    expect(http.put).toHaveBeenCalledWith("/ai-rep/settings", { enabled: true });
    await aiRepApi.list({ status: "ACTIVE", q: "ada", limit: 100 });
    expect(http.get).toHaveBeenCalledWith("/ai-rep/enrollments", { params: { status: "ACTIVE", q: "ada", limit: 100 } });
    await aiRepApi.list();
    expect(http.get).toHaveBeenLastCalledWith("/ai-rep/enrollments", { params: {} });
    await aiRepApi.enroll(["a", "b"]);
    expect(http.post).toHaveBeenCalledWith("/ai-rep/enrollments", { leadIds: ["a", "b"] });
    await aiRepApi.pauseAll();
    expect(http.post).toHaveBeenCalledWith("/ai-rep/pause-all");
    await aiRepApi.resumeAll();
    expect(http.post).toHaveBeenCalledWith("/ai-rep/resume-all");
  });

  it("per-enrollment actions hit the right path", async () => {
    for (const action of ["pause", "resume", "stop", "takeover"] as const) {
      await aiRepApi[action]("id-1");
      expect(http.post).toHaveBeenLastCalledWith(`/ai-rep/enrollments/id-1/${action}`);
    }
  });

  it("approve sends {} when unedited (the API is .strict()) and the edits otherwise", async () => {
    await aiRepApi.approve("id-1");
    expect(http.post).toHaveBeenLastCalledWith("/ai-rep/enrollments/id-1/approve", {});
    await aiRepApi.approve("id-1", { subject: "S", body: "B" });
    expect(http.post).toHaveBeenLastCalledWith("/ai-rep/enrollments/id-1/approve", { subject: "S", body: "B" });
  });

  it("encodes ids so a crafted id cannot change the path", async () => {
    await aiRepApi.forLead("../settings");
    expect(http.get).toHaveBeenLastCalledWith("/ai-rep/leads/..%2Fsettings");
    await aiRepApi.stop("x/../../pause-all");
    expect(http.post).toHaveBeenLastCalledWith("/ai-rep/enrollments/x%2F..%2F..%2Fpause-all/stop");
  });

  it("passes errors through so the screens can show them", async () => {
    http.post.mockRejectedValueOnce({ response: { status: 403, data: { message: "Only an owner or admin can do this." } } });
    await expect(aiRepApi.pauseAll()).rejects.toMatchObject({ response: { status: 403 } });
  });
});
