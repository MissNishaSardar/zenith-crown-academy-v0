"use server";

import prisma from "@/lib/dbClient/prisma";
import {
  deleteStoredFile,
  readStoredFile,
  saveFile,
} from "@/lib/storage/storage";
import {
  certificateIssueSchema,
  type certificateIssueType,
} from "@/lib/zodSchema";
import { logAudit } from "@/server/audit";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireActivePermission,
  requireSession,
} from "@/server/guards";

const REQUIRED_DOCS = [
  "BIRTH_CERTIFICATE",
  "MEDICAL",
  "PHOTO",
  "TRANSFER_CERTIFICATE",
] as const;

const toSafeCertificate = (row: unknown): Record<string, unknown> => {
  if (!row || typeof row !== "object") return {};
  const record = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of [
    "filePath",
    "issuedBy",
    "number",
    "reason",
    "studentId",
    "yearId",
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

const requirePrincipalIssuer = async () => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (active !== "principal") {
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
        reason: "certificate-issue-denied",
        required: "principal",
      },
      before: null,
      entity: "transfer-certificate",
      entityId: null,
    });
    throw new ForbiddenError("active:principal");
  }
  return {
    actor: {
      email: session.user.email,
      id: session.user.id,
      role: session.user.role,
    },
    session,
  };
};

const collectChecklistWarnings = async (
  studentId: string,
): Promise<string[]> => {
  const warnings: string[] = [];
  const primary = await prisma.studentGuardianLink.findFirst({
    select: { id: true },
    where: { isPrimary: true, studentId },
  });
  if (!primary) {
    warnings.push("No primary guardian linked.");
  }
  const docs = await prisma.documentChecklist.findMany({
    select: { docType: true, status: true },
    where: { studentId },
  });
  for (const required of REQUIRED_DOCS) {
    const hit = docs.find((row) => row.docType === required);
    if (!hit || hit.status !== "VERIFIED") {
      warnings.push(`${required} is not verified.`);
    }
  }
  const classItems = docs.filter((row) => row.docType === "CLASS_ITEM");
  if (classItems.some((row) => row.status !== "VERIFIED")) {
    warnings.push("A class item is not verified.");
  }
  return warnings;
};

