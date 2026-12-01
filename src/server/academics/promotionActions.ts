"use server";

import prisma from "@/lib/dbClient/prisma";
import { can } from "@/lib/auth/permissions";
import {
  approvalDecisionSchema,
  isEligibleForStudentLogin,
  isSeniorSecondaryOrder,
  promotionDecisionUpdateSchema,
  promotionRunRequestSchema,
  promotionRunSchema,
  type approvalDecisionType,
  type promotionDecisionUpdateType,
  type promotionRunRequestType,
  type promotionRunType,
} from "@/lib/zodSchema";
import { logAudit, toMinimalAuditChange } from "@/server/audit";
import {
  createApprovalRequest,
  decideApproval,
} from "@/server/admin/roleActions";
import {
  provisionParentInvite,
  provisionStudentLogin,
} from "@/server/academics/admissionActions";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireSession,
} from "@/server/guards";

const ACTIVE_ENROLLMENT = ["ENROLLED", "PROMOTED", "REPEATED"] as const;
const ACTIVE_SET: readonly string[] = ACTIVE_ENROLLMENT;
const PASS_RATE_HUNDREDTHS = 7500;

export type PromotionRunResult =
  | { ok: true; run: { id: string; status: string } }
  | {
      errors: Partial<
        Record<"classId" | "fromYearId" | "root" | "toYearId", string>
      >;
      ok: false;
    };

export type PromotionDecisionResult =
  | { ok: true; decision: { decision: string; id: string } }
  | {
      errors: Partial<
        Record<
          | "decision"
          | "id"
          | "reason"
          | "root"
          | "streamId"
          | "toClassId"
          | "toRoll"
          | "toSectionId",
          string
        >
      >;
      ok: false;
    };

export type PromotionRequestResult =
  | { approvalId: string; ok: true }
  | { errors: Partial<Record<"root" | "runId", string>>; ok: false };

export type PromotionDecideResult =
  | { approvalId: string; ok: true; status: "APPROVED" | "REJECTED" }
  | {
      errors: Partial<Record<"decision" | "id" | "reason" | "root", string>>;
      ok: false;
    };

export type PromotionApplyResult =
  | {
      invites: {
        parentEmail: string | null;
        studentEmail: string | null;
        studentId: string;
        studentUsername: string | null;
      }[];
      ok: true;
    }
  | { errors: Partial<Record<"root" | "runId", string>>; ok: false };

type RunErrorMap = Extract<PromotionRunResult, { ok: false }>["errors"];

type DecisionErrorMap = Extract<
  PromotionDecisionResult,
  { ok: false }
>["errors"];

const toFieldErrors = (
  issues: { message: string; path: (string | number)[] }[],
): Record<string, string> => {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "root");
    if (!errors[field]) errors[field] = issue.message;
  }
  return errors;
};

const requirePromoter = async () => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const actor = {
    email: session.user.email,
    id: session.user.id,
    role: session.user.role,
  };
  if (!active || !can(active, "academic:manage-promotions")) {
    await logAudit({
      action: "permission-deny",
      actor,
      after: {
        active: active ?? null,
        blocked: true,
        permission: "academic:manage-promotions",
        reason: "promotion-write-denied",
      },
      before: null,
      entity: "promotion-run",
      entityId: null,
    });
    throw new ForbiddenError("academic:manage-promotions");
  }
  return { active, actor, session };
};

const requirePrincipal = async (reason: string) => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const actor = {
    email: session.user.email,
    id: session.user.id,
    role: session.user.role,
  };
  if (active !== "principal") {
    await logAudit({
      action: "permission-deny",
      actor,
      after: {
        active: active ?? null,
        blocked: true,
        permission: "academic:manage-promotions",
        reason,
      },
      before: null,
      entity: "promotion-run",
      entityId: null,
    });
    throw new ForbiddenError("academic:manage-promotions");
  }
  return { actor, session };
};

const countActiveInSection = (sectionId: string): Promise<number> =>
  prisma.enrollment.count({
    where: { sectionId, status: { in: [...ACTIVE_ENROLLMENT] } },
  });

