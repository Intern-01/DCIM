import { configure } from "@testing-library/react";

import { beforeEach } from "vitest";

import { setSession } from "@/shared/api/session";
import type { Role, Session } from "@/shared/api/session";

/** A signed-in session for tests (screens need one since phase 15). */
export function testSession(role: Role = "admin", mustChangePassword = false): Session {
  return {
    token: `test-token-${role}`,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    sessionMinutes: 60,
    user: {
      id: { admin: 1, editor: 2, viewer: 3 }[role], username: role, fullName: `Test ${role}`, email: null, mobile: null, role, isActive: true,
      mustChangePassword, lastLoginAt: null, lockedUntil: null, passwordChangedAt: null, scopes: [],
    },
  };
}

// Every test starts as the administrator; auth tests sign out or switch role themselves.
beforeEach(() => setSession(testSession()));

// Pages load on demand: with all test files running at once the first one can take over a second to appear.
configure({ asyncUtilTimeout: 4000 });
