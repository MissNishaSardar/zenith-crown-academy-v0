"use server";

import prisma from "@/lib/dbClient/prisma";
import { can } from "@/lib/auth/permissions";
import {
  delegationSchema,
  meetingAttendeeSchema,
  meetingBulkAttendanceSchema,
  meetingSchema,
  meetingUserSearchSchema,
  type delegationType,
  type meetingAttendeeType,
  type meetingBulkAttendanceType,
  type meetingType,
  type meetingUserSearchType,
} from "@/lib/zodSchema";
import { logAudit, toMinimalAuditChange } from "@/server/audit";
import { APPROVAL_MANAGE_PERMISSION } from "@/server/admin/roleActions";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireSession,
} from "@/server/guards";

const MEETING_MANAGERS = [
  "principal",
  "vice_principal",
  "administrator",
] as const;

type MeetingManager = (typeof MEETING_MANAGERS)[number];

const isMeetingManager = (active: string | null): active is MeetingManager =>
  (MEETING_MANAGERS as readonly string[]).includes(active ?? "");

const requireMeetingWrite = async () => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (!isMeetingManager(active ?? "")) {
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
        reason: "meeting-write-denied",
        required: "principal, vice_principal, administrator",
      },
      before: null,
      entity: "meeting",
      entityId: null,
    });
    throw new ForbiddenError("active:principal");
  }
  return {
    active: active as MeetingManager,
    actor: {
      email: session.user.email,
      id: session.user.id,
      role: session.user.role,
    },
    session,
  };
};

const toSafeMeeting = (row: unknown): Record<string, unknown> => {
  if (!row || typeof row !== "object") return {};
  const record = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of [
    "agenda",
    "location",
    "minutes",
    "scheduledAt",
    "title",
  ]) {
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

export type MeetingResult =
  | { ok: true; meeting: { id: string } }
  | {
      errors: Partial<
        Record<
          "agenda" | "location" | "minutes" | "root" | "scheduledAt" | "title",
          string
        >
      >;
      ok: false;
    };

export const createMeeting = async (
  input: meetingType,
): Promise<MeetingResult> => {
  const { actor, session } = await requireMeetingWrite();
  const parsed = meetingSchema.safeParse(input);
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
  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) {
    return {
      errors: { scheduledAt: "Pick a valid date and time." },
      ok: false,
    };
  }
  const rawIds = parsed.data.attendeeIds ?? [];
  const attendeeIds = [
    ...new Set(rawIds.map((id) => id.trim()).filter(Boolean)),
  ].slice(0, 200);
  let validIds: string[] = [];
  if (attendeeIds.length > 0) {
    const found = await prisma.user.findMany({
      select: { id: true },
      where: { id: { in: attendeeIds } },
    });
    validIds = found.map((row) => row.id);
  }
  const inviteNote = parsed.data.inviteNote?.trim() || null;
  const row = await prisma.meeting.create({
    data: {
      agenda: parsed.data.agenda?.trim() || null,
      createdBy: session.user.id,
      location: parsed.data.location?.trim() || null,
      minutes: null,
      scheduledAt,
      title: parsed.data.title.trim(),
    },
  });
  if (validIds.length > 0) {
    await prisma.meetingAttendee.createMany({
      data: validIds.map((userId) => ({
        meetingId: row.id,
        present: null,
        userId,
      })),
    });
    const bodyParts = [
      `Date: ${scheduledAt.toLocaleString()}`,
      parsed.data.location?.trim() ?
        `Location: ${parsed.data.location.trim()}`
      : null,
      parsed.data.agenda?.trim() ?
        `Agenda: ${parsed.data.agenda.trim()}`
      : null,
      inviteNote ? `Note: ${inviteNote}` : null,
      `${validIds.length} invited. Check Meetings for your invite.`,
    ].filter(Boolean);
    const notice = await prisma.notice.create({
      data: {
        body: bodyParts.join("\n"),
        createdBy: session.user.id,
        meetingId: row.id,
        title: `Meeting: ${parsed.data.title.trim()}`.slice(0, 120),
        type: "MEETING",
      },
    });
    await logAudit({
      action: "create",
      actor,
      after: { meetingId: row.id, noticeId: notice.id, userIds: validIds },
      before: null,
      entity: "notice",
      entityId: notice.id,
    });
  }
  await logAudit({
    action: "create",
    actor,
    after: { ...toSafeMeeting(row), attendeeCount: validIds.length },
    before: null,
    entity: "meeting",
    entityId: row.id,
  });
  return { meeting: { id: row.id }, ok: true };
};