const firstFreeRoll = (taken: Set<string>): string => {
  let candidate = taken.size + 1;
  while (taken.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
};

type Evaluation = {
  absent: number;
  denominator: number;
  passKnown: boolean;
  passed: boolean;
  present: number;
  rateHundredths: number;
};

const evaluateStudents = async (input: {
  classId: string;
  fromYearId: string;
  studentIds: string[];
}): Promise<Map<string, Evaluation>> => {
  const year = await prisma.academicYear.findUnique({
    where: { id: input.fromYearId },
  });
  const asOf = year ? year.endDate.toISOString().slice(0, 10) : undefined;
  const { getWorkingDayDenominator } =
    await import("@/server/academics/attendanceActions");
  const denominatorResult = await getWorkingDayDenominator({
    asOf,
    yearId: input.fromYearId,
  });
  const denominator = denominatorResult.ok ? denominatorResult.denominator : 0;
  const records = await prisma.attendanceRecord.findMany({
    select: { status: true, studentId: true },
    where: { studentId: { in: input.studentIds }, yearId: input.fromYearId },
  });
  const byStudent = new Map<string, { absent: number; present: number }>();
  for (const id of input.studentIds) {
    byStudent.set(id, { absent: 0, present: 0 });
  }
  for (const row of records) {
    const entry = byStudent.get(row.studentId);
    if (!entry) continue;
    if (
      row.status === "PRESENT" ||
      row.status === "LATE" ||
      row.status === "EXCUSED"
    ) {
      entry.present += 1;
    } else if (row.status === "ABSENT") {
      entry.absent += 1;
    }
  }
  const exams = await prisma.exam.findMany({
    where: {
      name: "ANNUAL",
      status: "FINALIZED",
      yearId: input.fromYearId,
    },
  });
  const applicable = exams.filter(
    (exam) => !exam.classId || exam.classId === input.classId,
  );
  const specific = applicable.filter((exam) => exam.classId === input.classId);
  const chosen =
    specific.length > 0 ? specific : applicable.filter((exam) => !exam.classId);
  const papers =
    chosen.length > 0 ?
      await prisma.examPaper.findMany({
        where: {
          classId: input.classId,
          examId: { in: chosen.map((exam) => exam.id) },
        },
      })
    : [];
  const marks =
    papers.length > 0 ?
      await prisma.mark.findMany({
        where: {
          paperId: { in: papers.map((paper) => paper.id) },
          studentId: { in: input.studentIds },
        },
      })
    : [];
  const markByKey = new Map(
    marks.map((mark) => [`${mark.paperId}:${mark.studentId}`, mark]),
  );
  const out = new Map<string, Evaluation>();
  for (const id of input.studentIds) {
    const counts = byStudent.get(id) ?? { absent: 0, present: 0 };
    const rateHundredths =
      denominator > 0 ? Math.round((counts.present * 10000) / denominator) : 0;
    const passKnown = papers.length > 0;
    let passed = passKnown;
    for (const paper of papers) {
      const mark = markByKey.get(`${paper.id}:${id}`);
      if (!mark || mark.status !== "APPROVED") {
        passed = false;
        continue;
      }
      if (mark.state === "EXEMPT") continue;
      if (
        mark.state !== "SCORED" ||
        mark.totalHundredths == null ||
        mark.totalHundredths < paper.passHundredths
      ) {
        passed = false;
      }
    }
    if (!passKnown) passed = false;
    out.set(id, {
      absent: counts.absent,
      denominator,
      passKnown,
      passed,
      present: counts.present,
      rateHundredths,
    });
  }
  return out;
};

export const createPromotionRun = async (
  input: promotionRunType,
): Promise<PromotionRunResult> => {
  const { actor, session } = await requirePromoter();
  const parsed = promotionRunSchema.safeParse(input);
  if (!parsed.success) {
    return {
      errors: toFieldErrors(
        parsed.error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        })),
      ) as RunErrorMap,
      ok: false,
    };
  }
  const fromYear = await prisma.academicYear.findUnique({
    where: { id: parsed.data.fromYearId },
  });
  const toYear = await prisma.academicYear.findUnique({
    where: { id: parsed.data.toYearId },
  });
  if (!fromYear || !toYear) {
    return {
      errors: { root: "One of these years no longer exists." },
      ok: false,
    };
  }
  if (fromYear.status !== "CURRENT") {
    return {
      errors: { fromYearId: "Promotion runs start from the CURRENT year." },
      ok: false,
    };
  }
  if (toYear.status !== "UPCOMING") {
    return {
      errors: { toYearId: "Promotion target must be an UPCOMING year." },
      ok: false,
    };
  }
  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: parsed.data.classId },
  });
  if (!schoolClass || !schoolClass.isActive) {
    return { errors: { classId: "Pick a valid active class." }, ok: false };
  }
  const targetSections = await prisma.section.findMany({
    where: { classId: schoolClass.id, yearId: toYear.id },
  });
  if (targetSections.length === 0 && schoolClass.order < 15) {
    return {
      errors: {
        root: "Target year has no sections for this class. Clone the year structure first.",
      },
      ok: false,
    };
  }
  const nextClass =
    schoolClass.order >= 15 ?
      null
    : await prisma.schoolClass.findFirst({
        where: { isActive: true, order: schoolClass.order + 1 },
      });
  if (schoolClass.order < 15 && !nextClass) {
    return {
      errors: { root: "Next class is missing. Ask an administrator." },
      ok: false,
    };
  }
  const enrollments = await prisma.enrollment.findMany({
    include: {
      student: {
        select: {
          admissionNo: true,
          firstName: true,
          id: true,
          lastName: true,
        },
      },
    },
    orderBy: [{ id: "asc" }],
    where: {
      classId: schoolClass.id,
      status: { in: [...ACTIVE_ENROLLMENT] },
      yearId: fromYear.id,
    },
  });
  if (enrollments.length === 0) {
    return {
      errors: { root: "No active enrollments in this class to promote." },
      ok: false,
    };
  }
  const evaluations = await evaluateStudents({
    classId: schoolClass.id,
    fromYearId: fromYear.id,
    studentIds: enrollments.map((row) => row.studentId),
  });
  const isGraduating = schoolClass.order >= 15;
  const orderedSections = [...targetSections].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const activeCounts = new Map<string, number>();
  for (const section of orderedSections) {
    activeCounts.set(section.id, await countActiveInSection(section.id));
  }
  const assignedCounts = new Map<string, number>();
  const assignedRolls = new Map<string, Set<string>>();
  const existingRollRows =
    orderedSections.length > 0 ?
      await prisma.enrollment.findMany({
        select: { rollNo: true, sectionId: true },
        where: { sectionId: { in: orderedSections.map((row) => row.id) } },
      })
    : [];
  const takenRolls = new Map<string, Set<string>>();
  for (const row of existingRollRows) {
    const set = takenRolls.get(row.sectionId) ?? new Set<string>();
    set.add(row.rollNo);
    takenRolls.set(row.sectionId, set);
  }
  const pickSection = (): string | null => {
    for (const section of orderedSections) {
      const live = activeCounts.get(section.id) ?? 0;
      const planned = assignedCounts.get(section.id) ?? 0;
      if (live + planned < section.capacity) return section.id;
    }
    return null;
  };
  const pickRoll = (sectionId: string): string => {
    const taken = takenRolls.get(sectionId) ?? new Set<string>();
    const planned = assignedRolls.get(sectionId);
    const combined = new Set([...taken, ...(planned ?? [])]);
    return firstFreeRoll(combined);
  };
  const toCreate: {
    decision: "PROMOTE" | "REPEAT" | "DETAIN" | "GRADUATED";
    fromClassId: string;
    fromSectionId: string;
    reason: string | null;
    studentId: string;
    toClassId: string | null;
    toRoll: string | null;
    toSectionId: string | null;
  }[] = [];
  for (const enrollment of enrollments) {
    const score = evaluations.get(enrollment.studentId);
    const rate = score?.rateHundredths ?? 0;
    const attendanceOk = rate >= PASS_RATE_HUNDREDTHS;
    if (isGraduating) {
      if (score?.passKnown && score.passed && attendanceOk) {
        toCreate.push({
          decision: "GRADUATED",
          fromClassId: enrollment.classId,
          fromSectionId: enrollment.sectionId,
          reason: null,
          studentId: enrollment.studentId,
          toClassId: null,
          toRoll: null,
          toSectionId: null,
        });
      } else {
        const sectionId = pickSection();
        const reasons: string[] = [];
        if (!score?.passKnown || !score.passed) {
          reasons.push("Annual result below pass.");
        }
        if (!attendanceOk) reasons.push("Attendance below 75 percent.");
        toCreate.push({
          decision: "DETAIN",
          fromClassId: enrollment.classId,
          fromSectionId: enrollment.sectionId,
          reason: reasons.join(" ").slice(0, 500),
          studentId: enrollment.studentId,
          toClassId: schoolClass.id,
          toRoll: sectionId ? pickRoll(sectionId) : null,
          toSectionId: sectionId,
        });
        if (sectionId) {
          assignedCounts.set(
            sectionId,
            (assignedCounts.get(sectionId) ?? 0) + 1,
          );
          const set = assignedRolls.get(sectionId) ?? new Set<string>();
          const roll = toCreate[toCreate.length - 1]?.toRoll;
          if (roll) set.add(roll);
          assignedRolls.set(sectionId, set);
        }
      }
      continue;
    }
    if (score?.passKnown && score.passed && attendanceOk && nextClass) {
      const sectionId = pickSection();
      toCreate.push({
        decision: "PROMOTE",
        fromClassId: enrollment.classId,
        fromSectionId: enrollment.sectionId,
        reason: null,
        studentId: enrollment.studentId,
        toClassId: nextClass.id,
        toRoll: sectionId ? pickRoll(sectionId) : null,
        toSectionId: sectionId,
      });
      if (sectionId) {
        assignedCounts.set(sectionId, (assignedCounts.get(sectionId) ?? 0) + 1);
        const set = assignedRolls.get(sectionId) ?? new Set<string>();
        const roll = toCreate[toCreate.length - 1]?.toRoll;
        if (roll) set.add(roll);
        assignedRolls.set(sectionId, set);
      }
    } else {
      const sectionId = pickSection();
      const reasons: string[] = [];
      if (!score?.passKnown || !score.passed) {
        reasons.push(
          score?.passKnown ?
            "Annual result below pass."
          : "Annual exam not finalized.",
        );
      }
      if (!attendanceOk) reasons.push("Attendance below 75 percent.");
      toCreate.push({
        decision: "DETAIN",
        fromClassId: enrollment.classId,
        fromSectionId: enrollment.sectionId,
        reason: reasons.join(" ").slice(0, 500),
        studentId: enrollment.studentId,
        toClassId: schoolClass.id,
        toRoll: sectionId ? pickRoll(sectionId) : null,
        toSectionId: sectionId,
      });
      if (sectionId) {
        assignedCounts.set(sectionId, (assignedCounts.get(sectionId) ?? 0) + 1);
        const set = assignedRolls.get(sectionId) ?? new Set<string>();
        const roll = toCreate[toCreate.length - 1]?.toRoll;
        if (roll) set.add(roll);
        assignedRolls.set(sectionId, set);
      }
    }
  }
  const overflow = toCreate.some(
    (row) => row.decision !== "GRADUATED" && !row.toSectionId,
  );
  if (overflow) {
    return {
      errors: {
        root: "Target sections are full. Add capacity or sections before staging this run.",
      },
      ok: false,
    };
  }
  try {
    const run = await prisma.$transaction(async (tx) => {
      const created = await tx.promotionRun.create({
        data: {
          classId: schoolClass.id,
          createdBy: session.user.id,
          fromYearId: fromYear.id,
          status: "STAGED",
          toYearId: toYear.id,
        },
      });
      await tx.promotionDecision.createMany({
        data: toCreate.map((row) => ({ ...row, runId: created.id })),
      });
      return created;
    });
    await logAudit({
      action: "promotion-run-create",
      actor,
      after: {
        classId: schoolClass.id,
        decisions: toCreate.length,
        fromYearId: fromYear.id,
        status: run.status,
        toYearId: toYear.id,
      },
      before: null,
      entity: "promotion-run",
      entityId: run.id,
    });
    return { ok: true, run: { id: run.id, status: run.status } };
  } catch {
    return {
      errors: { root: "Could not create this promotion run. Try again." },
      ok: false,
    };
  }
};

