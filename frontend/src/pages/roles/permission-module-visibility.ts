import { isRoofingProductVariant } from "@/lib/public-product-config";

const SALES_CRM_PERMISSION_MODULES = new Set([
  "dashboard", "calendar", "tasks", "leads", "lead-sources", "forms", "tags",
  "clients", "contacts", "groups", "projects", "task_pipeline", "meetings", "calls",
  "time-tracking", "sequences", "email_templates", "quotes", "contracts", "invoices",
  "payments", "bookkeeping", "services", "subscriptions", "pricing_plans", "emails", "chat",
  "notifications", "files", "folders", "sales_assistant", "email_generator", "lead_scoring",
  "deal_insights", "users", "employees", "roles", "reports", "analytics", "forecast",
  "website_analytics", "tenants", "settings", "automation", "support", "audit",
]);

export function isPermissionModuleVisible(
  moduleName: string,
  roofingVariant: boolean = isRoofingProductVariant,
): boolean {
  return roofingVariant || SALES_CRM_PERMISSION_MODULES.has(moduleName);
}
