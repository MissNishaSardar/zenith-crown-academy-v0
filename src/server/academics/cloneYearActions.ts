"use server";

import { Prisma } from "@generated/prisma/client";

import prisma from "@/lib/dbClient/prisma";
import { cloneYearSchema, type cloneYearType } from "@/lib/zodSchema";
import { logAudit } from "@/server/audit";
import { requireActivePermission } from "@/server/guards";

export type ClonePreviewResult =
  | {
      ok: true;
      preview: {
        canClone: boolean;
        missingTeachers: number;
        reason: string | null;
        sourceDays: number;
        sourceSections: number;
        targetDays: number;
        targetSections: number;
      };
    }
  | {
      errors: Partial<Record<"root" | "sourceYearId" | "targetYearId", string>>;
      ok: false;
    };

export type CloneYearResult =
  | {
      ok: true;
      summary: {
        sections: number;
        skippedDays: number;
        skippedSections: number;
        workingDays: number;
      };
    }
  | {
      errors: Partial<Record<"root" | "sourceYearId" | "targetYearId", string>>;
      ok: false;
    };

type CloneErrorMap = Extract<CloneYearResult, { ok: false }>["errors"];

const toFieldErrors = (
  issues: { message: string; path: (string | number)[] }[],
): CloneErrorMap => {
  const fieldErrors: CloneErrorMap = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "root") as keyof CloneErrorMap;
    if (!fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
};

const toDayStart = (value: Date): Date => {
  const copy = new Date(value);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
};

const shiftDayToTarget = (
  sourceDate: Date,
  targetStart: Date,
  targetEnd: Date,
): Date | null => {
  const month = sourceDate.getUTCMonth();
  const day = sourceDate.getUTCDate();
  const startMonth = toDayStart(targetStart).getUTCMonth();
  const startYear = toDayStart(targetStart).getUTCFullYear();
  const endYear = toDayStart(targetEnd).getUTCFullYear();
  const candidateYear = month >= startMonth ? startYear : endYear;
  const shifted = new Date(Date.UTC(candidateYear, month, day));
  if (shifted.getUTCMonth() !== month || shifted.getUTCDate() !== day) {
    return null;
  }
  const start = toDayStart(targetStart);
  const end = toDayStart(targetEnd);
  if (shifted < start || shifted > end) {
    return null;
  }
  return shifted;
};

const requireClonePrincipal = async () => {
  const session = await requireActivePermission("academic:manage-curriculum");
  return {
    actor: {
      email: session.user.email,
      id: session.user.id,
      role: session.user.role,
    },
    session,
  };
};

export const getClonePreview = async (input: {
  sourceYearId: string;
  targetYearId: string;
}): Promise<ClonePreviewResult> => {
  await requireClonePrincipal();
  const sourceYearId = (input.sourceYearId ?? "").trim();
  const targetYearId = (input.targetYearId ?? "").trim();
  if (!sourceYearId || !targetYearId) {
    return { errors: { root: "Pick a source and target year." }, ok: false };
  }
  if (sourceYearId === targetYearId) {
    return {
      errors: { targetYearId: "Source and target years must differ." },
      ok: false,
    };
  }
  const source = await prisma.academicYear.findUnique({
    where: { id: sourceYearId },
  });
  const target = await prisma.academicYear.findUnique({
    where: { id: targetYearId },
  });
  if (!source || !target) {
    return {
      errors: { root: "One of these years no longer exists." },
      ok: false,
    };
  }
  const [sourceSections, sourceDays, targetSections, targetDays] =
    await Promise.all([
      prisma.section.count({ where: { yearId: source.id } }),
      prisma.workingDay.count({ where: { yearId: source.id } }),
      prisma.section.count({ where: { yearId: target.id } }),
      prisma.workingDay.count({ where: { yearId: target.id } }),
    ]);
  const sections = await prisma.section.findMany({
    select: { classTeacherId: true },
    where: { yearId: source.id },
  });
  let missingTeachers = 0;
  if (sections.length > 0) {
    const teacherIds = [...new Set(sections.map((row) => row.classTeacherId))];
    const found = await prisma.user.count({
      where: { id: { in: teacherIds } },
    });
    missingTeachers = teacherIds.length - found;
  }
  if (source.status !== "CURRENT" && source.status !== "CLOSED") {
    return {
      ok: true,
      preview: {
        canClone: false,
        missingTeachers,
        reason: "Source must be the CURRENT or a CLOSED year.",
        sourceDays,
        sourceSections,
        targetDays,
        targetSections,
      },
    };
  }
  if (target.status !== "UPCOMING") {
    return {
      ok: true,
      preview: {
        canClone: false,
        missingTeachers,
        reason: "Target must be an UPCOMING year.",
        sourceDays,
        sourceSections,
        targetDays,
        targetSections,
      },
    };
  }
  if (targetSections > 0 || targetDays > 0) {
    return {
      ok: true,
      preview: {
        canClone: false,
        missingTeachers,
        reason: "Target year already has structure. Duplicate clone rejected.",
        sourceDays,
        sourceSections,
        targetDays,
        targetSections,
      },
    };
  }
  return {
    ok: true,
    preview: {
      canClone: true,
      missingTeachers,
      reason: null,
      sourceDays,
      sourceSections,
      targetDays,
      targetSections,
    },
  };
};