export const updateMeeting = async (
  input: meetingType,
): Promise<MeetingResult> => {
  const { actor, session } = await requireMeetingWrite();
  const id = input.id?.trim() ?? "";
  if (!id) {
    return { errors: { root: "Missing meeting id." }, ok: false };
  }
  const parsed = meetingSchema.safeParse(input);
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
  const target = await prisma.meeting.findUnique({ where: { id } });
  if (!target) {
    return { errors: { root: "This meeting no longer exists." }, ok: false };
  }
  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) {
    return {
      errors: { scheduledAt: "Pick a valid date and time." },
      ok: false,
    };
  }
  const minutes = parsed.data.minutes?.trim() || null;
  if (minutes) {
    const attendeeCount = await prisma.meetingAttendee.count({
      where: { meetingId: id },
    });
    if (attendeeCount === 0) {
      return {
        errors: {
          minutes:
            "Add at least one attendee and mark present or absent before closing minutes.",
        },
        ok: false,
      };
    }
    const pendingCount = await prisma.meetingAttendee.count({
      where: { meetingId: id, present: null },
    });
    if (pendingCount > 0) {
      return {
        errors: {
          minutes: `Mark every invitee Present or Absent before closing minutes. ${pendingCount} pending.`,
        },
        ok: false,
      };
    }
  }
  const before = toSafeMeeting(target);
  const row = await prisma.meeting.update({
    data: {
      agenda: parsed.data.agenda?.trim() || null,
      location: parsed.data.location?.trim() || null,
      minutes,
      scheduledAt,
      title: parsed.data.title.trim(),
    },
    where: { id },
  });
  const minimal = toMinimalAuditChange(before, toSafeMeeting(row));
  await logAudit({
    action: "update",
    actor,
    after: minimal.after,
    before: minimal.before,
    entity: "meeting",
    entityId: row.id,
  });
  const detailsChanged =
    (parsed.data.title.trim() !== target.title ||
      scheduledAt.getTime() !== target.scheduledAt.getTime() ||
      (parsed.data.location?.trim() || null) !== target.location ||
      (parsed.data.agenda?.trim() || null) !== target.agenda) &&
    !minutes;
  if (detailsChanged) {
    const attendeeCount = await prisma.meetingAttendee.count({
      where: { meetingId: id },
    });
    if (attendeeCount > 0) {
      const bodyParts = [
        `Updated meeting: ${parsed.data.title.trim()}`,
        `Date: ${scheduledAt.toLocaleString()}`,
        parsed.data.location?.trim() ?
          `Location: ${parsed.data.location.trim()}`
        : null,
        parsed.data.agenda?.trim() ?
          `Agenda: ${parsed.data.agenda.trim()}`
        : null,
        `Check Meetings for the latest details.`,
      ].filter(Boolean);
      const notice = await prisma.notice.create({
        data: {
          body: bodyParts.join("\n"),
          createdBy: session.user.id,
          meetingId: id,
          title: `Update: ${parsed.data.title.trim()}`.slice(0, 120),
          type: "MEETING",
        },
      });
      await logAudit({
        action: "create",
        actor,
        after: { correctionFor: id, noticeId: notice.id },
        before: null,
        entity: "notice",
        entityId: notice.id,
      });
    }
  }
  return { meeting: { id: row.id }, ok: true };
};

export type AttendeeResult =
  | { ok: true }
  | {
      errors: Partial<
        Record<"meetingId" | "present" | "root" | "userId", string>
      >;
      ok: false;
    };

export const upsertAttendee = async (
  input: meetingAttendeeType,
): Promise<AttendeeResult> => {
  const { actor } = await requireMeetingWrite();
  const parsed = meetingAttendeeSchema.safeParse(input);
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
  const meeting = await prisma.meeting.findUnique({
    where: { id: parsed.data.meetingId },
  });
  if (!meeting) {
    return { errors: { root: "This meeting no longer exists." }, ok: false };
  }
  const user = await prisma.user.findUnique({
    where: { id: parsed.data.userId },
  });
  if (!user) {
    return { errors: { userId: "Pick a valid user." }, ok: false };
  }
  const existing = await prisma.meetingAttendee.findUnique({
    where: {
      meetingId_userId: {
        meetingId: parsed.data.meetingId,
        userId: parsed.data.userId,
      },
    },
  });
  if (existing) {
    await prisma.meetingAttendee.update({
      data: { present: parsed.data.present },
      where: { id: existing.id },
    });
  } else {
    await prisma.meetingAttendee.create({
      data: {
        meetingId: parsed.data.meetingId,
        present: parsed.data.present,
        userId: parsed.data.userId,
      },
    });
  }
  await logAudit({
    action: "attendee-upsert",
    actor,
    after: {
      meetingId: parsed.data.meetingId,
      present: parsed.data.present,
      userId: parsed.data.userId,
    },
    before: null,
    entity: "meeting",
    entityId: parsed.data.meetingId,
  });
  return { ok: true };
};

