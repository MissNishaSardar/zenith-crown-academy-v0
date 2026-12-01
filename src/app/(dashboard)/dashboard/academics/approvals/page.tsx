import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import ApprovalsDataTable from "@/components/Academics/ApprovalsDataTable";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import type { Prisma } from "@generated/prisma/client";
import { APPROVAL_ACTIONS, can } from "@/lib/auth/permissions";
import { approvalStatusNames } from "@/lib/zodSchema";
import { getFreshRoleContext, requireSession } from "@/server/guards";
import { clampPage, firstParam } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Approvals",
};

const PAGE_SIZE = 10;

const ENTITY_ACTIONS: Record<string, readonly string[]> = {
  admission: ["admission"],
  attendance: ["attendance_backdate_reopen", "attendance_floor_exception"],
  curriculum: ["curriculum_locked_edit"],
  fees: ["fee_concession"],
  hiring: ["hire"],
  marks: ["marks_submit", "marks_reopen"],
  promotion: ["promotion_apply"],
  timetable: ["timetable_change"],
  transfer: ["transfer"],
  withdrawal: ["withdrawal"],
};

const ENTITY_OPTIONS = [...Object.keys(ENTITY_ACTIONS), "all"];

const APPROVAL_MANAGE_PERMISSION: Record<string, string> = {
  admission: "academic:manage-curriculum",
  attendance_backdate_reopen: "academic:manage-attendance",
  attendance_floor_exception: "academic:manage-attendance",
  curriculum_locked_edit: "academic:manage-curriculum",
  fee_concession: "fees:manage",
  hire: "system:manage",
  marks_reopen: "academic:manage-exams",
  marks_submit: "academic:manage-exams",
  promotion_apply: "academic:manage-promotions",
  timetable_change: "academic:manage-timetable",
  transfer: "academic:manage-curriculum",
  withdrawal: "academic:manage-curriculum",
};

const MANAGER_PERMISSIONS = [
  "academic:manage-curriculum",
  "academic:manage-exams",
  "academic:manage-promotions",
  "academic:manage-attendance",
  "academic:manage-discipline",
  "academic:manage-timetable",
  "academic:manage-assignments",
] as const;

