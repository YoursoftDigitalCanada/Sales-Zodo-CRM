import { useMemo } from "react";

import {
  getCurrentTenantPlan,
  getWhatsAppPlanAccess,
  type WhatsAppConnection,
} from "./whatsapp-store";

export function useWhatsAppIntegration() {
  return useMemo(() => {
    const plan = getCurrentTenantPlan();
    const access = getWhatsAppPlanAccess(plan);
    const connections: WhatsAppConnection[] = [];

    return {
      plan,
      access,
      connections,
      primaryConnection: connections[0] ?? null,
      isConnected: connections.length > 0,
      hasCapacity: connections.length < access.maxNumbers,
    };
  }, []);
}
