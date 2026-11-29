// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AxiosAdapter, AxiosResponse } from "axios";

vi.mock("@/features/auth/lib/auth-storage", () => ({ getAccessToken: () => null, clearAuthSession: vi.fn() }));
vi.mock("@/lib/user-localization", () => ({
  getUserLocalizationSnapshot: () => ({ timezone: "America/Toronto", locale: "en-CA" }),
}));

import apiClient from "./http-client";
import { createContract, importContractDraft } from "@/features/contracts/services/contracts-service";

const originalAdapter = apiClient.defaults.adapter;

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

describe("API request bodies", () => {
  it("keeps contract PDF uploads as FormData for multipart parsing", async () => {
    let body: unknown;
    let contentType: string | undefined;
    apiClient.defaults.adapter = (async (config) => {
      body = config.data;
      contentType = String(config.headers.getContentType() ?? "");
      return { data: { data: { sourceFileName: "agreement.pdf" } }, status: 200, statusText: "OK", headers: {}, config } as AxiosResponse;
    }) satisfies AxiosAdapter;

    const file = new File(["%PDF-1.7"], "agreement.pdf", { type: "application/pdf" });
    await importContractDraft(file);

    expect(body).toBeInstanceOf(FormData);
    expect(contentType).not.toContain("application/json");
    expect((body as FormData).get("file")).toBe(file);
  });

  it("continues to serialize ordinary contract requests as JSON", async () => {
    let body: unknown;
    let contentType: string | undefined;
    apiClient.defaults.adapter = (async (config) => {
      body = config.data;
      contentType = String(config.headers.getContentType() ?? "");
      return { data: { data: { id: "contract-1" } }, status: 200, statusText: "OK", headers: {}, config } as AxiosResponse;
    }) satisfies AxiosAdapter;

    await createContract({ title: "Service Agreement" });

    expect(contentType).toContain("application/json");
    expect(JSON.parse(body as string)).toEqual({ title: "Service Agreement" });
  });
});
