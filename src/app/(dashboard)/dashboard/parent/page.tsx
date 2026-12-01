import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import RoleHomeCards from "@/components/Academics/RoleHomeCards";
import prisma from "@/lib/dbClient/prisma";
import { roleDescriptions, roleLabels } from "@/lib/auth/permissions";
import { getChecklistProgress } from "@/lib/zodSchema";
import { requireRole } from "@/server/guards";
import { getFreshRoleContext, requireSession } from "@/server/guards";

export const metadata: Metadata = {
  title: "Parent",
};

const ParentPage = async () => {
  await requireRole("parent");
  const session = await requireSession();
  await getFreshRoleContext(session.user.id);
  const guardian = await prisma.guardian.findFirst({
    include: {
      studentLinks: {
        include: {
          student: {
            include: {
              class: { select: { name: true } },
              section: { select: { name: true } },
              year: { select: { name: true } },
            },
          },
        },
      },
    },
    where: { userId: session.user.id },
  });
  const links = guardian?.studentLinks ?? [];
  const studentIds = links.map((link) => link.studentId);
  const documents =
    studentIds.length > 0 ?
      await prisma.documentChecklist.findMany({
        select: { status: true, studentId: true },
        where: { studentId: { in: studentIds } },
      })
    : [];
  const leaves =
    studentIds.length > 0 ?
      await prisma.leaveRequest.findMany({
        orderBy: [{ createdAt: "desc" }],
        select: {
          endDate: true,
          reason: true,
          startDate: true,
          status: true,
          studentId: true,
        },
        take: 5,
        where: { studentId: { in: studentIds } },
      })
    : [];
  const pendingApprovals = await prisma.approvalRequest.count({
    where: { requestedBy: session.user.id, status: "PENDING" },
  });
  const hasFeeAccess = links.some((link) => link.canViewFees);
  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail
        items={[
          { href: "/dashboard", label: "Dashboard" },
          { label: "Parent workspace" },
        ]}
      />
      <PageHeader
        subtitle={roleDescriptions.parent}
        title={`${roleLabels.parent} workspace`}
      />
      <RoleHomeCards
        heading="My children"
        cards={links.map((link) => {
          const items = documents.filter(
            (doc) => doc.studentId === link.studentId,
          );
          const progress = getChecklistProgress(items);
          return {
            count: link.student.admissionNo,
            description:
              `${link.student.class.name} ${link.student.section?.name ?? ""} ${link.student.year.name}`.trim(),
            href: `/dashboard/academics/reports?search=${encodeURIComponent(link.student.admissionNo)}`,
            progress: [
              { label: "Documents ready", percent: progress.percentReady },
              {
                label: "Documents verified",
                percent: progress.percentVerified,
              },
            ],
            title: `${link.student.firstName} ${link.student.lastName}`,
          };
        })}
      />
      <RoleHomeCards
        heading="Fees and updates"
        cards={[
          ...(hasFeeAccess ?
            [
              {
                description: "Fee receipts for linked students",
                href: "/dashboard/academics/notices?type=FEE_RECEIPT",
                title: "Fee receipts",
              },
            ]
          : []),
          {
            description: "School notices for linked students",
            href: "/dashboard/academics/notices",
            title: "Notices",
          },
          {
            count: `${pendingApprovals} pending`,
            description: "My approval requests",
            href: "/dashboard/academics/approvals",
            title: "Approvals",
          },
          {
            description: "Versioned report snapshots for linked students",
            href: "/dashboard/academics/reports",
            title: "Reports",
          },
        ]}
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">
          Leave status
        </h2>
        {leaves.length === 0 ?
          <p className="text-muted-foreground text-sm">
            No leave requests for linked students.
          </p>
        : <ul className="flex flex-col gap-2">
            {leaves.map((leave) => (
              <li
                key={`${leave.studentId}-${leave.startDate.toISOString()}`}
                className="rounded-xl border px-4 py-3">
                <p className="text-foreground text-sm font-medium">
                  {leave.status}
                </p>
                <p className="text-muted-foreground text-xs">
                  {leave.startDate.toISOString().slice(0, 10)} to{" "}
                  {leave.endDate.toISOString().slice(0, 10)} {leave.reason}
                </p>
              </li>
            ))}
          </ul>
        }
      </section>
    </div>
  );
};

export default ParentPage;
