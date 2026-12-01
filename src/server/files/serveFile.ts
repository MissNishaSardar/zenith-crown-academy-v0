import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { can } from "@/lib/auth/permissions";
import { CLASS_LOGIN_MIN_ORDER } from "@/lib/zodSchema";
import prisma from "@/lib/dbClient/prisma";
import { readStoredFile } from "@/lib/storage/storage";
import { logAudit } from "@/server/audit";
import { getFreshRoleContext } from "@/server/guards";

type FileDenyActor = {
  email?: string | null | undefined;
  id?: string | null | undefined;
  role?: string | null | undefined;
};

export const fileDeny = async (
  actor: FileDenyActor,
  path: string | null,
): Promise<void> => {
  await logAudit({
    action: "file-deny",
    actor: { email: actor.email, id: actor.id, role: actor.role },
    after: { blocked: true, path, reason: "scope-denied" },
    before: null,
    entity: "file",
    entityId: null,
  });
};

const CONTENT_TYPES: Record<string, string> = {
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".txt": "text/plain",
  ".webp": "image/webp",
};

const contentTypeFor = (relativePath: string): string => {
  const lower = relativePath.toLowerCase();
  const ext = lower.slice(lower.lastIndexOf("."));
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
};

const notFound = () =>
  NextResponse.json({ error: "Not found." }, { status: 404 });

const serveBytes = (bytes: Buffer, relativePath: string): Response =>
  new Response(bytes as unknown as BodyInit, {
    headers: {
      "Cache-Control": "private, max-age=60",
      "Content-Length": String(bytes.length),
      "Content-Type": contentTypeFor(relativePath),
    },
  });

