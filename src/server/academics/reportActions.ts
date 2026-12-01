"use server";

import React from "react";
import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";

import { can } from "@/lib/auth/permissions";
import {
  CLASS_LOGIN_MIN_ORDER,
  formatHundredths,
  isLockedClassOrder,
  reportCorrectSchema,
  reportFinalizeSchema,
  type reportCorrectType,
  type reportFinalizeType,
} from "@/lib/zodSchema";
import prisma from "@/lib/dbClient/prisma";
import { saveFile } from "@/lib/storage/storage";
import { logAudit, toReportCardAuditSnapshot } from "@/server/audit";
import { getWorkingDayDenominator } from "@/server/academics/attendanceActions";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireSession,
} from "@/server/guards";

type ActionResult<T> = { ok: true } & T;

type FieldErrors = { errors: Record<string, string>; ok: false };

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

const getGradeForPercent = (order: number, percent: number): string => {
  void order;
  if (percent >= 91) return "A1";
  if (percent >= 81) return "A2";
  if (percent >= 71) return "B1";
  if (percent >= 61) return "B2";
  if (percent >= 51) return "C1";
  if (percent >= 41) return "C2";
  if (percent >= 33) return "D";
  return "E";
};

const pdfStyles = StyleSheet.create({
  page: { fontSize: 11, padding: 32 },
  title: { fontSize: 18, marginBottom: 8 },
  subtitle: { fontSize: 11, marginBottom: 4 },
  heading: { fontSize: 13, marginBottom: 6, marginTop: 12 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
  },
  cell: { flex: 1 },
  muted: { color: "#555" },
});

type ReportSubjectRow = {
  code: string;
  grade: string;
  max: string;
  name: string;
  scored: string;
  state: string;
};

const ReportPdf = ({
  attendanceDenominator,
  attendanceRate,
  className,
  examName,
  promotion,
  remarks,
  rows,
  sectionName,
  studentName,
  version,
  yearName,
}: {
  attendanceDenominator: number;
  attendanceRate: string;
  className: string;
  examName: string;
  promotion: string;
  remarks: string;
  rows: ReportSubjectRow[];
  sectionName: string;
  studentName: string;
  version: number;
  yearName: string;
}) => {
  return React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "A4", style: pdfStyles.page },
      React.createElement(
        Text,
        { style: pdfStyles.title },
        `Report Card v${version}`,
      ),
      React.createElement(Text, { style: pdfStyles.subtitle }, studentName),
      React.createElement(
        Text,
        { style: pdfStyles.muted },
        `${className} ${sectionName} ${yearName} ${examName}`,
      ),
      React.createElement(
        Text,
        { style: pdfStyles.subtitle },
        `Attendance year rate ${attendanceRate} over ${attendanceDenominator} working days`,
      ),
      React.createElement(
        Text,
        { style: pdfStyles.subtitle },
        `Promotion ${promotion}`,
      ),
      React.createElement(Text, { style: pdfStyles.heading }, "Subjects"),
      ...rows.map((row) =>
        React.createElement(
          View,
          { key: `${row.code}`, style: pdfStyles.row },
          React.createElement(
            Text,
            { style: pdfStyles.cell },
            `${row.code} ${row.name}`,
          ),
          React.createElement(
            Text,
            { style: pdfStyles.cell },
            `${row.scored} of ${row.max}`,
          ),
          React.createElement(
            Text,
            { style: pdfStyles.cell },
            `${row.grade} ${row.state}`,
          ),
        ),
      ),
      React.createElement(Text, { style: pdfStyles.heading }, "Remarks"),
      React.createElement(Text, null, remarks === "" ? "No remarks" : remarks),
    ),
  );
};