export type BulkAttendeeResult =
  | { ok: true }
  | {
      errors: Partial<Record<"marks" | "meetingId" | "root", string>>;
      ok: false;
    };

export const syncMeetingAttendance = async (
  input: meetingBulkAttendanceType,
): Promise<BulkAttendeeResult> => {
  const { actor, session } = await requireMeetingWrite();
  const parsed = meetingBulkAttendanceSchema.safeParse(input);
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
  const meetingId = parsed.data.meetingId.trim();
  const meeting = await prisma.meeting.findUnique({
    include: { attendees: { select: { userId: true } } },
    where: { id: meetingId },
  });
  if (!meeting) {
    return { errors: { root: "This meeting no longer exists." }, ok: false };
  }
  const deduped = new Map<string, boolean | null>();
  for (const mark of parsed.data.marks) {
    const userId = mark.userId.trim();
    if (!userId || deduped.has(userId)) continue;
    deduped.set(userId, mark.present);
    if (deduped.size >= 500) break;
  }
  const desiredIds = [...deduped.keys()];
  if (desiredIds.length > 0) {
    const found = await prisma.user.findMany({
      select: { id: true },
      where: { id: { in: desiredIds } },
    });
    const valid = new Set(found.map((row) => row.id));
    for (const id of desiredIds) {
      if (!valid.has(id)) {
        return {
          errors: { marks: "One selected user no longer exists." },
          ok: false,
        };
      }
    }
  }
  const existingIds = new Set(meeting.attendees.map((row) => row.userId));
  const toRemove = [...existingIds].filter((id) => !deduped.has(id));
  const addedIds = desiredIds.filter((id) => !existingIds.has(id));
  await prisma.$transaction(async (tx) => {
    if (toRemove.length > 0) {
      await tx.meetingAttendee.deleteMany({
        where: { meetingId, userId: { in: toRemove } },
      });
    }
    for (const [userId, present] of deduped) {
      await tx.meetingAttendee.upsert({
        create: { meetingId, present, userId },
        update: { present },
        where: { meetingId_userId: { meetingId, userId } },
      });
    }
  });
  if (addedIds.length > 0) {
    const noticeCount = await prisma.notice.count({ where: { meetingId } });
    if (noticeCount === 0) {
      const full = await prisma.meeting.findUnique({
        where: { id: meetingId },
      });
      if (full) {
        await prisma.notice.create({
          data: {
            body: [
              `Date: ${full.scheduledAt.toLocaleString()}`,
              full.location ? `Location: ${full.location}` : null,
              full.agenda ? `Agenda: ${full.agenda}` : null,
              `${desiredIds.length} invited. Check Meetings for your invite.`,
            ]
              .filter(Boolean)
              .join("\n"),
            createdBy: session.user.id,
            meetingId,
            title: `Meeting: ${full.title}`.slice(0, 120),
            type: "MEETING",
          },
        });
      }
    }
  }
  await logAudit({
    action: "attendee-bulk-sync",
    actor,
    after: {
      added: addedIds.length,
      meetingId,
      removed: toRemove.length,
      total: desiredIds.length,
    },
    before: null,
    entity: "meeting",
    entityId: meetingId,
  });
  return { ok: true };
};

export type MeetingUserSearchResult =
  | {
      ok: true;
      users: { email: string; id: string; name: string; role: string }[];
    }
  | {
      errors: Partial<Record<"root", string>>;
      ok: false;
    };