export const serveStoredFile = async (
  relativePath: string,
): Promise<Response> => {
  if (!relativePath || relativePath.includes("..")) {
    return notFound();
  }
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) {
    return notFound();
  }
  const { active } = await getFreshRoleContext(session.user.id);
  if (!active) {
    await logAudit({
      action: "file-deny",
      actor: {
        email: session.user.email,
        id: session.user.id,
        role: session.user.role,
      },
      after: {
        blocked: true,
        path: relativePath.split("/")[0] ?? null,
        reason: "no-active-role",
      },
      before: null,
      entity: "file",
      entityId: null,
    });
    return notFound();
  }
  const firstSegment = relativePath.split("/")[0] ?? "";
  if (firstSegment === "assignments") {
    if (can(active, "academic:manage-curriculum")) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    const submission = await prisma.assignmentSubmission.findFirst({
      include: {
        assignment: {
          include: {
            class: { select: { id: true } },
            section: { select: { classTeacherId: true, id: true } },
          },
        },
        student: { select: { id: true, userId: true } },
      },
      where: { filePath: relativePath },
    });
    if (!submission) {
      await fileDeny(
        { email: session.user.email, id: session.user.id, role: active },
        "assignments",
      );
      return notFound();
    }
    if (submission.student.userId === session.user.id) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    const guardian = await prisma.guardian.findFirst({
      select: { id: true },
      where: { userId: session.user.id },
    });
    if (guardian) {
      const link = await prisma.studentGuardianLink.findUnique({
        where: {
          studentId_guardianId: {
            guardianId: guardian.id,
            studentId: submission.student.id,
          },
        },
      });
      if (link) {
        try {
          const bytes = await readStoredFile(relativePath);
          return serveBytes(bytes, relativePath);
        } catch {
          return notFound();
        }
      }
    }
    const teacherLinks = await prisma.teacherAssignment.findMany({
      select: { id: true, sectionId: true },
      where: {
        classId: submission.assignment.classId,
        isActive: true,
        subjectId: submission.assignment.subjectId,
        teacherId: session.user.id,
        yearId: submission.assignment.yearId,
      },
    });
    const coversSection = teacherLinks.some(
      (row) =>
        row.sectionId === null ||
        submission.assignment.sectionId === null ||
        row.sectionId === submission.assignment.sectionId,
    );
    const isClassTeacher =
      submission.assignment.section?.classTeacherId === session.user.id;
    if (coversSection || isClassTeacher) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    await fileDeny(
      { email: session.user.email, id: session.user.id, role: active },
      "assignments",
    );
    return notFound();
  }
  if (firstSegment === "reports") {
    if (active === "administrator") {
      await logAudit({
        action: "file-deny",
        actor: { email: session.user.email, id: session.user.id, role: active },
        after: { blocked: true, path: "reports", reason: "admin-denied" },
        before: null,
        entity: "file",
        entityId: null,
      });
      return notFound();
    }
    const report = await prisma.reportCard.findFirst({
      select: {
        classId: true,
        id: true,
        sectionId: true,
        studentId: true,
        yearId: true,
      },
      where: { filePath: relativePath },
    });
    if (!report) {
      await fileDeny(
        { email: session.user.email, id: session.user.id, role: active },
        "reports",
      );
      return notFound();
    }
    if (
      can(active, "academic:finalize-reports") ||
      can(active, "academic:view-reports")
    ) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    const reportTeacherLinks = await prisma.teacherAssignment.findMany({
      select: { sectionId: true },
      where: {
        classId: report.classId,
        isActive: true,
        teacherId: session.user.id,
        yearId: report.yearId,
      },
    });
    const coversReportSection = reportTeacherLinks.some(
      (row) => row.sectionId === null || row.sectionId === report.sectionId,
    );
    const isReportClassTeacher = await prisma.section.findFirst({
      select: { id: true },
      where: { classTeacherId: session.user.id, id: report.sectionId },
    });
    if (coversReportSection || isReportClassTeacher) {
      const staffWard = await prisma.staffProfile.findFirst({
        select: { wardStudentId: true },
        where: { userId: session.user.id },
      });
      if (staffWard?.wardStudentId) {
        const wardInClass = await prisma.studentProfile.findFirst({
          select: { id: true },
          where: {
            classId: report.classId,
            id: staffWard.wardStudentId,
            sectionId: report.sectionId,
            yearId: report.yearId,
          },
        });
        if (!wardInClass) {
          try {
            const bytes = await readStoredFile(relativePath);
            return serveBytes(bytes, relativePath);
          } catch {
            return notFound();
          }
        }
      } else {
        try {
          const bytes = await readStoredFile(relativePath);
          return serveBytes(bytes, relativePath);
        } catch {
          return notFound();
        }
      }
    }
    const reportGuardian = await prisma.guardian.findFirst({
      select: { id: true },
      where: { userId: session.user.id },
    });
    if (reportGuardian) {
      const reportLink = await prisma.studentGuardianLink.findUnique({
        where: {
          studentId_guardianId: {
            guardianId: reportGuardian.id,
            studentId: report.studentId,
          },
        },
      });
      if (reportLink) {
        try {
          const bytes = await readStoredFile(relativePath);
          return serveBytes(bytes, relativePath);
        } catch {
          return notFound();
        }
      }
    }
    const reportStudent = await prisma.studentProfile.findFirst({
      include: { class: { select: { order: true } } },
      where: { id: report.studentId, userId: session.user.id },
    });
    if (reportStudent && reportStudent.class.order >= CLASS_LOGIN_MIN_ORDER) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    await fileDeny(
      { email: session.user.email, id: session.user.id, role: active },
      "reports",
    );
    return notFound();
  }
  if (firstSegment === "certificates") {
    const certificate = await prisma.transferCertificate.findFirst({
      select: { id: true, studentId: true },
      where: { filePath: relativePath },
    });
    if (!certificate) {
      await fileDeny(
        { email: session.user.email, id: session.user.id, role: active },
        "certificates",
      );
      return notFound();
    }
    if (can(active, "academic:manage-curriculum")) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    const certificateGuardian = await prisma.guardian.findFirst({
      select: { id: true },
      where: { userId: session.user.id },
    });
    if (certificateGuardian) {
      const certificateLink = await prisma.studentGuardianLink.findUnique({
        where: {
          studentId_guardianId: {
            guardianId: certificateGuardian.id,
            studentId: certificate.studentId,
          },
        },
      });
      if (certificateLink) {
        try {
          const bytes = await readStoredFile(relativePath);
          return serveBytes(bytes, relativePath);
        } catch {
          return notFound();
        }
      }
    }
    const certificateStudent = await prisma.studentProfile.findFirst({
      select: { id: true },
      where: { id: certificate.studentId, userId: session.user.id },
    });
    if (certificateStudent) {
      try {
        const bytes = await readStoredFile(relativePath);
        return serveBytes(bytes, relativePath);
      } catch {
        return notFound();
      }
    }
    await fileDeny(
      { email: session.user.email, id: session.user.id, role: active },
      "certificates",
    );
    return notFound();
  }
  const isOwnFile = firstSegment === session.user.id;
  // Least privilege: own folder is always allowed. Reading another user's
  // files needs curriculum manage or system manage, not view alone, so a
  // view-only role cannot enumerate PII by guessing paths.
  const canReadOthers =
    can(active, "academic:manage-curriculum") || can(active, "system:manage");
  if (!isOwnFile && !canReadOthers) {
    await fileDeny(
      { email: session.user.email, id: session.user.id, role: active },
      firstSegment,
    );
    return notFound();
  }
  try {
    const bytes = await readStoredFile(relativePath);
    return serveBytes(bytes, relativePath);
  } catch {
    return notFound();
  }
};