const canViewReportInternal = async (input: {
  active: string | null;
  report: {
    classId: string;
    sectionId: string;
    studentId: string;
    yearId: string;
  };
  userId: string;
}): Promise<boolean> => {
  if (input.active === "administrator") return false;
  if (input.active && can(input.active, "academic:finalize-reports"))
    return true;
  if (input.active && can(input.active, "academic:view-reports")) return true;
  const teacherLink = await prisma.teacherAssignment.findFirst({
    select: { id: true, sectionId: true },
    where: {
      classId: input.report.classId,
      isActive: true,
      teacherId: input.userId,
      yearId: input.report.yearId,
    },
  });
  if (teacherLink) {
    if (
      teacherLink.sectionId === null ||
      teacherLink.sectionId === input.report.sectionId
    ) {
      const staff = await prisma.staffProfile.findFirst({
        select: { wardStudentId: true },
        where: { userId: input.userId },
      });
      if (staff?.wardStudentId) {
        const ward = await prisma.studentProfile.findFirst({
          select: { id: true },
          where: {
            classId: input.report.classId,
            id: staff.wardStudentId,
            sectionId: input.report.sectionId,
            yearId: input.report.yearId,
          },
        });
        if (ward) return false;
      }
      return true;
    }
    const classTeacher = await prisma.section.findFirst({
      select: { id: true },
      where: {
        classTeacherId: input.userId,
        id: input.report.sectionId,
      },
    });
    if (classTeacher) return true;
  }
  const guardian = await prisma.guardian.findFirst({
    select: { id: true },
    where: { userId: input.userId },
  });
  if (guardian) {
    const link = await prisma.studentGuardianLink.findUnique({
      where: {
        studentId_guardianId: {
          guardianId: guardian.id,
          studentId: input.report.studentId,
        },
      },
    });
    if (link) return true;
  }
  const student = await prisma.studentProfile.findFirst({
    include: { class: { select: { order: true } } },
    where: { id: input.report.studentId, userId: input.userId },
  });
  if (student && student.class.order >= CLASS_LOGIN_MIN_ORDER) return true;
  return false;
};

export const checkCanViewReport = async (
  reportId: string,
): Promise<boolean> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const report = await prisma.reportCard.findUnique({
    where: { id: reportId },
  });
  if (!report) return false;
  return canViewReportInternal({ active, report, userId: session.user.id });
};

type ReportPayload = {
  attendance: { denominator: number; present: number; rateHundredths: number };
  curriculum: { minimums: { minUnits: number; subjectId: string }[] };
  exam: { name: string; status: string };
  promotion: { decision: string | null; toClass: string | null };
  remarks: string;
  subjects: ReportSubjectRow[];
  totals: { maxHundredths: number; percent: number; scoredHundredths: number };
};

type FinalizeData = {
  attendanceDenominator: number;
  attendanceRate: number;
  classOrder: number;
  examName: string;
  payload: ReportPayload;
  present: number;
  promotionDecision: string | null;
  remarks: string;
  rows: ReportSubjectRow[];
};

const collectFinalizeData = async (
  input: reportFinalizeType,
): Promise<
  | ({ ok: true } & FinalizeData & {
        className: string;
        examStatus: string;
        sectionName: string;
        studentName: string;
        yearName: string;
      })
  | FieldErrors