export const updatePromotionDecision = async (
  input: promotionDecisionUpdateType,
): Promise<PromotionDecisionResult> => {
  const { actor } = await requirePromoter();
  const parsed = promotionDecisionUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      errors: toFieldErrors(
        parsed.error.issues.map((issue) => ({
          message: issue.message,
          path: issue.path.map(String),
        })),
      ) as DecisionErrorMap,
      ok: false,
    };
  }
  const target = await prisma.promotionDecision.findUnique({
    include: { run: true },
    where: { id: parsed.data.id },
  });
  if (!target) {
    return { errors: { root: "This decision no longer exists." }, ok: false };
  }
  if (
    target.run.status !== "STAGED" &&
    target.run.status !== "FAILED" &&
    target.run.status !== "REJECTED"
  ) {
    return {
      errors: { root: "Decisions change only before approval is requested." },
      ok: false,
    };
  }
  const toClassId = (parsed.data.toClassId ?? "").trim() || null;
  const toSectionId = (parsed.data.toSectionId ?? "").trim() || null;
  const toRoll = (parsed.data.toRoll ?? "").trim() || null;
  const reason = (parsed.data.reason ?? "").trim() || null;
  const streamId = (parsed.data.streamId ?? "").trim() || null;
  if (parsed.data.decision !== "GRADUATED") {
    if (!toClassId || !toSectionId || !toRoll) {
      return {
        errors: { root: "Target class, section, and roll are required." },
        ok: false,
      };
    }
    const toClass = await prisma.schoolClass.findUnique({
      where: { id: toClassId },
    });
    if (!toClass || !toClass.isActive) {
      return { errors: { toClassId: "Pick a valid active class." }, ok: false };
    }
    const section = await prisma.section.findUnique({
      where: { id: toSectionId },
    });
    if (
      !section ||
      section.yearId !== target.run.toYearId ||
      section.classId !== toClassId
    ) {
      return {
        errors: {
          toSectionId: "This section does not belong to the target class year.",
        },
        ok: false,
      };
    }
    if (
      parsed.data.decision === "PROMOTE" &&
      toClassId === target.fromClassId
    ) {
      return {
        errors: {
          toClassId: "Promotion needs the next class. Use repeat to hold back.",
        },
        ok: false,
      };
    }
    if (
      (parsed.data.decision === "REPEAT" ||
        parsed.data.decision === "DETAIN") &&
      toClassId !== target.fromClassId
    ) {
      return {
        errors: { toClassId: "Holdback stays in the same class next year." },
        ok: false,
      };
    }
    const senior = isSeniorSecondaryOrder(toClass.order);
    if (senior) {
      if (!streamId) {
        return {
          errors: { streamId: "Pick a stream for Class 11 and 12." },
          ok: false,
        };
      }
      const stream = await prisma.stream.findUnique({
        where: { id: streamId },
      });
      if (!stream || stream.classId !== toClassId) {
        return {
          errors: { streamId: "This stream does not belong to the class." },
          ok: false,
        };
      }
    } else if (streamId) {
      return {
        errors: { streamId: "Streams apply to Class 11 and 12 only." },
        ok: false,
      };
    }
    const activeCount = await prisma.enrollment.count({
      where: {
        sectionId: toSectionId,
        status: { in: [...ACTIVE_ENROLLMENT] },
      },
    });
    const plannedInRun = await prisma.promotionDecision.count({
      where: {
        id: { not: target.id },
        runId: target.runId,
        toSectionId,
      },
    });
    if (activeCount + plannedInRun >= section.capacity) {
      return { errors: { toSectionId: "This section is full." }, ok: false };
    }
    const duplicateRoll = await prisma.enrollment.findFirst({
      select: { id: true },
      where: { rollNo: toRoll, sectionId: toSectionId },
    });
    if (duplicateRoll) {
      return {
        errors: { toRoll: "This roll number is already used in the section." },
        ok: false,
      };
    }
    const clash = await prisma.promotionDecision.findFirst({
      select: { id: true },
      where: {
        id: { not: target.id },
        runId: target.runId,
        toRoll,
        toSectionId,
      },
    });
    if (clash) {
      return {
        errors: { toRoll: "Another decision in this run uses this roll." },
        ok: false,
      };
    }
  }
  try {
    const before = {
      decision: target.decision,
      reason: target.reason,
      toClassId: target.toClassId,
      toRoll: target.toRoll,
      toSectionId: target.toSectionId,
    };
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.promotionDecision.update({
        data: {
          decision: parsed.data.decision,
          reason,
          streamId,
          toClassId,
          toRoll,
          toSectionId,
        },
        where: { id: target.id },
      });
      if (target.run.status === "FAILED" || target.run.status === "REJECTED") {
        await tx.promotionRun.update({
          data: {
            approvalId: null,
            decidedAt: null,
            decidedBy: null,
            status: "STAGED",
          },
          where: { id: target.runId },
        });
      }
      return updated;
    });
    const minimal = toMinimalAuditChange(before, {
      decision: row.decision,
      reason: row.reason,
      toClassId: row.toClassId,
      toRoll: row.toRoll,
      toSectionId: row.toSectionId,
    });
    await logAudit({
      action: "promotion-decision-update",
      actor,
      after: minimal.after,
      before: minimal.before,
      entity: "promotion-decision",
      entityId: row.id,
    });
    return { decision: { decision: row.decision, id: row.id }, ok: true };
  } catch {
    return {
      errors: { root: "Could not update this decision. Try again." },
      ok: false,
    };
  }
};