export const searchMeetingUsers = async (
  input: meetingUserSearchType,
): Promise<MeetingUserSearchResult> => {
  await requireMeetingWrite();
  const parsed = meetingUserSearchSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return { errors: { root: "Invalid search." }, ok: false };
  }
  const query = parsed.data.query?.trim() ?? "";
  const role = parsed.data.role?.trim() ?? "";
  const where: { OR?: object[]; role?: string } = {};
  if (query) {
    where.OR = [{ name: { contains: query } }, { email: { contains: query } }];
  }
  if (role && role !== "all") {
    where.role = role;
  }
  const users = await prisma.user.findMany({
    orderBy: [{ name: "asc" }],
    select: { email: true, id: true, name: true, role: true },
    take: 30,
    where,
  });
  return { ok: true, users };
};

export type DelegationResult =
  | { ok: true; delegation: { id: string } }
  | {
      errors: Partial<
        Record<
          "endAt" | "reason" | "root" | "scope" | "startAt" | "toId",
          string
        >
      >;
      ok: false;
    };

export const createDelegation = async (
  input: delegationType,
): Promise<DelegationResult> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const actor = {
    email: session.user.email,
    id: session.user.id,
    role: session.user.role,
  };
  const parsed = delegationSchema.safeParse(input);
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
  const scope = parsed.data.scope;
  if (scope === "*") {
    if (active !== "principal" && active !== "administrator") {
      await logAudit({
        action: "permission-deny",
        actor,
        after: {
          blocked: true,
          reason: "delegation-wildcard-denied",
          scope,
        },
        before: null,
        entity: "delegation",
        entityId: null,
      });
      return {
        errors: {
          root: "Only principal or administrator can grant full access.",
        },
        ok: false,
      };
    }
  } else {
    const permission =
      (APPROVAL_MANAGE_PERMISSION as Record<string, string>)[scope] ??
      "academic:manage-curriculum";
    if (!active || !can(active, permission as never)) {
      await logAudit({
        action: "permission-deny",
        actor,
        after: {
          active: active ?? null,
          blocked: true,
          permission,
          reason: "delegation-scope-denied",
          scope,
        },
        before: null,
        entity: "delegation",
        entityId: null,
      });
      return {
        errors: { root: "You cannot delegate an action you cannot approve." },
        ok: false,
      };
    }
  }
  if (parsed.data.toId === session.user.id) {
    return {
      errors: { toId: "Pick someone else. Self delegation is not needed." },
      ok: false,
    };
  }
  const delegate = await prisma.user.findUnique({
    where: { id: parsed.data.toId },
  });
  if (!delegate) {
    return { errors: { toId: "Pick a valid user." }, ok: false };
  }
  const startAt = new Date(`${parsed.data.startAt}T00:00:00`);
  const endAt = new Date(`${parsed.data.endAt}T00:00:00`);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    return { errors: { root: "Pick valid start and end dates." }, ok: false };
  }
  const row = await prisma.delegation.create({
    data: {
      endAt,
      fromId: session.user.id,
      reason: parsed.data.reason?.trim() || null,
      scope,
      startAt,
      toId: parsed.data.toId,
    },
  });
  await logAudit({
    action: "create",
    actor,
    after: {
      endAt: row.endAt.toISOString(),
      scope: row.scope,
      startAt: row.startAt.toISOString(),
      toId: row.toId,
    },
    before: null,
    entity: "delegation",
    entityId: row.id,
  });
  return { delegation: { id: row.id }, ok: true };
};

export const revokeDelegation = async (input: {
  id: string;
}): Promise<
  { ok: true } | { errors: Partial<Record<"root", string>>; ok: false }
> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const actor = {
    email: session.user.email,
    id: session.user.id,
    role: session.user.role,
  };
  const id = input.id?.trim() ?? "";
  if (!id) {
    return { errors: { root: "Missing delegation id." }, ok: false };
  }
  const target = await prisma.delegation.findUnique({ where: { id } });
  if (!target) {
    return { errors: { root: "This delegation no longer exists." }, ok: false };
  }
  const canRevoke =
    target.fromId === session.user.id ||
    active === "principal" ||
    active === "administrator";
  if (!canRevoke) {
    await logAudit({
      action: "permission-deny",
      actor,
      after: { blocked: true, reason: "delegation-revoke-denied" },
      before: null,
      entity: "delegation",
      entityId: id,
    });
    throw new ForbiddenError("active:principal");
  }
  await prisma.delegation.delete({ where: { id } });
  await logAudit({
    action: "revoke",
    actor,
    after: null,
    before: {
      scope: target.scope,
      toId: target.toId,
    },
    entity: "delegation",
    entityId: id,
  });
  return { ok: true };
};
