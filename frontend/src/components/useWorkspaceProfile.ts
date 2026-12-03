import { useEffect, useState } from "react";
import { AUTH_ACCESS_UPDATED_EVENT, AUTH_STORAGE_KEYS, getStoredEmployee, getStoredEmployeeRoleName } from "@/features/auth/lib/auth-storage";

function readProfileLabel() {
  const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
  let name = "My account", role = "Member", firstName = "", email = "", avatar = "";
  try {
    const user = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEYS.user) || "{}");
    firstName = text(user?.firstName);
    email = text(user?.email);
    avatar = text(user?.avatar);
    name = [firstName, text(user?.lastName)].filter(Boolean).join(" ") || email || name;
  } catch { /* Invalid profile storage must not prevent headers from rendering. */ }
  try {
    role = getStoredEmployeeRoleName(getStoredEmployee()) || role;
  } catch { /* Storage may be unavailable independently of the profile. */ }
  const initials = name === "My account" ? "ME" : name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  return { name, role, initials, firstName, email, avatar };
}

// Display only: authorization continues to use the existing permission guards.
export function useWorkspaceProfile() {
  const [profile, setProfile] = useState(readProfileLabel);
  useEffect(() => {
    const refresh = () => setProfile(readProfileLabel());
    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return profile;
}