export const requestPromotionApply = async (
  input: promotionRunRequestType,
): Promise<PromotionRequestResult> => {
  const { session } = await requirePromoter();
  const parsed = promotionRunRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: { root: "Missing promotion run." }, ok: false };
  }
  const run = await prisma.promotionRun.findUnique({
    include: { _count: { select: { decisions: true } } },
    where: { id: parsed.data.runId },
  });
  if (!run) {
    return { errors: { root: "This run no longer exists." }, ok: false };
  }
  if (
    run.status !== "STAGED" &&
    run.status !== "FAILED" &&
    run.status !== "REJECTED"
  ) {
    return { errors: { root: "This run is no longer editable." }, ok: false };
  }
  if (run._count.decisions === 0) {
    return {
      errors: { root: "This run has no decisions to apply." },
      ok: false,
    };
  }
  const approvalId = await createApprovalRequest({
    action: "promotion_apply",
    payload: {
      classId: run.classId,
      decisionCount: run._count.decisions,
      fromYearId: run.fromYearId,
      runId: run.id,
      toYearId: run.toYearId,
    },
    requestedBy: session.user.id,
  });
  try {
    const updated = await prisma.promotionRun.updateMany({
      data: { approvalId, status: "SUBMITTED" },
      where: { id: run.id, status: { in: ["STAGED", "FAILED", "REJECTED"] } },
    });
    if (updated.count === 0) {
      await prisma.approvalRequest.deleteMany({ where: { id: approvalId } });
      return { errors: { root: "This run is no longer editable." }, ok: false };
    }
  } catch {
    await prisma.approvalRequest.deleteMany({ where: { id: approvalId } });
    return {
      errors: { root: "Could not request approval. Try again." },
      ok: false,
    };
  }
  await logAudit({
    action: "promotion-apply-request",
    actor: { id: session.user.id },
    after: {
      approvalId,
      decisions: run._count.decisions,
      runId: run.id,
      status: "SUBMITTED",
    },
    before: { runId: run.id, status: run.status },
    entity: "promotion-run",
    entityId: run.id,
  });
  return { approvalId, ok: true };
};