> => {
  const year = await prisma.academicYear.findUnique({
    where: { id: input.yearId },
  });
  if (!year)
    return { errors: { yearId: "Pick a valid academic year." }, ok: false };
  if (year.status === "CLOSED") {
    return { errors: { root: "Closed year is read only." }, ok: false };
  }
  const student = await prisma.studentProfile.findUnique({
    include: { class: { select: { name: true, order: true } } },
    where: { id: input.studentId },
  });
  if (!student)
    return { errors: { studentId: "Pick a valid student." }, ok: false };
  if (student.yearId !== input.yearId || student.classId !== input.classId) {
    return {
      errors: { root: "Student does not belong to this year and class." },
      ok: false,
    };
  }
  const section = await prisma.section.findUnique({
    where: { id: input.sectionId },
  });
  if (
    !section ||
    section.yearId !== input.yearId ||
    section.classId !== input.classId
  ) {
    return { errors: { sectionId: "Pick a valid section." }, ok: false };
  }
  const exam = await prisma.exam.findUnique({ where: { id: input.examId } });
  if (!exam || exam.yearId !== input.yearId) {
    return { errors: { examId: "Pick a valid exam." }, ok: false };
  }
  if (exam.status !== "FINALIZED") {
    return {
      errors: { examId: "Only finalized exams can be reported." },
      ok: false,
    };
  }
  const locked = isLockedClassOrder(student.class.order);
  const remarks = (input.remarks ?? "").trim();
  if (!locked && remarks === "") {
    return {
      errors: { remarks: "Remarks are required for Nursery to 8." },
      ok: false,
    };
  }
  if (locked && remarks !== "") {
    return {
      errors: { remarks: "Remarks stay empty for 9 to 12." },
      ok: false,
    };
  }
  const papers = await prisma.examPaper.findMany({
    include: { subject: { select: { code: true, name: true } } },
    where: { examId: input.examId },
  });
  if (papers.length === 0) {
    return { errors: { root: "Exam has no papers yet." }, ok: false };
  }
  const marks = await prisma.mark.findMany({
    where: {
      paperId: { in: papers.map((p) => p.id) },
      studentId: input.studentId,
    },
  });
  const markByPaper = new Map(marks.map((m) => [m.paperId, m]));
  const missingApproval = papers.some((paper) => {
    const mark = markByPaper.get(paper.id);
    return !mark || mark.status !== "APPROVED";
  });
  if (missingApproval) {
    return {
      errors: { root: "Approve all subject marks before finalizing." },
      ok: false,
    };
  }
  let totalMax = 0;
  let totalScored = 0;
  const rows: ReportSubjectRow[] = papers.map((paper) => {
    const mark = markByPaper.get(paper.id);
    const approved = mark?.status === "APPROVED" ? mark : null;
    const scored = approved?.totalHundredths ?? null;
    totalMax += paper.maxHundredths;
    if (typeof scored === "number") totalScored += scored;
    const percent =
      paper.maxHundredths > 0 && typeof scored === "number" ?
        (scored * 100) / paper.maxHundredths
      : 0;
    const grade =
      typeof scored === "number" ?
        getGradeForPercent(student.class.order, percent)
      : "NA";
    return {
      code: paper.subject.code,
      grade,
      max: formatHundredths(paper.maxHundredths),
      name: paper.subject.name,
      scored:
        typeof scored === "number" ?
          formatHundredths(scored)
        : (mark?.state ?? "NA"),
      state: mark?.state ?? "NA",
    };
  });
  const denominatorResult = await getWorkingDayDenominator({
    yearId: input.yearId,
  });
  if (!denominatorResult.ok)
    return { errors: denominatorResult.errors, ok: false };
  const records = await prisma.attendanceRecord.findMany({
    select: { status: true },
    where: { studentId: input.studentId, yearId: input.yearId },
  });
  let present = 0;
  for (const record of records) {
    if (
      record.status === "PRESENT" ||
      record.status === "LATE" ||
      record.status === "EXCUSED"
    )
      present += 1;
  }
  const denominator = denominatorResult.denominator;
  const attendanceRate =
    denominator > 0 ? Math.round((present * 10000) / denominator) : 0;
  const appliedDecision = await prisma.promotionDecision.findFirst({
    include: {
      run: { select: { status: true } },
      toClass: { select: { name: true } },
    },
    where: {
      run: { fromYearId: input.yearId, status: "APPLIED" },
      studentId: input.studentId,
    },
  });
  const promotionDecision = appliedDecision ? appliedDecision.decision : null;
  const minimums = await prisma.curriculumMinimum.findMany({
    where: { classId: input.classId, yearId: input.yearId },
  });
  const payload = {
    attendance: { denominator, present, rateHundredths: attendanceRate },
    curriculum: {
      minimums: minimums.map((m) => ({
        minUnits: m.minUnits,
        subjectId: m.subjectId,
      })),
    },
    exam: { name: exam.name, status: exam.status },
    promotion: {
      decision: promotionDecision,
      toClass: appliedDecision?.toClass?.name ?? null,
    },
    remarks,
    subjects: rows,
    totals: {
      maxHundredths: totalMax,
      percent:
        totalMax > 0 ? Math.round((totalScored * 10000) / totalMax) / 100 : 0,
      scoredHundredths: totalScored,
    },
  };
  return {
    attendanceDenominator: denominator,
    attendanceRate,
    classOrder: student.class.order,
    className: student.class.name,
    examName: exam.name,
    examStatus: exam.status,
    ok: true,
    payload,
    present,
    promotionDecision,
    remarks,
    rows,
    sectionName: section.name,
    studentName: `${student.firstName} ${student.lastName}`,
    yearName: year.name,
  };
};

