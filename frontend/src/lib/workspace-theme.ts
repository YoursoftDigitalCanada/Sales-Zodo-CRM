import type { WorkspaceTheme } from "@/features/settings/services/settings-service";

export const WORKSPACE_THEME_STORAGE_KEY = "zodo-workspace-theme";

export function normalizeWorkspaceTheme(value: string | null | undefined): WorkspaceTheme {
  return value === "dark" ? "dark" : "light";
}

export function readStoredWorkspaceTheme(): WorkspaceTheme | null {
  if (typeof window === "undefined") {
    return null;
  }

  const candidates = [
    localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY),
    localStorage.getItem("zodo-theme"),
    localStorage.getItem("theme"),
  ];

  const match = candidates.find((candidate) => candidate === "light" || candidate === "dark");
  return match ? normalizeWorkspaceTheme(match) : null;
}

export function syncLegacyThemeStorage(theme: WorkspaceTheme): void {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.setItem(WORKSPACE_THEME_STORAGE_KEY, theme);
  localStorage.setItem("zodo-theme", theme);
  localStorage.setItem("theme", theme);
}

// "System" (follow the OS colour scheme) is a per-device choice. While it is
// set, the workspace theme from the server is not applied on this device.
const DEVICE_THEME_KEY = "zodo-device-theme";

export function isDeviceFollowingSystemTheme(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(DEVICE_THEME_KEY) === "system";
  } catch {
    return false;
  }
}

export function setDeviceFollowsSystemTheme(follow: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (follow) localStorage.setItem(DEVICE_THEME_KEY, "system");
    else localStorage.removeItem(DEVICE_THEME_KEY);
  } catch {
    // Storage unavailable: the choice applies for this visit only.
  }
}