const parsePromotionPayload = (payload: unknown) => {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const runId = typeof record.runId === "string" ? record.runId : null;
  if (!runId) return null;
  return { runId };
};

export const decidePromotionApply = async (
  input: approvalDecisionType,
): Promise<PromotionDecideResult> => {
  const { session } = await requirePrincipal("promotion-approve-denied");
  const parsed = approvalDecisionSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: { root: "Pick a valid decision." }, ok: false };
  }
  const approval = await prisma.approvalRequest.findUnique({
    where: { id: parsed.data.id },
  });
  if (!approval || approval.action !== "promotion_apply") {
    return { errors: { root: "This request no longer exists." }, ok: false };
  }
  if (approval.status !== "PENDING") {
    return {
      errors: { root: "This request is no longer pending." },
      ok: false,
    };
  }
  const payload = parsePromotionPayload(approval.payload);
  if (!payload) {
    return {
      errors: { root: "This approval payload is incomplete." },
      ok: false,
    };
  }
  const run = await prisma.promotionRun.findUnique({
    where: { id: payload.runId },
  });
  if (!run || run.approvalId !== approval.id) {
    return {
      errors: { root: "This approval does not match the promotion run." },
      ok: false,
    };
  }
  const outcome = await decideApproval({
    approvalId: approval.id,
    deciderId: session.user.id,
    decision: parsed.data.decision,
    reason: parsed.data.reason,
  });
  const fresh = await prisma.approvalRequest.findUnique({
    where: { id: approval.id },
  });
  if (fresh?.status === "REJECTED") {
    await prisma.promotionRun.update({
      data: {
        decidedAt: new Date(),
        decidedBy: session.user.id,
        status: "REJECTED",
      },
      where: { id: run.id },
    });
    await logAudit({
      action: "promotion-apply-reject",
      actor: { id: session.user.id },
      after: { runId: run.id, status: "REJECTED" },
      before: { runId: run.id, status: "SUBMITTED" },
      entity: "promotion-run",
      entityId: run.id,
    });
    return { approvalId: fresh.id, ok: true, status: "REJECTED" };
  }
  if (fresh?.status === "APPROVED") {
    await prisma.promotionRun.update({
      data: {
        decidedAt: new Date(),
        decidedBy: session.user.id,
        status: "APPROVED",
      },
      where: { id: run.id },
    });
    await logAudit({
      action: "promotion-apply-approve",
      actor: { id: session.user.id },
      after: { runId: run.id, status: "APPROVED" },
      before: { runId: run.id, status: "SUBMITTED" },
      entity: "promotion-run",
      entityId: run.id,
    });
    return { approvalId: fresh.id, ok: true, status: "APPROVED" };
  }
  if (outcome.kind === "DENY") {
    return { errors: { root: outcome.reason }, ok: false };
  }
  return { errors: { root: "Could not decide this request." }, ok: false };
};

type PromotionDb = Omit<
  typeof prisma,
  "$connect" | "$disconnect" | "$on" | "$use" | "$extends"
>;