export const finalizeReport = async (
  input: reportFinalizeType,
): Promise<ActionResult<{ id: string }> | FieldErrors> => {
  const parsed = reportFinalizeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      errors: toFieldErrors(
        parsed.error.issues.map((i) => ({
          message: i.message,
          path: i.path as (string | number)[],
        })),
      ),
      ok: false,
    };
  }
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (!active || !can(active, "academic:finalize-reports")) {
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
        permission: "academic:finalize-reports",
        reason: "report-finalize-denied",
      },
      before: null,
      entity: "report-card",
      entityId: null,
    });
    throw new ForbiddenError("academic:finalize-reports");
  }
  const existing = await prisma.reportCard.findFirst({
    where: { examId: parsed.data.examId, studentId: parsed.data.studentId },
  });
  if (existing) {
    return {
      errors: {
        root: "Report already finalized. Use correction for version 2.",
      },
      ok: false,
    };
  }
  const data = await collectFinalizeData(parsed.data);
  if (!data.ok) return data;
  const bytes = await renderToBuffer(
    React.createElement(ReportPdf, {
      attendanceDenominator: data.attendanceDenominator,
      attendanceRate: formatHundredths(data.attendanceRate),
      className: data.className,
      examName: data.examName,
      promotion: data.promotionDecision ?? "Pending",
      remarks: data.remarks,
      rows: data.rows,
      sectionName: data.sectionName,
      studentName: data.studentName,
      version: 1,
      yearName: data.yearName,
    }) as unknown as Parameters<typeof renderToBuffer>[0],
  );
  const filePath = await saveFile({
    bytes: Buffer.from(bytes),
    filename: `report-${data.studentName.replace(/[^A-Za-z0-9]+/g, "-")}-v1.pdf`,
    folder: "reports",
  });
  let created;
  try {
    created = await prisma.reportCard.create({
      data: {
        attendanceDenominator: data.attendanceDenominator,
        attendanceRate: data.attendanceRate,
        classId: parsed.data.classId,
        createdBy: session.user.id,
        examId: parsed.data.examId,
        filePath,
        isLatest: true,
        payload: data.payload,
        promotionDecision: data.promotionDecision,
        remarks: data.remarks === "" ? null : data.remarks,
        sectionId: parsed.data.sectionId,
        studentId: parsed.data.studentId,
        version: 1,
        yearId: parsed.data.yearId,
      },
    });
  } catch (error) {
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return {
        errors: {
          root: "Report already finalized. Use correction for version 2.",
        },
        ok: false,
      };
    }
    throw error;
  }
  await logAudit({
    action: "finalize",
    actor: { email: session.user.email, id: session.user.id, role: active },
    after: toReportCardAuditSnapshot(created),
    before: null,
    entity: "report-card",
    entityId: created.id,
  });
  return { id: created.id, ok: true };
};