type SearchParams = {
  action?: string | string[] | undefined;
  dir?: string | string[] | undefined;
  entity?: string | string[] | undefined;
  meetingId?: string | string[] | undefined;
  page?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  status?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const toText = (payload: unknown, key: string): string => {
  if (!payload || typeof payload !== "object") return "";
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
};

const toDateKey = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const toFlag = (payload: unknown, key: string): boolean => {
  if (!payload || typeof payload !== "object") return false;
  return (payload as Record<string, unknown>)[key] === true;
};

const ApprovalsPage = async ({ searchParams }: PageProps) => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const raw = await searchParams;

  const entityParam = firstParam(raw.entity) || "admission";
  const entity =
    (ENTITY_OPTIONS as readonly string[]).includes(entityParam) ?
      entityParam
    : "admission";
  const actionParam = firstParam(raw.action);
  const actionIsSingle = (APPROVAL_ACTIONS as readonly string[]).includes(
    actionParam,
  );
  const action = actionIsSingle ? actionParam : "all";
  const statusParam = firstParam(raw.status);
  const status =
    (approvalStatusNames as readonly string[]).includes(statusParam) ?
      statusParam
    : "all";
  const meetingParam = firstParam(raw.meetingId) || "all";
  const sortParam = firstParam(raw.sort);
  const sort =
    sortParam === "status" || sortParam === "action" ? sortParam : "requested";
  const dir = firstParam(raw.dir) === "asc" ? "asc" : "desc";
  const parsedPage = Number.parseInt(firstParam(raw.page), 10);
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const actionFilter: string[] | null =
    actionIsSingle ? [actionParam]
    : entity === "all" ? null
    : [...(ENTITY_ACTIONS[entity] ?? [])];

  const isRedacted = active === "administrator";
  const isManager =
    !isRedacted &&
    active !== null &&
    MANAGER_PERMISSIONS.some((permission) => can(active, permission));

  const now = new Date();
  const myDelegations = await prisma.delegation.findMany({
    where: { toId: session.user.id },
  });
  const coversAction = (target: string): boolean =>
    myDelegations.some(
      (row) =>
        (row.scope === target || row.scope === "*") &&
        row.startAt <= now &&
        row.endAt >= now,
    );

  const canReviewFor = (target: string): boolean => {
    const permission =
      APPROVAL_MANAGE_PERMISSION[target] ?? "academic:manage-curriculum";
    if (active && can(active, permission as never)) return true;
    return coversAction(target);
  };

  const linkedStudentIds = new Set<string>();
  if (!isManager && !isRedacted) {
    const studentProfile = await prisma.studentProfile.findFirst({
      select: { id: true },
      where: { userId: session.user.id },
    });
    if (studentProfile) linkedStudentIds.add(studentProfile.id);
    const guardian = await prisma.guardian.findFirst({
      include: { studentLinks: { select: { studentId: true } } },
      where: { userId: session.user.id },
    });
    for (const link of guardian?.studentLinks ?? []) {
      linkedStudentIds.add(link.studentId);
    }
    const staff = await prisma.staffProfile.findFirst({
      select: { wardStudentId: true },
      where: { userId: session.user.id },
    });
    if (staff?.wardStudentId) linkedStudentIds.add(staff.wardStudentId);
  }

  const baseWhere: Prisma.ApprovalRequestWhereInput = {};
  if (actionFilter) {
    baseWhere.action =
      actionFilter.length === 1 ?
        (actionFilter[0] as string)
      : { in: actionFilter };
  }
  if (status !== "all") {
    baseWhere.status = status as Prisma.ApprovalRequestWhereInput["status"];
  }
  const meetingFilter =
    meetingParam !== "all" && meetingParam.trim() !== "" ?
      meetingParam.trim()
    : null;
  if (meetingFilter) {
    baseWhere.meetingId = meetingFilter;
  }

  const orderField =
    sort === "status" ? "status"
    : sort === "action" ? "action"
    : "createdAt";

  const meetingsForFilter = await prisma.meeting.findMany({
    orderBy: [{ scheduledAt: "desc" }],
    select: { id: true, scheduledAt: true, title: true },
    take: 50,
  });
  const meetingTitleMap = new Map(
    meetingsForFilter.map((row) => [row.id, row.title]),
  );

  const matchesScope = (
    payload: unknown,
    requestedBy: string,
    resolvedStudentId: string | null,
  ): boolean => {
    if (isManager || isRedacted) return true;
    if (requestedBy === session.user.id) return true;
    const direct = toText(payload, "studentId");
    if (direct && linkedStudentIds.has(direct)) return true;
    if (resolvedStudentId && linkedStudentIds.has(resolvedStudentId)) {
      return true;
    }
    return false;
  };

  const resolveEnrollmentStudents = async (
    enrollmentIds: string[],
  ): Promise<Map<string, string>> => {
    if (enrollmentIds.length === 0) return new Map();
    const rows = await prisma.enrollment.findMany({
      select: { id: true, studentId: true },
      where: { id: { in: [...new Set(enrollmentIds)] } },
    });
    return new Map(rows.map((row) => [row.id, row.studentId]));
  };

  type LoadedApproval = {
    action: string;
    createdAt: Date;
    id: string;
    meetingId: string | null;
    payload: unknown;
    reason: string | null;
    requestedBy: string;
    status: string;
  };

  let total = 0;
  let approvals: LoadedApproval[] = [];
  let pendingCount = 0;

  if (isManager || isRedacted) {
    total = await prisma.approvalRequest.count({ where: baseWhere });
    const totalPagesForClamp = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const pageForQuery = clampPage(requestedPage, totalPagesForClamp);
    approvals = await prisma.approvalRequest.findMany({
      orderBy: [{ [orderField]: dir }, { id: "asc" }],
      select: {
        action: true,
        createdAt: true,
        id: true,
        meetingId: true,
        payload: true,
        reason: true,
        requestedBy: true,
        status: true,
      },
      skip: (pageForQuery - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      where: baseWhere,
    });
    pendingCount = await prisma.approvalRequest.count({
      where: { ...baseWhere, status: "PENDING" },
    });
  } else {
    const SCOPE_CAP = 2000;
    const all = await prisma.approvalRequest.findMany({
      orderBy: [{ [orderField]: dir }, { id: "asc" }],
      select: {
        action: true,
        createdAt: true,
        id: true,
        meetingId: true,
        payload: true,
        reason: true,
        requestedBy: true,
        status: true,
      },
      take: SCOPE_CAP,
      where: baseWhere,
    });
    const enrollmentIds = all
      .map((row) => toText(row.payload, "enrollmentId"))
      .filter((id) => id !== "");
    const enrollmentMap = await resolveEnrollmentStudents(enrollmentIds);
    const scoped = all.filter((row) => {
      const enrollmentId = toText(row.payload, "enrollmentId");
      const resolved =
        enrollmentId ? (enrollmentMap.get(enrollmentId) ?? null) : null;
      return matchesScope(row.payload, row.requestedBy, resolved);
    });
    total = scoped.length;
    const pendingScoped = all.filter(
      (row) =>
        row.status === "PENDING" &&
        matchesScope(
          row.payload,
          row.requestedBy,
          toText(row.payload, "enrollmentId") ?
            (enrollmentMap.get(toText(row.payload, "enrollmentId")) ?? null)
          : null,
        ),
    );
    pendingCount = pendingScoped.length;
    const totalPagesForClamp = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const pageForQuery = clampPage(requestedPage, totalPagesForClamp);
    approvals = scoped.slice(
      (pageForQuery - 1) * PAGE_SIZE,
      pageForQuery * PAGE_SIZE,
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = clampPage(requestedPage, totalPages);

  const pageEnrollmentIds = approvals
    .map((row) => toText(row.payload, "enrollmentId"))
    .filter((id) => id !== "");
  const pageEnrollmentMap = await resolveEnrollmentStudents(pageEnrollmentIds);

  const studentIds = new Set<string>();
  for (const row of approvals) {
    const direct = toText(row.payload, "studentId");
    if (direct) studentIds.add(direct);
    const enrollmentId = toText(row.payload, "enrollmentId");
    const resolved = pageEnrollmentMap.get(enrollmentId);
    if (resolved) studentIds.add(resolved);
  }
  const students =
    studentIds.size > 0 ?
      await prisma.studentProfile.findMany({
        select: {
          admissionNo: true,
          class: { select: { name: true } },
          firstName: true,
          id: true,
          lastName: true,
          year: { select: { name: true } },
        },
        where: { id: { in: [...studentIds] } },
      })
    : [];
  const studentMap = new Map(
    students.map((row) => [
      row.id,
      {
        admissionNo: row.admissionNo,
        className: row.class.name,
        name: `${row.firstName} ${row.lastName}`,
        yearName: row.year.name,
      },
    ]),
  );

  const tableRows = approvals.map((approval) => {
    const directStudent = toText(approval.payload, "studentId");
    const enrollmentId = toText(approval.payload, "enrollmentId");
    const resolvedStudent =
      directStudent || pageEnrollmentMap.get(enrollmentId) || "";
    const resolved =
      resolvedStudent ? studentMap.get(resolvedStudent) : undefined;
    const admissionNo =
      isRedacted ? "Redacted" : (
        toText(approval.payload, "admissionNo") ||
        resolved?.admissionNo ||
        (enrollmentId ? enrollmentId.slice(0, 8) : "Pending")
      );
    const canReviewRow =
      approval.status === "PENDING" &&
      approval.requestedBy !== session.user.id &&
      canReviewFor(approval.action);
    return {
      action: approval.action,
      admissionNo,
      canReview: canReviewRow,
      className: isRedacted ? "Redacted" : (resolved?.className ?? "Pending"),
      duplicateContact: toFlag(approval.payload, "duplicateContact"),
      id: approval.id,
      isRedacted,
      meetingId: approval.meetingId ?? "",
      meetingTitle:
        approval.meetingId != null ?
          (meetingTitleMap.get(approval.meetingId) ??
          approval.meetingId.slice(0, 8))
        : "",
      reason: approval.reason ?? "",
      requested: toDateKey(approval.createdAt),
      requestedBy: approval.requestedBy,
      status: approval.status,
      studentName: isRedacted ? "Redacted" : (resolved?.name ?? "Pending"),
      wardFlag: toFlag(approval.payload, "wardFlag"),
      yearName: isRedacted ? "Redacted" : (resolved?.yearName ?? "Pending"),
    };
  });

  const delegations = await prisma.delegation.findMany({
    include: {
      from: { select: { name: true } },
      to: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 50,
  });

  const delegationRows = delegations.map((row) => ({
    endAt: toDateKey(row.endAt),
    fromId: row.fromId,
    fromName: row.from.name,
    id: row.id,
    reason: row.reason ?? "",
    scope: row.scope,
    startAt: toDateKey(row.startAt),
    toId: row.toId,
    toName: row.to.name,
  }));

  const delegateUsers = await prisma.user.findMany({
    orderBy: [{ name: "asc" }],
    select: { email: true, id: true, name: true },
    take: 100,
  });

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Approvals")} />
      <PageHeader
        subtitle="Scoped approval queue with meeting links and delegation cover"
        title="Approvals"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="approvals-entity">Entity</FieldLabel>
          <NativeSelect
            defaultValue={entity}
            id="approvals-entity"
            name="entity">
            {ENTITY_OPTIONS.map((option) => (
              <NativeSelectOption
                key={option}
                value={option}>
                {option}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="approvals-action">Action</FieldLabel>
          <NativeSelect
            defaultValue={action}
            id="approvals-action"
            name="action">
            <NativeSelectOption value="all">All actions</NativeSelectOption>
            {APPROVAL_ACTIONS.map((option) => (
              <NativeSelectOption
                key={option}
                value={option}>
                {option.replace(/_/g, " ")}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="approvals-status">Status</FieldLabel>
          <NativeSelect
            defaultValue={status}
            id="approvals-status"
            name="status">
            <NativeSelectOption value="all">All statuses</NativeSelectOption>
            {approvalStatusNames.map((option) => (
              <NativeSelectOption
                key={option}
                value={option}>
                {option}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="approvals-meeting">Meeting</FieldLabel>
          <NativeSelect
            defaultValue={meetingFilter ?? "all"}
            id="approvals-meeting"
            name="meetingId">
            <NativeSelectOption value="all">All meetings</NativeSelectOption>
            {meetingsForFilter.map((meeting) => (
              <NativeSelectOption
                key={meeting.id}
                value={meeting.id}>
                {meeting.title}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      <ApprovalsDataTable
        activeRole={active ?? ""}
        currentUserId={session.user.id}
        delegations={delegationRows}
        delegateUsers={delegateUsers}
        dir={dir}
        isRedacted={isRedacted}
        page={page}
        pendingCount={pendingCount}
        rows={tableRows}
        sort={sort}
        total={total}
        totalPages={totalPages}
      />
    </div>
  );
};

export default ApprovalsPage;