const executePromotionCore = async (
  approvalId: string,
  actorId: string,
  db: PromotionDb = prisma,
) => {
  const approval = await db.approvalRequest.findUnique({
    where: { id: approvalId },
  });
  if (!approval || approval.action !== "promotion_apply") {
    throw new Error("This promotion request no longer exists.");
  }
  const payload = parsePromotionPayload(approval.payload);
  if (!payload) {
    throw new Error("This promotion payload is incomplete.");
  }
  const run = await db.promotionRun.findUnique({
    include: { decisions: true },
    where: { id: payload.runId },
  });
  if (!run) {
    throw new Error("This promotion run no longer exists.");
  }
  if (run.approvalId !== approval.id) {
    throw new Error("This approval does not match the promotion run.");
  }
  const fromYear = await db.academicYear.findUnique({
    where: { id: run.fromYearId },
  });
  const toYear = await db.academicYear.findUnique({
    where: { id: run.toYearId },
  });
  if (!fromYear || !toYear) {
    throw new Error("One of these years no longer exists. Resubmit.");
  }
  if (fromYear.status !== "CURRENT") {
    throw new Error("Source year is no longer CURRENT. Resubmit.");
  }
  if (toYear.status !== "UPCOMING") {
    throw new Error("Target year is no longer UPCOMING. Resubmit.");
  }
  const fromClass = await db.schoolClass.findUnique({
    where: { id: run.classId },
  });
  if (!fromClass) {
    throw new Error("This class no longer exists. Resubmit.");
  }
  if (run.decisions.length === 0) {
    throw new Error("This run has no decisions. Resubmit.");
  }
  const sectionIds = new Set<string>();
  const classIds = new Set<string>();
  const streamIds = new Set<string>();
  for (const decision of run.decisions) {
    if (decision.toSectionId) sectionIds.add(decision.toSectionId);
    if (decision.toClassId) classIds.add(decision.toClassId);
    if (decision.streamId) streamIds.add(decision.streamId);
  }
  const [sections, classes, streams] = await Promise.all([
    sectionIds.size > 0 ?
      db.section.findMany({ where: { id: { in: [...sectionIds] } } })
    : [],
    classIds.size > 0 ?
      db.schoolClass.findMany({ where: { id: { in: [...classIds] } } })
    : [],
    streamIds.size > 0 ?
      db.stream.findMany({ where: { id: { in: [...streamIds] } } })
    : [],
  ]);
  const sectionById = new Map(sections.map((row) => [row.id, row]));
  const classById = new Map(classes.map((row) => [row.id, row]));
  const streamById = new Map(streams.map((row) => [row.id, row]));
  const demand = new Map<string, number>();
  const plannedRolls = new Map<string, Set<string>>();
  for (const decision of run.decisions) {
    if (decision.decision === "GRADUATED") continue;
    if (!decision.toSectionId || !decision.toClassId || !decision.toRoll) {
      throw new Error("A decision is missing its target. Resubmit.");
    }
    demand.set(
      decision.toSectionId,
      (demand.get(decision.toSectionId) ?? 0) + 1,
    );
    const set = plannedRolls.get(decision.toSectionId) ?? new Set<string>();
    if (set.has(decision.toRoll)) {
      throw new Error("Two decisions share one roll. Resubmit.");
    }
    set.add(decision.toRoll);
    plannedRolls.set(decision.toSectionId, set);
  }
  const sectionList = [...demand.keys()];
  const liveCounts = new Map<string, number>();
  for (const sectionId of sectionList) {
    const count = await db.enrollment.count({
      where: {
        sectionId,
        status: { in: [...ACTIVE_ENROLLMENT] },
      },
    });
    liveCounts.set(sectionId, count);
  }
  const liveRolls =
    sectionList.length > 0 ?
      await db.enrollment.findMany({
        select: { rollNo: true, sectionId: true },
        where: { sectionId: { in: sectionList } },
      })
    : [];
  const liveRollSet = new Set(
    liveRolls.map((row) => `${row.sectionId}:${row.rollNo}`),
  );
  for (const decision of run.decisions) {
    if (decision.decision === "GRADUATED") {
      const current = await db.enrollment.findUnique({
        where: {
          studentId_yearId: {
            studentId: decision.studentId,
            yearId: run.fromYearId,
          },
        },
      });
      if (!current || !ACTIVE_SET.includes(current.status)) {
        throw new Error("A source enrollment is closed. Resubmit.");
      }
      continue;
    }
    const toSectionId = decision.toSectionId as string;
    const toClassId = decision.toClassId as string;
    const toRoll = (decision.toRoll as string).trim();
    const section = sectionById.get(toSectionId);
    const toClass = classById.get(toClassId);
    if (!section || !toClass) {
      throw new Error("A target class or section no longer exists. Resubmit.");
    }
    if (section.yearId !== run.toYearId || section.classId !== toClassId) {
      throw new Error("A target section left the class year. Resubmit.");
    }
    if (liveRollSet.has(`${toSectionId}:${toRoll}`)) {
      throw new Error("Roll number clashes in the target section. Resubmit.");
    }
    const live = liveCounts.get(toSectionId) ?? 0;
    const planned = demand.get(toSectionId) ?? 0;
    if (live + planned > section.capacity) {
      throw new Error("The target section is now full. Resubmit.");
    }
    if (decision.decision === "PROMOTE" && toClassId === decision.fromClassId) {
      throw new Error("Promotion needs the next class. Resubmit.");
    }
    if (
      (decision.decision === "REPEAT" || decision.decision === "DETAIN") &&
      toClassId !== decision.fromClassId
    ) {
      throw new Error("Holdback stays in the same class. Resubmit.");
    }
    if (decision.decision === "REPEAT" || decision.decision === "DETAIN") {
      if (!decision.reason?.trim()) {
        throw new Error("Holdback needs a reason. Resubmit.");
      }
    }
    const senior = toClass.order >= 14;
    if (senior) {
      if (!decision.streamId) {
        throw new Error("A senior target needs a stream. Resubmit.");
      }
      const stream = streamById.get(decision.streamId);
      if (!stream || stream.classId !== toClassId) {
        throw new Error("A stream left the class. Resubmit.");
      }
    } else if (decision.streamId) {
      throw new Error("Streams apply to Class 11 and 12 only. Resubmit.");
    }
    const existingNext = await db.enrollment.findUnique({
      where: {
        studentId_yearId: {
          studentId: decision.studentId,
          yearId: run.toYearId,
        },
      },
    });
    if (existingNext) {
      throw new Error("A student is already placed next year. Resubmit.");
    }
  }
  const studentIds = run.decisions.map((row) => row.studentId);
  const [sourceEnrollments, students] = await Promise.all([
    db.enrollment.findMany({
      include: { picks: true },
      where: { studentId: { in: studentIds }, yearId: run.fromYearId },
    }),
    db.studentProfile.findMany({
      include: { class: { select: { order: true } } },
      where: { id: { in: studentIds } },
    }),
  ]);
  const sourceByStudent = new Map(
    sourceEnrollments.map((row) => [row.studentId, row]),
  );
  const studentById = new Map(students.map((row) => [row.id, row]));
  for (const decision of run.decisions) {
    const student = studentById.get(decision.studentId);
    if (!student) {
      throw new Error("A student no longer exists. Resubmit.");
    }
    const source = sourceByStudent.get(decision.studentId);
    if (!source || !ACTIVE_SET.includes(source.status)) {
      throw new Error("A source enrollment is closed. Resubmit.");
    }
    if (decision.decision === "GRADUATED") {
      await db.enrollment.update({
        data: { status: "GRADUATED" },
        where: { id: source.id },
      });
      await logAudit(
        {
          action: "promotion-graduate",
          actor: { id: actorId },
          after: { status: "GRADUATED", studentId: student.id },
          before: { status: source.status, studentId: student.id },
          entity: "enrollment",
          entityId: source.id,
        },
        { db },
      );
      continue;
    }
    const toSectionId = decision.toSectionId as string;
    const toClassId = decision.toClassId as string;
    const toRoll = (decision.toRoll as string).trim();
    const targetStatus =
      decision.decision === "PROMOTE" ? "PROMOTED" : "REPEATED";
    const created = await db.enrollment.create({
      data: {
        classId: toClassId,
        rollNo: toRoll,
        sectionId: toSectionId,
        status: targetStatus,
        streamId: decision.streamId,
        studentId: decision.studentId,
        yearId: run.toYearId,
      },
    });
    const validPicks = source.picks
      .map((pick) => pick.subjectId)
      .filter((subjectId) => subjectId !== "");
    if (validPicks.length > 0) {
      const classSubjects = await db.classSubject.findMany({
        where: { classId: toClassId, isOptional: true },
      });
      const optionalIds = new Set(classSubjects.map((row) => row.subjectId));
      let picks = validPicks.filter((id) => optionalIds.has(id));
      if (decision.streamId) {
        const streamSubjects = await db.streamSubject.findMany({
          where: { streamId: decision.streamId },
        });
        const allowed = new Set(streamSubjects.map((row) => row.subjectId));
        picks = picks.filter((id) => allowed.has(id));
      }
      if (picks.length > 0) {
        await db.enrollmentSubjectPick.createMany({
          data: picks.map((subjectId) => ({
            enrollmentId: created.id,
            subjectId,
          })),
        });
      }
    }
    await logAudit(
      {
        action: "promotion-place",
        actor: { id: actorId },
        after: {
          classId: toClassId,
          rollNo: toRoll,
          sectionId: toSectionId,
          status: targetStatus,
          studentId: student.id,
          yearId: run.toYearId,
        },
        before: null,
        entity: "enrollment",
        entityId: created.id,
      },
      { db },
    );
  }
};

