import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";

import { clearSession, expiryDelay, hasRole, useSession } from "@/shared/api/session";
import type { Role } from "@/shared/api/session";
import { StatusBadge } from "@/shared/ui/Status";

import { SectionPage } from "../pages/SectionPage";

/** Every screen except sign-in: no session → login page; a password to change → that page first. */
export function RequireAuth() {
  const session = useSession();
  const location = useLocation();
  const queryClient = useQueryClient();
  const from = location.pathname + location.search;

  // Sign out exactly when the token runs out, and drop the signed-out user's cached data.
  useEffect(() => {
    if (!session) {
      queryClient.clear();
      return;
    }
    const t = window.setTimeout(clearSession, expiryDelay(session));
    return () => window.clearTimeout(t);
  }, [session, queryClient]);

  if (!session) return <Navigate to="/login" replace state={{ from }} />;
  if (session.user.mustChangePassword) return <Navigate to="/change-password" replace state={{ from }} />;
  return <Outlet />;
}

/** Screens for a role and above (Settings = administrators). Others see the frame with an access line. */
export function RequireRole({ role, title }: { role: Role; title: string }) {
  const session = useSession();
  if (hasRole(session, role)) return <Outlet />;
  return (
    <SectionPage title={title}>
      <div className="box box-primary">
        <div className="box-body flex items-center gap-2">
          <StatusBadge level="crit">Access denied</StatusBadge>
          <span>
            Role {session?.user.role ?? "—"}, required {role}
          </span>
        </div>
      </div>
    </SectionPage>
  );
}
