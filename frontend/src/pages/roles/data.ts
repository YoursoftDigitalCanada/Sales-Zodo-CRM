import { Shield, Users, Lock, FileText, type LucideIcon } from "lucide-react";

// Roles, permissions, users and audit entries all come from the API (see roles-api.ts).
// The old mock roles, users and audit log that sat here were never rendered and have been removed.

export type RolesTab = "roles" | "permissions" | "users" | "audit";

export interface RolesTabItem {
    id: RolesTab;
    label: string;
    icon: LucideIcon;
}

export const rolesTabs: RolesTabItem[] = [
    { id: "roles", label: "Roles", icon: Shield },
    { id: "permissions", label: "Permission Matrix", icon: Lock },
    { id: "users", label: "User Assignments", icon: Users },
    { id: "audit", label: "Audit Log", icon: FileText },
];
