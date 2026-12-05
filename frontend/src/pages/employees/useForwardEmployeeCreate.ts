import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/**
 * The shell top bar shows "Add Employee" on every /employees/* page and
 * dispatches `zodo:employees-create`. Only the All Employees page owns the
 * add dialog, so sibling pages forward the request there (?new=1 opens it;
 * the permission check happens on that page).
 */
export function useForwardEmployeeCreate() {
  const navigate = useNavigate();
  useEffect(() => {
    const forward = () => navigate("/employees?new=1");
    window.addEventListener("zodo:employees-create", forward);
    return () => window.removeEventListener("zodo:employees-create", forward);
  }, [navigate]);
}