export const applyPromotionRun = async (
  input: promotionRunRequestType,
): Promise<PromotionApplyResult> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const actor = {
    email: session.user.email,
    id: session.user.id,
    role: session.user.role,
  };
  const parsed = promotionRunRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: { root: "Missing promotion run." }, ok: false };
  }
  const run = await prisma.promotionRun.findUnique({
    where: { id: parsed.data.runId },
  });
  if (!run) {
    return { errors: { root: "This run no longer exists." }, ok: false };
  }
  if (!run.approvalId) {
    return {
      errors: { root: "Request approval before applying." },
      ok: false,
    };
  }
  const approval = await prisma.approvalRequest.findUnique({
    where: { id: run.approvalId },
  });
  if (!approval || approval.action !== "promotion_apply") {
    return { errors: { root: "This approval no longer exists." }, ok: false };
  }
  if (approval.status === "PENDING" || approval.status === "REJECTED") {
    return {
      errors: { root: "Approve this request before applying." },
      ok: false,
    };
  }
  if (approval.status === "APPLIED" || approval.status === "EXPIRED") {
    return {
      errors: { root: "This request is no longer actionable." },
      ok: false,
    };
  }
  const canManage = active && can(active, "academic:manage-promotions");
  const canRetryFailed =
    approval.status === "FAILED" && active && can(active, "system:manage");
  if (!canManage && !canRetryFailed) {
    await logAudit({
      action: "permission-deny",
      actor,
      after: {
        active: active ?? null,
        blocked: true,
        permission: "academic:manage-promotions",
        reason: "promotion-apply-denied",
      },
      before: null,
      entity: "promotion-run",
      entityId: run.id,
    });
    throw new ForbiddenError("academic:manage-promotions");
  }
  try {
    await prisma.$transaction(async (tx) => {
      await executePromotionCore(approval.id, session.user.id, tx);
      await tx.approvalRequest.update({
        data: {
          appliedAt: new Date(),
          appliedBy: session.user.id,
          status: "APPLIED",
        },
        where: { id: approval.id },
      });
      await tx.promotionRun.update({
        data: { appliedAt: new Date(), status: "APPLIED" },
        where: { id: run.id },
      });
    });
    const applied = await prisma.promotionRun.findUnique({
      include: {
        decisions: {
          include: {
            student: {
              select: {
                class: { select: { order: true } },
                firstName: true,
                id: true,
                lastName: true,
                userId: true,
              },
            },
            toClass: { select: { id: true, order: true } },
          },
        },
      },
      where: { id: run.id },
    });
    const invites: {
      parentEmail: string | null;
      studentEmail: string | null;
      studentId: string;
      studentUsername: string | null;
    }[] = [];
    for (const decision of applied?.decisions ?? []) {
      if (decision.decision !== "PROMOTE") continue;
      const toOrder = decision.toClass?.order ?? 0;
      if (!isEligibleForStudentLogin(toOrder)) continue;
      if (decision.student.userId) continue;
      const login = await provisionStudentLogin(
        decision.studentId,
        session.user.id,
        toOrder,
      );
      if (!login.userId) continue;
      const link = await prisma.studentGuardianLink.findFirst({
        include: { guardian: true },
        where: { isPrimary: true, studentId: decision.studentId },
      });
      let parentEmail: string | null = link?.guardian.email ?? null;
      if (link && !link.guardian.userId) {
        const invite = await provisionParentInvite(
          link.guardianId,
          session.user.id,
        );
        if (invite.userId) {
          const guardian = await prisma.guardian.findUnique({
            where: { id: link.guardianId },
          });
          parentEmail = guardian?.email ?? parentEmail;
        }
      }
      invites.push({
        parentEmail,
        studentEmail: login.email,
        studentId: decision.studentId,
        studentUsername: login.username,
      });
    }
    await logAudit({
      action: "promotion-apply",
      actor,
      after: {
        crossovers: invites.length,
        runId: run.id,
        status: "APPLIED",
      },
      before: { runId: run.id, status: approval.status },
      entity: "promotion-run",
      entityId: run.id,
    });
    return { invites, ok: true };
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 500) : "Apply failed";
    await prisma.promotionRun.update({
      data: { status: "FAILED" },
      where: { id: run.id },
    });
    await prisma.approvalRequest.update({
      data: { reason: message, status: "FAILED" },
      where: { id: approval.id },
    });
    await logAudit({
      action: "promotion-failed",
      actor,
      after: { runId: run.id, status: "FAILED" },
      before: { runId: run.id, status: approval.status },
      entity: "promotion-run",
      entityId: run.id,
    });
    return { errors: { root: message }, ok: false };
  }
};