export const correctReport = async (
  input: reportCorrectType,
): Promise<ActionResult<{ id: string }> | FieldErrors> => {
  const parsed = reportCorrectSchema.safeParse(input);
  if (!parsed.success) {
    return {
      errors: toFieldErrors(
        parsed.error.issues.map((i) => ({
          message: i.message,
          path: i.path as (string | number)[],
        })),
      ),
      ok: false,
    };
  }
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (!active || !can(active, "academic:finalize-reports")) {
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
        permission: "academic:finalize-reports",
        reason: "report-correct-denied",
      },
      before: null,
      entity: "report-card",
      entityId: parsed.data.reportId,
    });
    throw new ForbiddenError("academic:finalize-reports");
  }
  const current = await prisma.reportCard.findUnique({
    where: { id: parsed.data.reportId },
  });
  if (!current || !current.isLatest) {
    return {
      errors: { root: "Only the latest version can be corrected." },
      ok: false,
    };
  }
  const lockedCheck = await prisma.studentProfile.findUnique({
    include: { class: { select: { order: true } } },
    where: { id: current.studentId },
  });
  const locked =
    lockedCheck ? isLockedClassOrder(lockedCheck.class.order) : true;
  const remarks = (parsed.data.remarks ?? "").trim();
  if (!locked && remarks === "") {
    return {
      errors: { remarks: "Remarks are required for Nursery to 8." },
      ok: false,
    };
  }
  if (locked && remarks !== "") {
    return {
      errors: { remarks: "Remarks stay empty for 9 to 12." },
      ok: false,
    };
  }
  const data = await collectFinalizeData({
    classId: current.classId,
    examId: current.examId,
    remarks,
    sectionId: current.sectionId,
    studentId: current.studentId,
    yearId: current.yearId,
  });
  if (!data.ok) return data;
  const nextVersionResult = await prisma.reportCard.aggregate({
    _max: { version: true },
    where: { examId: current.examId, studentId: current.studentId },
  });
  const nextVersion = (nextVersionResult._max.version ?? 1) + 1;
  const bytes = await renderToBuffer(
    React.createElement(ReportPdf, {
      attendanceDenominator: data.attendanceDenominator,
      attendanceRate: formatHundredths(data.attendanceRate),
      className: data.className,
      examName: data.examName,
      promotion: data.promotionDecision ?? "Pending",
      remarks: data.remarks,
      rows: data.rows,
      sectionName: data.sectionName,
      studentName: data.studentName,
      version: nextVersion,
      yearName: data.yearName,
    }) as unknown as Parameters<typeof renderToBuffer>[0],
  );
  const filePath = await saveFile({
    bytes: Buffer.from(bytes),
    filename: `report-${data.studentName.replace(/[^A-Za-z0-9]+/g, "-")}-v${nextVersion}.pdf`,
    folder: "reports",
  });
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      await tx.reportCard.updateMany({
        data: { isLatest: false },
        where: {
          examId: current.examId,
          isLatest: true,
          studentId: current.studentId,
        },
      });
      return tx.reportCard.create({
        data: {
          attendanceDenominator: data.attendanceDenominator,
          attendanceRate: data.attendanceRate,
          classId: current.classId,
          createdBy: session.user.id,
          examId: current.examId,
          filePath,
          isLatest: true,
          payload: {
            ...data.payload,
            correctionReason: parsed.data.reason.trim(),
          },
          promotionDecision: data.promotionDecision,
          remarks: data.remarks === "" ? null : data.remarks,
          sectionId: current.sectionId,
          studentId: current.studentId,
          version: nextVersion,
          yearId: current.yearId,
        },
      });
    });
  } catch (error) {
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return {
        errors: {
          root: "Another correction was just saved. Refresh and try again.",
        },
        ok: false,
      };
    }
    throw error;
  }
  await logAudit({
    action: "correct",
    actor: { email: session.user.email, id: session.user.id, role: active },
    after: {
      ...toReportCardAuditSnapshot(result),
      reason: parsed.data.reason.trim(),
    },
    before: toReportCardAuditSnapshot(current),
    entity: "report-card",
    entityId: result.id,
  });
  return { id: result.id, ok: true };
};

export const logReportPrint = async (
  reportId: string,
): Promise<{ ok: true } | FieldErrors> => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const report = await prisma.reportCard.findUnique({
    where: { id: reportId },
  });
  if (!report) return { errors: { root: "Report not found." }, ok: false };
  const allowed = await canViewReportInternal({
    active,
    report,
    userId: session.user.id,
  });
  if (!allowed) {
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
        reason: "report-print-denied",
      },
      before: null,
      entity: "report-card",
      entityId: reportId,
    });
    throw new ForbiddenError("academic:view-reports");
  }
  await logAudit({
    action: "print",
    actor: { email: session.user.email, id: session.user.id, role: active },
    after: toReportCardAuditSnapshot(report),
    before: null,
    entity: "report-card",
    entityId: report.id,
  });
  return { ok: true };
};
