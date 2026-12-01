"use server";

import prisma from "@/lib/dbClient/prisma";
import { noticeSchema, type noticeType } from "@/lib/zodSchema";
import { logAudit } from "@/server/audit";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireSession,
} from "@/server/guards";

const NOTICE_PUBLISHERS = [
  "principal",
  "vice_principal",
  "administrator",
] as const;

type NoticePublisher = (typeof NOTICE_PUBLISHERS)[number];

const isNoticePublisher = (active: string | null): active is NoticePublisher =>
  (NOTICE_PUBLISHERS as readonly string[]).includes(active ?? "");

const requireNoticeWrite = async () => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (!isNoticePublisher(active ?? "")) {
    await logAudit({
      action: "permission-deny",
      actor: {
        email: session.user.email,
        id: session.user.id,
        role: session.user.role,
      },
      after: {
        active: active ?? null,
        blocked: true,
        reason: "notice-write-denied",
        required: "principal, vice_principal, administrator",
      },
      before: null,
      entity: "notice",
      entityId: null,
    });
    throw new ForbiddenError("active:principal");
  }
  return {
    active: active as NoticePublisher,
    actor: {
      email: session.user.email,
      id: session.user.id,
      role: session.user.role,
    },
    session,
  };
};

const toSafeNotice = (row: unknown): Record<string, unknown> => {
  if (!row || typeof row !== "object") return {};
  const record = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of ["body", "classId", "title", "type", "yearId"]) {
    const value = record[field];
    out[field] = value instanceof Date ? value.toISOString() : (value ?? null);
  }
  return out;
};

const toFieldErrors = (
  issues: { message: string; path: (string | number)[] }[],
) => {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "root");
    if (!fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
};

export type NoticeResult =
  | { notice: { id: string }; ok: true }
  | {
      errors: Partial<
        Record<
          "body" | "classId" | "root" | "title" | "type" | "yearId",
          string
        >
      >;
      ok: false;
    };

export const createNotice = async (
  input: noticeType,
): Promise<NoticeResult> => {
  const { actor, session } = await requireNoticeWrite();
  const parsed = noticeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      errors: toFieldErrors(
        parsed.error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        })),
      ),
      ok: false,
    };
  }
  const yearId = parsed.data.yearId?.trim() ? parsed.data.yearId.trim() : null;
  const classId =
    parsed.data.classId?.trim() ? parsed.data.classId.trim() : null;
  if (yearId) {
    const year = await prisma.academicYear.findUnique({
      where: { id: yearId },
    });
    if (!year) {
      return { errors: { yearId: "Pick a valid year." }, ok: false };
    }
  }
  if (classId) {
    const schoolClass = await prisma.schoolClass.findUnique({
      where: { id: classId },
    });
    if (!schoolClass) {
      return { errors: { classId: "Pick a valid class." }, ok: false };
    }
  }
  const row = await prisma.notice.create({
    data: {
      body: parsed.data.body.trim(),
      classId,
      createdBy: session.user.id,
      title: parsed.data.title.trim(),
      type: parsed.data.type,
      yearId,
    },
  });
  await logAudit({
    action: "create",
    actor,
    after: toSafeNotice(row),
    before: null,
    entity: "notice",
    entityId: row.id,
  });
  return { notice: { id: row.id }, ok: true };
};

export type NoticeViewerScope = {
  active: string | null;
  allowedClassIds: string[];
  allowedYearIds: string[];
  held: string[];
  invitedMeetingIds: string[];
  isFullViewer: boolean;
  isPublisher: boolean;
  userId: string;
  visibleYearIds: string[];
};

export const getNoticeViewerScope = async (
  userId: string,
): Promise<NoticeViewerScope> => {
  const { active, held } = await getFreshRoleContext(userId);
  const isPublisher = isNoticePublisher(active ?? "");
  const linkedStudentIds = new Set<string>();

  const ownStudent = await prisma.studentProfile.findFirst({
    select: { id: true },
    where: { userId },
  });
  if (ownStudent) linkedStudentIds.add(ownStudent.id);

  const guardian = await prisma.guardian.findFirst({
    include: { studentLinks: { select: { studentId: true } } },
    where: { userId },
  });
  for (const link of guardian?.studentLinks ?? []) {
    linkedStudentIds.add(link.studentId);
  }

  const staff = await prisma.staffProfile.findFirst({
    select: { wardStudentId: true },
    where: { userId },
  });
  if (staff?.wardStudentId) linkedStudentIds.add(staff.wardStudentId);

  const assignments = await prisma.teacherAssignment.findMany({
    select: { classId: true, yearId: true },
    where: { isActive: true, teacherId: userId },
  });

  const linkedProfiles =
    linkedStudentIds.size > 0 ?
      await prisma.studentProfile.findMany({
        select: { classId: true, yearId: true },
        where: { id: { in: [...linkedStudentIds] } },
      })
    : [];

  const allowedYearIds = [
    ...new Set([
      ...linkedProfiles.map((row) => row.yearId),
      ...assignments.map((row) => row.yearId),
    ]),
  ];
  const allowedClassIds = [
    ...new Set([
      ...linkedProfiles.map((row) => row.classId),
      ...assignments.map((row) => row.classId),
    ]),
  ];

  const recentYears = await prisma.academicYear.findMany({
    orderBy: [{ startDate: "desc" }],
    select: { id: true },
    take: 2,
  });

  const invited = await prisma.meetingAttendee.findMany({
    select: { meetingId: true },
    where: { userId },
  });

  return {
    active: active ?? null,
    allowedClassIds,
    allowedYearIds,
    held: [...held],
    invitedMeetingIds: invited.map((row) => row.meetingId),
    isFullViewer: isPublisher,
    isPublisher,
    userId,
    visibleYearIds: recentYears.map((row) => row.id),
  };
};

