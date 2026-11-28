import DashboardShell from "@/components/Layout/DashboardShell";
import {
  displayLogoPath,
  displaySchoolName,
  getSchoolBranding,
} from "@/lib/school-branding";
import { LayoutProps } from "@/lib/types";
import { can } from "@/lib/auth/permissions";
import prisma from "@/lib/dbClient/prisma";
import { requireSession } from "@/server/guards";

const DashboardRootLayout = async ({ children }: LayoutProps) => {
  const session = await requireSession();
  const branding = await getSchoolBranding();
  const canViewAcademics = can(session.user.role, "academic:view");
  const [pendingApprovals, pendingLeave] =
    canViewAcademics ?
      await Promise.all([
        prisma.approvalRequest.count({ where: { status: "PENDING" } }),
        prisma.leaveRequest.count({ where: { status: "PENDING" } }),
      ])
    : [0, 0];
  const impersonatedBy =
    (
      session.session as unknown as {
        impersonatedBy?: string | null | undefined;
      }
    )?.impersonatedBy ?? null;
  return (
    <DashboardShell
      userEmail={session.user.email}
      userImage={session.user.image}
      userName={session.user.name}
      storedRole={session.user.role}
      sidebarLogoSrc={displayLogoPath(branding)}
      sidebarSchoolName={displaySchoolName(branding)}
      pendingApprovals={pendingApprovals}
      pendingLeave={pendingLeave}
      initialImpersonatedBy={impersonatedBy}
      initialImpersonatedName={session.user.name}>
      {children}
    </DashboardShell>
  );
};

export default DashboardRootLayout;