export const cloneYearStructure = async (
  input: cloneYearType,
): Promise<CloneYearResult> => {
  const { actor } = await requireClonePrincipal();
  const parsed = cloneYearSchema.safeParse(input);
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
  const source = await prisma.academicYear.findUnique({
    where: { id: parsed.data.sourceYearId },
  });
  const target = await prisma.academicYear.findUnique({
    where: { id: parsed.data.targetYearId },
  });
  if (!source || !target) {
    return {
      errors: { root: "One of these years no longer exists." },
      ok: false,
    };
  }
  if (source.status !== "CURRENT" && source.status !== "CLOSED") {
    return {
      errors: { sourceYearId: "Source must be the CURRENT or a CLOSED year." },
      ok: false,
    };
  }
  if (target.status !== "UPCOMING") {
    return {
      errors: { targetYearId: "Target must be an UPCOMING year." },
      ok: false,
    };
  }
  const [existingSections, existingDays] = await Promise.all([
    prisma.section.count({ where: { yearId: target.id } }),
    prisma.workingDay.count({ where: { yearId: target.id } }),
  ]);
  if (existingSections > 0 || existingDays > 0) {
    await logAudit({
      action: "clone-duplicate",
      actor,
      after: {
        blocked: true,
        reason: "target-has-structure",
        sourceYearId: source.id,
        targetDays: existingDays,
        targetSections: existingSections,
        targetYearId: target.id,
      },
      before: null,
      entity: "academic-year",
      entityId: target.id,
    });
    return {
      errors: {
        root: "Target year already has structure. Duplicate clone rejected.",
      },
      ok: false,
    };
  }
  const sourceSections = await prisma.section.findMany({
    where: { yearId: source.id },
  });
  const sourceDays = await prisma.workingDay.findMany({
    where: { yearId: source.id },
  });
  if (sourceSections.length === 0 && sourceDays.length === 0) {
    return {
      errors: {
        root: "Source year has no sections or calendar days to clone.",
      },
      ok: false,
    };
  }
  const teacherIds = [
    ...new Set(sourceSections.map((row) => row.classTeacherId)),
  ];
  const teachers =
    teacherIds.length > 0 ?
      await prisma.user.findMany({
        select: { id: true },
        where: { id: { in: teacherIds } },
      })
    : [];
  const validTeachers = new Set(teachers.map((row) => row.id));
  const clonalSections = sourceSections.filter((row) =>
    validTeachers.has(row.classTeacherId),
  );
  const skippedSections = sourceSections.length - clonalSections.length;
  if (clonalSections.length === 0 && sourceSections.length > 0) {
    await logAudit({
      action: "clone-blocked",
      actor,
      after: {
        blocked: true,
        reason: "missing-teachers",
        sourceYearId: source.id,
        targetYearId: target.id,
      },
      before: null,
      entity: "academic-year",
      entityId: target.id,
    });
    return {
      errors: {
        root: "Class teachers no longer exist. Reassign before cloning.",
      },
      ok: false,
    };
  }
  const classIds = [...new Set(clonalSections.map((row) => row.classId))];
  const classes =
    classIds.length > 0 ?
      await prisma.schoolClass.findMany({
        select: { id: true },
        where: { id: { in: classIds } },
      })
    : [];
  const validClasses = new Set(classes.map((row) => row.id));
  const finalSections = clonalSections.filter((row) =>
    validClasses.has(row.classId),
  );
  const skippedForClass = clonalSections.length - finalSections.length;
  const totalSkippedSections = skippedSections + skippedForClass;
  const shiftedDays: {
    date: Date;
    note: string | null;
    type: "HOLIDAY" | "EXAM_BREAK" | "WORKING_SATURDAY";
  }[] = [];
  let skippedDays = 0;
  for (const day of sourceDays) {
    const shifted = shiftDayToTarget(
      day.date,
      target.startDate,
      target.endDate,
    );
    if (!shifted) {
      skippedDays += 1;
      continue;
    }
    shiftedDays.push({ date: shifted, note: day.note, type: day.type });
  }
  const uniqueDays = new Map<string, (typeof shiftedDays)[number]>();
  for (const day of shiftedDays) {
    uniqueDays.set(day.date.toISOString(), day);
  }
  const dayRows = [...uniqueDays.values()];
  try {
    await prisma.$transaction(async (tx) => {
      if (finalSections.length > 0) {
        await tx.section.createMany({
          data: finalSections.map((row) => ({
            capacity: row.capacity,
            classId: row.classId,
            classTeacherId: row.classTeacherId,
            name: row.name,
            yearId: target.id,
          })),
        });
      }
      if (dayRows.length > 0) {
        await tx.workingDay.createMany({
          data: dayRows.map((row) => ({
            date: row.date,
            note: row.note,
            type: row.type,
            yearId: target.id,
          })),
        });
      }
    });
    await logAudit({
      action: "clone-apply",
      actor,
      after: {
        skippedDays,
        skippedSections: totalSkippedSections,
        sourceYearId: source.id,
        targetYearId: target.id,
        workingDays: dayRows.length,
        sections: finalSections.length,
      },
      before: { targetDays: 0, targetSections: 0, targetYearId: target.id },
      entity: "academic-year",
      entityId: target.id,
    });
    return {
      ok: true,
      summary: {
        sections: finalSections.length,
        skippedDays,
        skippedSections: totalSkippedSections,
        workingDays: dayRows.length,
      },
    };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      await logAudit({
        action: "clone-duplicate",
        actor,
        after: {
          blocked: true,
          reason: "unique-clash",
          sourceYearId: source.id,
          targetYearId: target.id,
        },
        before: null,
        entity: "academic-year",
        entityId: target.id,
      });
      return {
        errors: {
          root: "Target year already has structure. Duplicate clone rejected.",
        },
        ok: false,
      };
    }
    return {
      errors: { root: "Could not clone this year. Try again." },
      ok: false,
    };
  }
};

export const hasCloneForYear = async (yearId: string): Promise<boolean> => {
  await requireClonePrincipal();
  const sections = await prisma.section.count({ where: { yearId } });
  return sections > 0;
};
