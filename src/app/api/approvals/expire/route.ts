import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { logAudit } from "@/server/audit";
import { expireOldApprovals } from "@/server/admin/roleActions";
import { getFreshRoleContext } from "@/server/guards";

export const dynamic = "force-dynamic";

export const POST = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const { active } = await getFreshRoleContext(session.user.id);
  const allowed =
    active !== null &&
    (can(active, "academic:manage-curriculum") ||
      can(active, "academic:manage-promotions") ||
      can(active, "academic:manage-exams") ||
      can(active, "academic:manage-timetable") ||
      can(active, "academic:manage-attendance") ||
      can(active, "system:manage"));
  if (!allowed) {
    await logAudit({
      action: "permission-deny",
      actor: {
        email: session.user.email,
        id: session.user.id,
        role: session.user.role,
      },
      after: { blocked: true, reason: "approval-expire-denied" },
      before: null,
      entity: "approval",
      entityId: null,
    });
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const result = await expireOldApprovals(session.user.id);
  return NextResponse.json({ expired: result.expired });
};
