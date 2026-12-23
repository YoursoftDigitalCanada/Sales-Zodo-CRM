import api from "@/lib/axios";

interface AccessContextResponse {
  permissions: string[];
  employee: unknown;
  /** The workspace's current plan and modules; absent from older servers. */
  tenant?: unknown;
}

export async function getCurrentAccessContext(): Promise<AccessContextResponse> {
  const response = await api.get("/permissions/current");
  return response.data?.data as AccessContextResponse;
}
