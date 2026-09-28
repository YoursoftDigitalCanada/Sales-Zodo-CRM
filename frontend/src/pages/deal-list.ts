import { getDeals, type ProjectEntity } from "@/features/projects/services/projects-service";

export async function loadAllDeals(): Promise<ProjectEntity[]> {
  const deals: ProjectEntity[] = [];
  const pageSize = 200;
  for (let page = 1; page <= 1000; page += 1) {
    const batch = await getDeals({ page, limit: pageSize, sortBy: "updatedAt", sortOrder: "desc" });
    deals.push(...batch);
    if (batch.length < pageSize) return deals;
  }
  throw new Error("Deal list exceeds the supported page count.");
}