export const isNoticeVisible = async (
  notice: {
    classId: string | null;
    meetingId?: string | null;
    yearId: string | null;
  },
  scope: Pick<
    NoticeViewerScope,
    "allowedClassIds" | "allowedYearIds" | "invitedMeetingIds" | "isFullViewer"
  >,
): Promise<boolean> => {
  if (notice.meetingId) {
    if (scope.isFullViewer) return true;
    return scope.invitedMeetingIds.includes(notice.meetingId);
  }
  if (scope.isFullViewer) return true;
  if (notice.yearId === null && notice.classId === null) return true;
  const inYear =
    notice.yearId === null || scope.allowedYearIds.includes(notice.yearId);
  const inClass =
    notice.classId === null || scope.allowedClassIds.includes(notice.classId);
  return inYear && inClass;
};

export type MarkReadResult =
  { ok: true } | { errors: Partial<Record<"root", string>>; ok: false };

export const markNoticeRead = async (input: {
  noticeId: string;
}): Promise<MarkReadResult> => {
  const session = await requireSession();
  const noticeId = input.noticeId?.trim() ?? "";
  if (!noticeId) {
    return { errors: { root: "Missing notice id." }, ok: false };
  }
  const notice = await prisma.notice.findUnique({
    select: { classId: true, id: true, meetingId: true, yearId: true },
    where: { id: noticeId },
  });
  if (!notice) {
    return { errors: { root: "This notice no longer exists." }, ok: false };
  }
  const scope = await getNoticeViewerScope(session.user.id);
  if (!(await isNoticeVisible(notice, scope))) {
    await logAudit({
      action: "permission-deny",
      actor: {
        email: session.user.email,
        id: session.user.id,
        role: session.user.role,
      },
      after: { blocked: true, reason: "notice-scope-denied" },
      before: null,
      entity: "notice",
      entityId: noticeId,
    });
    return {
      errors: { root: "This notice is not visible to you." },
      ok: false,
    };
  }
  await prisma.noticeRead.upsert({
    create: { noticeId, userId: session.user.id },
    update: { readAt: new Date() },
    where: { noticeId_userId: { noticeId, userId: session.user.id } },
  });
  return { ok: true };
};

const HEADER_TAKE = 8;

export type HeaderNoticeItem = {
  body: string;
  createdAt: string;
  id: string;
  title: string;
  type: string;
};

export const getHeaderNotices = async (): Promise<{
  notices: HeaderNoticeItem[];
  unreadCount: number;
}> => {
  const session = await requireSession();
  const scope = await getNoticeViewerScope(session.user.id);
  const base: {
    yearId?: string | { in: string[] } | null;
    OR?: { yearId: string | null }[];
  } = {};
  if (scope.visibleYearIds.length > 0) {
    base.OR = [
      { yearId: null },
      ...scope.visibleYearIds.map((id) => ({ yearId: id as string | null })),
    ];
  }

  if (scope.isFullViewer) {
    const unreadWhere = {
      ...base,
      reads: { none: { userId: session.user.id } },
    };
    const [unreadCount, rows] = await Promise.all([
      prisma.notice.count({ where: unreadWhere }),
      prisma.notice.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          body: true,
          createdAt: true,
          id: true,
          title: true,
          type: true,
        },
        take: HEADER_TAKE,
        where: unreadWhere,
      }),
    ]);
    return {
      notices: rows.map((row) => ({
        body: row.body,
        createdAt: row.createdAt.toISOString(),
        id: row.id,
        title: row.title,
        type: row.type,
      })),
      unreadCount,
    };
  }

  const all = await prisma.notice.findMany({
    include: {
      reads: {
        select: { userId: true },
        where: { userId: session.user.id },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    where: base,
  });
  const visibility = await Promise.all(
    all.map((row) => isNoticeVisible(row, scope)),
  );
  const scoped = all.filter((_, index) => visibility[index]);
  const unread = scoped.filter((row) => row.reads.length === 0);
  return {
    notices: unread.slice(0, HEADER_TAKE).map((row) => ({
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      id: row.id,
      title: row.title,
      type: row.type,
    })),
    unreadCount: unread.length,
  };
};
