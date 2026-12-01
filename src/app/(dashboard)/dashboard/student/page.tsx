import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import RoleHomeCards from "@/components/Academics/RoleHomeCards";
import prisma from "@/lib/dbClient/prisma";
import { CLASS_LOGIN_MIN_ORDER } from "@/lib/zodSchema";
import { roleDescriptions, roleLabels } from "@/lib/auth/permissions";
import { requireRole } from "@/server/guards";
import { requireSession } from "@/server/guards";

export const metadata: Metadata = {
  title: "Student",
};

const ACTIVE_ENROLLMENT = ["ENROLLED", "PROMOTED", "REPEATED"] as const;

const StudentPage = async () => {
  await requireRole("student");
  const session = await requireSession();
  const profile = await prisma.studentProfile.findFirst({
    include: { class: { select: { name: true, order: true } } },
    where: { userId: session.user.id },
  });
  if (!profile) {
    return (
      <div className="flex flex-1 flex-col gap-6">
        <BreadcrumbTrail
          items={[
            { href: "/dashboard", label: "Dashboard" },
            { label: "Student workspace" },
          ]}
        />
        <PageHeader
          subtitle={roleDescriptions.student}
          title={`${roleLabels.student} workspace`}
        />
        <p className="text-muted-foreground text-sm">
          No linked student record.
        </p>
      </div>
    );
  }
  if (profile.class.order < CLASS_LOGIN_MIN_ORDER) {
    return (
      <div className="flex flex-1 flex-col gap-6">
        <BreadcrumbTrail
          items={[
            { href: "/dashboard", label: "Dashboard" },
            { label: "Student workspace" },
          ]}
        />
        <PageHeader
          subtitle={roleDescriptions.student}
          title={`${roleLabels.student} workspace`}
        />
        <p className="text-muted-foreground text-sm">
          This account is parent managed.
        </p>
      </div>
    );
  }
  const enrollment = await prisma.enrollment.findFirst({
    include: {
      class: { select: { name: true } },
      section: { select: { name: true } },
      year: { select: { id: true, name: true, status: true } },
    },
    where: { status: { in: [...ACTIVE_ENROLLMENT] }, studentId: profile.id },
  });
  const now = new Date();
  const weekday = now.getUTCDay();
  const todayKey = now.toISOString().slice(0, 10);
  const workingDay =
    enrollment ?
      await prisma.workingDay.findFirst({
        where: {
          date: new Date(`${todayKey}T00:00:00Z`),
          yearId: enrollment.yearId,
        },
      })
    : null;
  const holidayBlock =
    workingDay?.type === "HOLIDAY" || workingDay?.type === "EXAM_BREAK";
  const todaySlots =
    enrollment && weekday >= 1 && weekday <= 5 && !holidayBlock ?
      await prisma.timetableSlot.findMany({
        include: { subject: { select: { name: true } } },
        orderBy: [{ periodNo: "asc" }],
        take: 8,
        where: {
          classId: enrollment.classId,
          dayOfWeek: weekday,
          sectionId: enrollment.sectionId,
          yearId: enrollment.yearId,
        },
      })
    : [];
  const attendanceRecords = await prisma.attendanceRecord.findMany({
    select: { status: true },
    where: { studentId: profile.id, yearId: profile.yearId },
  });
  const present = attendanceRecords.filter(
    (row) =>
      row.status === "PRESENT" ||
      row.status === "LATE" ||
      row.status === "EXCUSED",
  ).length;
  const assignments =
    enrollment ?
      await prisma.assignment.findMany({
        include: {
          subject: { select: { name: true } },
          submissions: {
            select: { status: true },
            where: { studentId: profile.id },
          },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 5,
        where: {
          classId: enrollment.classId,
          sectionId: enrollment.sectionId,
          status: "PUBLISHED",
          yearId: enrollment.yearId,
        },
      })
    : [];
  const reports = await prisma.reportCard.findMany({
    include: {
      exam: { select: { name: true } },
      year: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 5,
    where: { isLatest: true, studentId: profile.id },
  });
  const leaves = await prisma.leaveRequest.findMany({
    orderBy: [{ createdAt: "desc" }],
    select: { endDate: true, reason: true, startDate: true, status: true },
    take: 5,
    where: { studentId: profile.id },
  });
  const pendingApprovals = await prisma.approvalRequest.count({
    where: { requestedBy: session.user.id, status: "PENDING" },
  });
  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail
        items={[
          { href: "/dashboard", label: "Dashboard" },
          { label: "Student workspace" },
        ]}
      />
      <PageHeader
        subtitle={roleDescriptions.student}
        title={`${roleLabels.student} workspace`}
      />
      <RoleHomeCards
        heading="Learning"
        cards={[
          {
            count: `${present} of ${attendanceRecords.length} marked`,
            description: "Year working day rate lives on the report",
            href: "/dashboard/academics/reports",
            title: "Attendance",
          },
          {
            count: `${reports.length} latest`,
            description: "Versioned report snapshots",
            href: "/dashboard/academics/reports",
            title: "Reports",
          },
          {
            count: `${pendingApprovals} pending`,
            description: "My approval requests",
            href: "/dashboard/academics/approvals",
            title: "Approvals",
          },
          {
            description: "School notices",
            href: "/dashboard/academics/notices",
            title: "Notices",
          },
        ]}
      />
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">
          My classes today
        </h2>
        {weekday < 1 || weekday > 5 ?
          <p className="text-muted-foreground text-sm">
            No classes on weekends.
          </p>
        : holidayBlock ?
          <p className="text-muted-foreground text-sm">
            No classes today for this calendar day.
          </p>
        : todaySlots.length === 0 ?
          <p className="text-muted-foreground text-sm">
            No classes scheduled today.
          </p>
        : <ul className="flex flex-col gap-2">
            {todaySlots.map((slot) => (
              <li
                key={slot.id}
                className="rounded-xl border px-4 py-3">
                <p className="text-foreground text-sm font-medium">
                  Period {slot.periodNo} {slot.subject.name}
                </p>
                <p className="text-muted-foreground text-xs">
                  {slot.startTime} to {slot.endTime}
                </p>
              </li>
            ))}
          </ul>
        }
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">Assignments</h2>
        {assignments.length === 0 ?
          <p className="text-muted-foreground text-sm">
            No published assignments.
          </p>
        : <ul className="flex flex-col gap-2">
            {assignments.map((assignment) => (
              <li
                key={assignment.id}
                className="rounded-xl border px-4 py-3">
                <p className="text-foreground text-sm font-medium">
                  {assignment.title}
                </p>
                <p className="text-muted-foreground text-xs">
                  {assignment.subject.name}{" "}
                  {assignment.submissions[0]?.status ?? "PENDING"}
                </p>
              </li>
            ))}
          </ul>
        }
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">
          Leave status
        </h2>
        {leaves.length === 0 ?
          <p className="text-muted-foreground text-sm">No leave requests.</p>
        : <ul className="flex flex-col gap-2">
            {leaves.map((leave, index) => (
              <li
                key={`${leave.startDate.toISOString()}-${index}`}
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

export default StudentPage;
