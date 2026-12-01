import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import RoleHomeCards from "@/components/Academics/RoleHomeCards";
import prisma from "@/lib/dbClient/prisma";
import { roleDescriptions, roleLabels } from "@/lib/auth/permissions";
import { requireRole } from "@/server/guards";
import { getFreshRoleContext, requireSession } from "@/server/guards";

export const metadata: Metadata = {
  title: "Teacher",
};

const toDateKey = (value: Date): string => value.toISOString().slice(0, 10);

const TeacherPage = async () => {
  await requireRole("teacher");
  const session = await requireSession();
  await getFreshRoleContext(session.user.id);
  const now = new Date();
  const weekday = now.getUTCDay();
  const todayKey = toDateKey(now);
  const currentYear = await prisma.academicYear.findFirst({
    where: { status: "CURRENT" },
  });
  const assignments = await prisma.teacherAssignment.findMany({
    include: {
      class: { select: { name: true } },
      section: { select: { name: true } },
      subject: { select: { name: true } },
      year: { select: { name: true, status: true } },
    },
    where: { isActive: true, teacherId: session.user.id },
  });
  const isSchoolDay = weekday >= 1 && weekday <= 5;
  const workingDay =
    currentYear ?
      await prisma.workingDay.findFirst({
        where: {
          yearId: currentYear.id,
          date: new Date(`${todayKey}T00:00:00Z`),
        },
      })
    : null;
  const holidayBlock =
    workingDay?.type === "HOLIDAY" || workingDay?.type === "EXAM_BREAK";
  const todaySlots =
    currentYear && isSchoolDay && !holidayBlock ?
      await prisma.timetableSlot.findMany({
        include: {
          class: { select: { name: true } },
          section: { select: { name: true } },
          subject: { select: { name: true } },
        },
        orderBy: [{ periodNo: "asc" }],
        where: {
          classId: { in: assignments.map((row) => row.classId) },
          dayOfWeek: weekday,
          teacherId: session.user.id,
          yearId: currentYear.id,
        },
        take: 8,
      })
    : [];
  const draftMarks = await prisma.mark.count({
    where: { enteredBy: session.user.id, status: "DRAFT" },
  });
  const submittedWork = await prisma.assignmentSubmission.count({
    where: {
      assignment: { createdBy: session.user.id },
      status: "SUBMITTED",
    },
  });
  const coverDuties = await prisma.substitution.findMany({
    include: {
      slot: {
        include: {
          class: { select: { name: true } },
          section: { select: { name: true } },
          subject: { select: { name: true } },
        },
      },
    },
    orderBy: [{ date: "asc" }],
    take: 5,
    where: { coverTeacherId: session.user.id, status: "APPROVED" },
  });
  const staff = await prisma.staffProfile.findFirst({
    select: { id: true },
    where: { userId: session.user.id },
  });
  const leaves =
    staff ?
      await prisma.leaveRequest.findMany({
        orderBy: [{ createdAt: "desc" }],
        select: { endDate: true, reason: true, startDate: true, status: true },
        take: 5,
        where: { staffId: staff.id },
      })
    : [];
  const pendingApprovals = await prisma.approvalRequest.count({
    where: { requestedBy: session.user.id, status: "PENDING" },
  });
  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail
        items={[
          { href: "/dashboard", label: "Dashboard" },
          { label: "Teacher workspace" },
        ]}
      />
      <PageHeader
        subtitle={roleDescriptions.teacher}
        title={`${roleLabels.teacher} workspace`}
      />
      <RoleHomeCards
        heading="Work queues"
        cards={[
          {
            count: `${draftMarks} draft`,
            description: "Marks needing entry",
            href: "/dashboard/academics/reports",
            title: "Marking queue",
          },
          {
            count: `${submittedWork} submitted`,
            description: "Assignments waiting for grading",
            href: "/dashboard/academics/reports",
            title: "Grading queue",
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
        {!isSchoolDay ?
          <p className="text-muted-foreground text-sm">
            No classes on weekends.
          </p>
        : holidayBlock ?
          <p className="text-muted-foreground text-sm">
            No classes today for this calendar day.
          </p>
        : todaySlots.length === 0 ?
          <p className="text-muted-foreground text-sm">
            No classes assigned today.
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
                  {slot.class.name} {slot.section.name} {slot.startTime} to{" "}
                  {slot.endTime}
                </p>
              </li>
            ))}
          </ul>
        }
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">
          Cover duties
        </h2>
        {coverDuties.length === 0 ?
          <p className="text-muted-foreground text-sm">
            No approved cover duties upcoming.
          </p>
        : <ul className="flex flex-col gap-2">
            {coverDuties.map((cover) => (
              <li
                key={cover.id}
                className="rounded-xl border px-4 py-3">
                <p className="text-foreground text-sm font-medium">
                  {cover.slot.class.name} {cover.slot.section.name}{" "}
                  {cover.slot.subject.name}
                </p>
                <p className="text-muted-foreground text-xs">
                  {cover.date.toISOString().slice(0, 10)} {cover.reason}
                </p>
              </li>
            ))}
          </ul>
        }
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-foreground text-base font-semibold">
          Leave requests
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

export default TeacherPage;