export const executePromotionApply = async (
  approvalId: string,
  actorId: string,
): Promise<void> => {
  const session = await requireSession();
  if (actorId !== session.user.id) {
    throw new ForbiddenError("approval-apply");
  }
  await requirePromoter();
  const approval = await prisma.approvalRequest.findUnique({
    where: { id: approvalId },
  });
  if (!approval || approval.action !== "promotion_apply") {
    throw new Error("This promotion request no longer exists.");
  }
  if (approval.status !== "APPROVED") {
    throw new Error("Only approved requests can be applied.");
  }
  await prisma.$transaction(async (tx) => {
    await executePromotionCore(approval.id, actorId, tx);
    await tx.approvalRequest.update({
      data: { appliedAt: new Date(), appliedBy: actorId, status: "APPLIED" },
      where: { id: approval.id },
    });
    const payload = parsePromotionPayload(approval.payload);
    if (payload) {
      await tx.promotionRun.update({
        data: { appliedAt: new Date(), status: "APPLIED" },
        where: { id: payload.runId },
      });
    }
  });
  await logAudit({
    action: "promotion-apply",
    actor: { id: actorId },
    after: { approvalId, status: "APPLIED" },
    before: { approvalId, status: "APPROVED" },
    entity: "approval",
    entityId: approval.id,
  });
};

export type PromotionRunDetailResult =
  | {
      ok: true;
      run: {
        approvalId: string | null;
        approvalStatus: string | null;
        classId: string;
        className: string;
        createdBy: string;
        decidedBy: string | null;
        fromYearId: string;
        fromYearName: string;
        id: string;
        status: string;
        toYearId: string;
        toYearName: string;
        decisions: {
          admissionNo: string;
          attendanceRate: number;
          decision: string;
          denominator: number;
          fromSectionName: string;
          id: string;
          passKnown: boolean;
          passed: boolean;
          reason: string | null;
          streamId: string | null;
          studentId: string;
          studentName: string;
          toClassId: string | null;
          toClassName: string | null;
          toRoll: string | null;
          toSectionId: string | null;
          toSectionName: string | null;
        }[];
      };
    }
  | { errors: Partial<Record<"root" | "runId", string>>; ok: false };

export const getPromotionRunDetail = async (input: {
  runId: string;
}): Promise<PromotionRunDetailResult> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (!active || !can(active, "academic:view")) {
    throw new ForbiddenError("academic:view");
  }
  const runId = (input.runId ?? "").trim();
  if (!runId) {
    return { errors: { root: "Missing promotion run." }, ok: false };
  }
  const run = await prisma.promotionRun.findUnique({
    include: {
      approval: { select: { status: true } },
      class: { select: { name: true } },
      decisions: {
        include: {
          fromSection: { select: { name: true } },
          student: {
            select: {
              admissionNo: true,
              firstName: true,
              id: true,
              lastName: true,
            },
          },
          toClass: { select: { name: true } },
          toSection: { select: { name: true } },
        },
        orderBy: [{ id: "asc" }],
      },
      fromYear: { select: { name: true } },
      toYear: { select: { name: true } },
    },
    where: { id: runId },
  });
  if (!run) {
    return { errors: { root: "This run no longer exists." }, ok: false };
  }
  const evaluations = await evaluateStudents({
    classId: run.classId,
    fromYearId: run.fromYearId,
    studentIds: run.decisions.map((row) => row.studentId),
  });
  return {
    ok: true,
    run: {
      approvalId: run.approvalId,
      approvalStatus: run.approval?.status ?? null,
      classId: run.classId,
      className: run.class.name,
      createdBy: run.createdBy,
      decidedBy: run.decidedBy,
      decisions: run.decisions.map((row) => {
        const score = evaluations.get(row.studentId);
        return {
          admissionNo: row.student.admissionNo,
          attendanceRate: score?.rateHundredths ?? 0,
          decision: row.decision,
          denominator: score?.denominator ?? 0,
          fromSectionName: row.fromSection.name,
          id: row.id,
          passKnown: score?.passKnown ?? false,
          passed: score?.passed ?? false,
          reason: row.reason,
          streamId: row.streamId,
          studentId: row.studentId,
          studentName: `${row.student.firstName} ${row.student.lastName}`,
          toClassId: row.toClassId,
          toClassName: row.toClass?.name ?? null,
          toRoll: row.toRoll,
          toSectionId: row.toSectionId,
          toSectionName: row.toSection?.name ?? null,
        };
      }),
      fromYearId: run.fromYearId,
      fromYearName: run.fromYear.name,
      id: run.id,
      status: run.status,
      toYearId: run.toYearId,
      toYearName: run.toYear.name,
    },
  };
};