const nextCertificateNumber = async (yearName: string): Promise<string> => {
  const prefix = `TC-${yearName.replace(/[^A-Za-z0-9-]/g, "")}-`;
  const existing = await prisma.transferCertificate.findMany({
    select: { number: true },
    where: { number: { startsWith: prefix } },
  });
  let seq = 0;
  for (const row of existing) {
    const tail = row.number.slice(prefix.length);
    const parsed = Number.parseInt(tail, 10);
    if (Number.isFinite(parsed) && parsed > seq) {
      seq = parsed;
    }
  }
  let candidate = "";
  do {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(4, "0")}`;
  } while (
    await prisma.transferCertificate.findUnique({
      where: { number: candidate },
    })
  );
  return candidate;
};

const renderCertificateFile = (args: {
  admissionNo: string;
  className: string;
  enrollmentStatus: string;
  issuedAt: string;
  issuedBy: string;
  number: string;
  reason: string;
  studentName: string;
  warnings: string[];
  yearName: string;
}): string => {
  const lines = [
    "Zenith Crown Academy",
    "Transfer Certificate",
    "",
    `Number: ${args.number}`,
    `Student: ${args.studentName} (${args.admissionNo})`,
    `Class: ${args.className}`,
    `Academic year: ${args.yearName}`,
    `Exit: ${args.enrollmentStatus}`,
    `Reason: ${args.reason}`,
    `Issued by: ${args.issuedBy} on ${args.issuedAt}`,
  ];
  if (args.warnings.length > 0) {
    lines.push("", "Checklist warnings at issue:");
    for (const warning of args.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  return lines.join("\n");
};

export type CertificateIssueResult =
  | {
      certificate: { fileUrl: string; id: string; number: string };
      ok: true;
      warnings: string[];
    }
  | {
      errors: Partial<
        Record<"number" | "reason" | "root" | "studentId" | "yearId", string>
      >;
      ok: false;
    };

export const issueCertificate = async (
  input: certificateIssueType,
): Promise<CertificateIssueResult> => {
  const { actor, session } = await requirePrincipalIssuer();
  const parsed = certificateIssueSchema.safeParse(input);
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
  const student = await prisma.studentProfile.findUnique({
    include: { class: { select: { name: true } } },
    where: { id: parsed.data.studentId },
  });
  if (!student) {
    return { errors: { studentId: "Pick a valid student." }, ok: false };
  }
  const year = await prisma.academicYear.findUnique({
    where: { id: parsed.data.yearId },
  });
  if (!year) {
    return { errors: { yearId: "Pick a valid year." }, ok: false };
  }
  if (year.status === "CLOSED") {
    return {
      errors: { root: "This academic year is closed." },
      ok: false,
    };
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_yearId: { studentId: student.id, yearId: year.id },
    },
  });
  if (!enrollment) {
    return {
      errors: { root: "No enrollment for this student in this year." },
      ok: false,
    };
  }
  if (enrollment.status !== "WITHDRAWN" && enrollment.status !== "GRADUATED") {
    return {
      errors: {
        root: "Transfer certificates issue only after approved withdrawal or graduation.",
      },
      ok: false,
    };
  }
  const supplied =
    parsed.data.number?.trim() ? parsed.data.number.trim() : null;
  if (supplied) {
    const clash = await prisma.transferCertificate.findUnique({
      where: { number: supplied },
    });
    if (clash) {
      return {
        errors: { number: "This certificate number is already used." },
        ok: false,
      };
    }
  }
  const number = supplied ?? (await nextCertificateNumber(year.name));
  const warnings = await collectChecklistWarnings(student.id);
  const issuedAt = new Date();
  const snapshot = {
    admissionNo: student.admissionNo,
    className: student.class.name,
    enrollmentStatus: enrollment.status,
    issuedAt: issuedAt.toISOString(),
    issuedBy: session.user.id,
    number,
    reason: parsed.data.reason.trim(),
    studentName: `${student.firstName} ${student.lastName}`,
    warnings,
    yearName: year.name,
  };
  const fileText = renderCertificateFile({
    ...snapshot,
    issuedBy: actor.email ?? session.user.id,
  });
  let filePath: string;
  try {
    filePath = await saveFile({
      bytes: Buffer.from(fileText, "utf8"),
      filename: `${number}.txt`,
      folder: "certificates",
    });
  } catch {
    return {
      errors: { root: "Could not store the certificate copy. Try again." },
      ok: false,
    };
  }
  try {
    const row = await prisma.transferCertificate.create({
      data: {
        filePath,
        issuedBy: session.user.id,
        number,
        payload: snapshot,
        reason: parsed.data.reason.trim(),
        studentId: student.id,
        yearId: year.id,
      },
    });
    await logAudit({
      action: "create",
      actor,
      after: {
        ...toSafeCertificate(row),
        checklistException: warnings.length > 0 ? warnings : null,
      },
      before: null,
      entity: "transfer-certificate",
      entityId: row.id,
    });
    return {
      certificate: { fileUrl: `/api/files/${filePath}`, id: row.id, number },
      ok: true,
      warnings,
    };
  } catch (error) {
    await saveFileCleanup(filePath);
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return {
        errors: { number: "This certificate number is already used." },
        ok: false,
      };
    }
    return {
      errors: { root: "Could not issue the certificate. Try again." },
      ok: false,
    };
  }
};

const saveFileCleanup = async (filePath: string): Promise<void> => {
  try {
    await deleteStoredFile(filePath);
  } catch {
    return;
  }
};

export type CertificateReprintResult =
  | { certificate: { fileUrl: string; id: string; number: string }; ok: true }
  | { errors: Partial<Record<"root", string>>; ok: false };

export const reprintCertificate = async (input: {
  id: string;
}): Promise<CertificateReprintResult> => {
  await requireActivePermission("academic:manage-curriculum");
  const id = input.id?.trim() ?? "";
  if (!id) {
    return { errors: { root: "Missing certificate id." }, ok: false };
  }
  const row = await prisma.transferCertificate.findUnique({ where: { id } });
  if (!row || !row.filePath) {
    return {
      errors: { root: "This certificate no longer exists." },
      ok: false,
    };
  }
  try {
    await readStoredFile(row.filePath);
  } catch {
    return {
      errors: { root: "The stored copy is missing. Contact support." },
      ok: false,
    };
  }
  return {
    certificate: {
      fileUrl: `/api/files/${row.filePath}`,
      id: row.id,
      number: row.number,
    },
    ok: true,
  };
};
