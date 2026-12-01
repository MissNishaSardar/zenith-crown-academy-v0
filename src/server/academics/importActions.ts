"use server";

import prisma from "@/lib/dbClient/prisma";
import { can } from "@/lib/auth/permissions";
import {
  enrollmentSchema,
  guardianSchema,
  importBatchRequestSchema,
  importDecideSchema,
  importKindNames,
  staffSchema,
  type importDecideType,
} from "@/lib/zodSchema";
import { deleteStoredFile, saveFile } from "@/lib/storage/storage";
import { logAudit } from "@/server/audit";
import {
  ForbiddenError,
  getFreshRoleContext,
  requireSession,
} from "@/server/guards";

const MAX_ROWS = 500;

type RowError = { message: string; row: number };

type DryRunOk = {
  batch: {
    errorCount: number;
    id: string;
    kind: string;
    rowCount: number;
    validCount: number;
  };
  errors: RowError[];
  ok: true;
};

type DryRunFail = {
  errors: Partial<Record<"file" | "kind" | "root", string>>;
  ok: false;
};

const toRowErrors = (issues: { message: string }[]): string =>
  issues.map((issue) => issue.message).join(" ");

const splitCsvLine = (line: string): string[] => {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      out.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  out.push(current.trim());
  return out;
};

const parseCsv = (
  text: string,
): { headers: string[]; rows: Record<string, string>[] } => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length < 2) {
    throw new Error("CSV needs a header row plus at least one data row.");
  }
  const headers = splitCsvLine(lines[0] ?? "").map((header) => header.trim());
  const rows = (lines.slice(1) ?? []).map((line) => {
    const cells = splitCsvLine(line);
    const record: Record<string, string> = {};
    for (let index = 0; index < headers.length; index += 1) {
      record[headers[index] ?? `col${index}`] = (cells[index] ?? "").trim();
    }
    return record;
  });
  return { headers, rows };
};

const requireImportRunner = async () => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const allowed =
    active !== null &&
    (active === "office_staff" ||
      can(active, "academic:manage-curriculum") ||
      can(active, "system:manage"));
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
        reason: "import-run-denied",
      },
      before: null,
      entity: "import-batch",
      entityId: null,
    });
    throw new ForbiddenError("academic:manage-curriculum");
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

const requireImportDecider = async () => {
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
        reason: "import-decide-denied",
        required: "principal",
      },
      before: null,
      entity: "import-batch",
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

const readBatchFile = async (batchId: string): Promise<string> => {
  const batch = await prisma.importBatch.findUnique({
    where: { id: batchId },
  });
  const errors = (batch?.errors ?? {}) as Record<string, unknown>;
  const filePath =
    typeof errors["filePath"] === "string" ? errors["filePath"] : null;
  if (!filePath) {
    throw new Error("Stored file for this batch is missing.");
  }
  const { readStoredFile } = await import("@/lib/storage/storage");
  const bytes = await readStoredFile(filePath);
  return Buffer.from(bytes).toString("utf-8");
};

const validateRows = async (
  kind: string,
  rows: Record<string, string>[],
): Promise<RowError[]> => {
  const failures: RowError[] = [];
  const classNames = [
    ...new Set(rows.map((row) => row["className"] ?? "").filter(Boolean)),
  ];
  const yearNames = [
    ...new Set(rows.map((row) => row["yearName"] ?? "").filter(Boolean)),
  ];
  const [allClasses, allYears] =
    kind === "STUDENT" || kind === "ENROLLMENT" ?
      await Promise.all([
        classNames.length > 0 ?
          prisma.schoolClass.findMany({ where: { name: { in: classNames } } })
        : [],
        yearNames.length > 0 ?
          prisma.academicYear.findMany({ where: { name: { in: yearNames } } })
        : [],
      ])
    : [[], []];
  const classByName = new Map(allClasses.map((row) => [row.name, row]));
  const yearByName = new Map(allYears.map((row) => [row.name, row]));
  const guardianPhones =
    kind === "STUDENT" ?
      [
        ...new Set(
          rows
            .map((row) => (row["guardianPhone"] ?? "").trim())
            .filter(Boolean),
        ),
      ]
    : [];
  const guardians =
    guardianPhones.length > 0 ?
      await prisma.guardian.findMany({
        where: { phone: { in: guardianPhones } },
      })
    : [];
  const guardianByPhone = new Map(guardians.map((row) => [row.phone, row]));
  const employeeIds =
    kind === "STAFF" ?
      [...new Set(rows.map((row) => row["employeeId"] ?? "").filter(Boolean))]
    : [];
  const existingStaff =
    employeeIds.length > 0 ?
      await prisma.staffProfile.findMany({
        select: { employeeId: true },
        where: { employeeId: { in: employeeIds } },
      })
    : [];
  const takenEmployeeIds = new Set(existingStaff.map((row) => row.employeeId));
  const seenEmployeeIds = new Set<string>();
  const admissionNos =
    kind === "ENROLLMENT" ?
      [...new Set(rows.map((row) => row["admissionNo"] ?? "").filter(Boolean))]
    : [];
  const existingStudents =
    admissionNos.length > 0 ?
      await prisma.studentProfile.findMany({
        select: { admissionNo: true, id: true },
        where: { admissionNo: { in: admissionNos } },
      })
    : [];
  const studentByAdmission = new Map(
    existingStudents.map((row) => [row.admissionNo, row]),
  );
  const sectionNames =
    kind === "ENROLLMENT" ?
      [...new Set(rows.map((row) => row["sectionName"] ?? "").filter(Boolean))]
    : [];
  const sections =
    kind === "ENROLLMENT" && allClasses.length > 0 && allYears.length > 0 ?
      await prisma.section.findMany({
        where: {
          classId: { in: allClasses.map((row) => row.id) },
          name: { in: sectionNames },
          yearId: { in: allYears.map((row) => row.id) },
        },
      })
    : [];
  const sectionByKey = new Map(
    sections.map((row) => [`${row.classId}|${row.yearId}|${row.name}`, row]),
  );
  for (let index = 0; index < rows.length; index += 1) {
    const rowNumber = index + 2;
    const row = rows[index] ?? {};
    try {
      if (kind === "GUARDIAN") {
        const parsed = guardianSchema.safeParse({
          address: row["address"] ?? "",
          email: row["email"]?.trim() ? row["email"] : null,
          name: row["name"] ?? "",
          phone: row["phone"] ?? "",
          relation: (row["relation"] ?? "GUARDIAN").toUpperCase(),
          relationNote: row["relationNote"]?.trim() || null,
        });
        if (!parsed.success) {
          throw new Error(toRowErrors(parsed.error.issues));
        }
      } else if (kind === "STAFF") {
        const parsed = staffSchema.safeParse({
          address: row["address"] ?? "",
          designation: row["designation"] ?? "",
          email: row["email"]?.trim() ? row["email"] : null,
          employeeId: row["employeeId"] ?? "",
          firstName: row["firstName"] ?? "",
          isActive: true,
          joiningDate: row["joiningDate"] ?? "",
          lastName: row["lastName"] ?? "",
          phone: row["phone"] ?? "",
        });
        if (!parsed.success) {
          throw new Error(toRowErrors(parsed.error.issues));
        }
        if (takenEmployeeIds.has(parsed.data.employeeId)) {
          throw new Error("Employee ID already exists.");
        }
        if (seenEmployeeIds.has(parsed.data.employeeId)) {
          throw new Error("Employee ID is duplicated in this file.");
        }
        seenEmployeeIds.add(parsed.data.employeeId);
      } else if (kind === "STUDENT") {
        const classRow = classByName.get(row["className"] ?? "");
        const yearRow = yearByName.get(row["yearName"] ?? "");
        if (!classRow || !classRow.isActive) {
          throw new Error("Class name is not valid.");
        }
        if (!yearRow || yearRow.status === "CLOSED") {
          throw new Error("Year name is not valid or closed.");
        }
        const guardianPhone = (row["guardianPhone"] ?? "").trim();
        if (!guardianPhone) {
          throw new Error("Guardian phone is required for linking.");
        }
        const guardian = guardianByPhone.get(guardianPhone);
        if (!guardian) {
          throw new Error("Guardian phone not found. Import guardians first.");
        }
        const gender = (row["gender"] ?? "OTHER").toUpperCase();
        if (!["MALE", "FEMALE", "OTHER"].includes(gender)) {
          throw new Error("Gender must be MALE, FEMALE, or OTHER.");
        }
      } else if (kind === "ENROLLMENT") {
        const student = studentByAdmission.get(row["admissionNo"] ?? "");
        const yearRow = yearByName.get(row["yearName"] ?? "");
        const classRow = classByName.get(row["className"] ?? "");
        if (!student) {
          throw new Error("Admission number not found.");
        }
        if (!yearRow || !classRow) {
          throw new Error("Year or class name is not valid.");
        }
        const section =
          classRow && yearRow ?
            sectionByKey.get(
              `${classRow.id}|${yearRow.id}|${row["sectionName"] ?? ""}`,
            )
          : undefined;
        if (!section) {
          throw new Error("Section does not belong to the class year.");
        }
        const parsed = enrollmentSchema.safeParse({
          classId: classRow.id,
          rollNo: row["rollNo"] ?? "",
          sectionId: section.id,
          status: (row["status"] ?? "ENROLLED").toUpperCase(),
          studentId: student.id,
          yearId: yearRow.id,
        });
        if (!parsed.success) {
          throw new Error(toRowErrors(parsed.error.issues));
        }
      } else {
        throw new Error("Unknown import kind.");
      }
    } catch (error) {
      failures.push({
        message:
          error instanceof Error ? error.message.slice(0, 200) : "Invalid row.",
        row: rowNumber,
      });
    }
  }
  return failures;
};

export const dryRunImportBatch = async (
  formData: FormData,
): Promise<DryRunOk | DryRunFail> => {
  const { actor, session } = await requireImportRunner();
  const kindRaw = String(formData.get("kind") ?? "").trim();
  const file = formData.get("file");
  const parsedKind = importBatchRequestSchema.safeParse({
    filename: file instanceof File ? file.name : "",
    kind: kindRaw,
  });
  if (
    !parsedKind.success ||
    !(importKindNames as readonly string[]).includes(kindRaw)
  ) {
    return { errors: { kind: "Pick a valid kind." }, ok: false };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { errors: { file: "Attach a CSV file." }, ok: false };
  }
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return { errors: { file: "Use a .csv file." }, ok: false };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { errors: { file: "File is too large. Limit is 5 MB." }, ok: false };
  }
  let text = "";
  try {
    text = Buffer.from(await file.arrayBuffer()).toString("utf-8");
  } catch {
    return { errors: { file: "Could not read this file." }, ok: false };
  }
  let parsed: { headers: string[]; rows: Record<string, string>[] };
  try {
    parsed = parseCsv(text);
  } catch (error) {
    return {
      errors: {
        root: error instanceof Error ? error.message : "Could not parse CSV.",
      },
      ok: false,
    };
  }
  if (parsed.rows.length > MAX_ROWS) {
    return {
      errors: { root: `At most ${MAX_ROWS} rows per batch.` },
      ok: false,
    };
  }
  const failures = await validateRows(kindRaw, parsed.rows);
  let filePath = "";
  try {
    const bytes = Buffer.from(text, "utf-8");
    filePath = await saveFile({
      bytes,
      filename: file.name || "import.csv",
      folder: "imports",
    });
  } catch (error) {
    return {
      errors: {
        file: error instanceof Error ? error.message : "Could not save file.",
      },
      ok: false,
    };
  }
  const row = await prisma.importBatch.create({
    data: {
      errorCount: failures.length,
      errors: { filePath, rowErrors: failures },
      filename: file.name.slice(0, 120),
      kind: kindRaw as never,
      requestedBy: session.user.id,
      rowCount: parsed.rows.length,
      status: "PENDING",
      successCount: parsed.rows.length - failures.length,
    },
  });
  await logAudit({
    action: "import-dry-run",
    actor,
    after: {
      errorCount: failures.length,
      kind: kindRaw,
      rowCount: parsed.rows.length,
      status: "PENDING",
    },
    before: null,
    entity: "import-batch",
    entityId: row.id,
  });
  return {
    batch: {
      errorCount: failures.length,
      id: row.id,
      kind: kindRaw,
      rowCount: parsed.rows.length,
      validCount: parsed.rows.length - failures.length,
    },
    errors: failures,
    ok: true,
  };
};

export const approveImportBatch = async (input: importDecideType) => {
  const parsed = importDecideSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: { root: "Missing batch id." }, ok: false as const };
  }
  const { actor, session } = await requireImportDecider();
  const batch = await prisma.importBatch.findUnique({
    where: { id: parsed.data.id },
  });
  if (!batch) {
    return {
      errors: { root: "This batch no longer exists." },
      ok: false as const,
    };
  }
  if (batch.status !== "PENDING") {
    return {
      errors: { root: "Only pending batches approve." },
      ok: false as const,
    };
  }
  await prisma.importBatch.update({
    data: {
      decidedAt: new Date(),
      decidedBy: session.user.id,
      status: "APPROVED",
    },
    where: { id: batch.id },
  });
  await logAudit({
    action: "import-approve",
    actor,
    after: { kind: batch.kind, status: "APPROVED" },
    before: { kind: batch.kind, status: batch.status },
    entity: "import-batch",
    entityId: batch.id,
  });
  return { ok: true as const };
};

export const rejectImportBatch = async (input: importDecideType) => {
  const parsed = importDecideSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: { root: "Missing batch id." }, ok: false as const };
  }
  const reason = (parsed.data.reason ?? "").trim();
  if (!reason) {
    return {
      errors: { reason: "A reason is required to reject." },
      ok: false as const,
    };
  }
  const { actor, session } = await requireImportDecider();
  const batch = await prisma.importBatch.findUnique({
    where: { id: parsed.data.id },
  });
  if (!batch) {
    return {
      errors: { root: "This batch no longer exists." },
      ok: false as const,
    };
  }
  if (batch.status !== "PENDING") {
    return {
      errors: { root: "Only pending batches reject." },
      ok: false as const,
    };
  }
  await prisma.importBatch.update({
    data: {
      decidedAt: new Date(),
      decidedBy: session.user.id,
      errors: { rejectedReason: reason.slice(0, 500) },
      status: "REJECTED",
    },
    where: { id: batch.id },
  });
  await logAudit({
    action: "import-reject",
    actor,
    after: { kind: batch.kind, status: "REJECTED" },
    before: { kind: batch.kind, status: batch.status },
    entity: "import-batch",
    entityId: batch.id,
  });
  return { ok: true as const };
};

export const applyImportBatch = async (input: { id: string }) => {
  const { actor, session } = await requireImportRunner();
  const batch = await prisma.importBatch.findUnique({
    where: { id: input.id },
  });
  if (!batch) {
    return {
      errors: { root: "This batch no longer exists." },
      ok: false as const,
    };
  }
  if (batch.status !== "APPROVED") {
    return {
      errors: { root: "Principal approval is required before apply." },
      ok: false as const,
    };
  }
  let text = "";
  try {
    text = await readBatchFile(batch.id);
  } catch {
    return {
      errors: { root: "Stored file for this batch is missing." },
      ok: false as const,
    };
  }
  const parsed = parseCsv(text);
  const failures = await validateRows(batch.kind, parsed.rows);
  const failedRows = new Set(failures.map((failure) => failure.row));
  const classNames = [
    ...new Set(
      parsed.rows.map((row) => row["className"] ?? "").filter(Boolean),
    ),
  ];
  const yearNames = [
    ...new Set(parsed.rows.map((row) => row["yearName"] ?? "").filter(Boolean)),
  ];
  const [allClasses, allYears] = await Promise.all([
    classNames.length > 0 ?
      prisma.schoolClass.findMany({ where: { name: { in: classNames } } })
    : [],
    yearNames.length > 0 ?
      prisma.academicYear.findMany({ where: { name: { in: yearNames } } })
    : [],
  ]);
  const classByName = new Map(allClasses.map((row) => [row.name, row]));
  const yearByName = new Map(allYears.map((row) => [row.name, row]));
  const guardianPhones = [
    ...new Set(
      parsed.rows.map((row) => row["guardianPhone"] ?? "").filter(Boolean),
    ),
  ];
  const guardians =
    guardianPhones.length > 0 ?
      await prisma.guardian.findMany({
        where: { phone: { in: guardianPhones } },
      })
    : [];
  const guardianByPhone = new Map(guardians.map((row) => [row.phone, row]));
  const admissionPrefixes = [
    ...new Set([...yearByName.values()].map((row) => row.name.trim())),
  ];
  const seqByPrefix = new Map<string, number>();
  for (const prefix of admissionPrefixes) {
    const existing = await prisma.studentProfile.findMany({
      select: { admissionNo: true },
      where: { admissionNo: { startsWith: prefix } },
    });
    let max = 0;
    for (const row of existing) {
      const tail = row.admissionNo.slice(prefix.length + 1);
      const num = Number.parseInt(tail, 10);
      if (Number.isFinite(num) && num > max) max = num;
    }
    seqByPrefix.set(prefix, max);
  }
  const usedAdmissionNos = new Set<string>();
  const sectionCache = new Map<string, { capacity: number; id: string }>();
  let applied = 0;
  let applyFailed = 0;
  for (let index = 0; index < parsed.rows.length; index += 1) {
    const rowNumber = index + 2;
    if (failedRows.has(rowNumber)) continue;
    const row = parsed.rows[index] ?? {};
    try {
      if (batch.kind === "GUARDIAN") {
        const match = await prisma.guardian.findFirst({
          where: {
            OR: [
              { phone: row["phone"] ?? "" },
              ...(row["email"]?.trim() ? [{ email: row["email"] }] : []),
            ],
          },
        });
        if (!match) {
          await prisma.guardian.create({
            data: {
              address: row["address"] ?? "",
              email: row["email"]?.trim() || null,
              name: row["name"] ?? "",
              phone: row["phone"] ?? "",
              relation: "GUARDIAN",
              userId: null,
            },
          });
        }
      } else if (batch.kind === "STAFF") {
        await prisma.staffProfile.create({
          data: {
            address: row["address"] ?? "",
            designation: row["designation"] ?? "",
            email: row["email"]?.trim() || null,
            employeeId: row["employeeId"] ?? "",
            firstName: row["firstName"] ?? "",
            isActive: true,
            joiningDate: new Date(`${row["joiningDate"] ?? ""}T00:00:00`),
            lastName: row["lastName"] ?? "",
            phone: row["phone"] ?? "",
            userId: null,
          },
        });
      } else if (batch.kind === "STUDENT") {
        const classRow = classByName.get(row["className"] ?? "");
        const yearRow = yearByName.get(row["yearName"] ?? "");
        const guardian = guardianByPhone.get(row["guardianPhone"] ?? "");
        if (!classRow || !yearRow || !guardian) {
          applyFailed += 1;
          continue;
        }
        const prefix = yearRow.name.trim();
        const nextSeq = (seqByPrefix.get(prefix) ?? 0) + 1;
        seqByPrefix.set(prefix, nextSeq);
        let admissionNo = `${prefix}/${String(nextSeq).padStart(3, "0")}`;
        if (usedAdmissionNos.has(admissionNo)) {
          applyFailed += 1;
          continue;
        }
        usedAdmissionNos.add(admissionNo);
        let student = null;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            student = await prisma.studentProfile.create({
              data: {
                address: row["address"] ?? "",
                admissionNo,
                admissionStatus: "ACTIVE",
                classId: classRow.id,
                dob: new Date(`${row["dob"] ?? ""}T00:00:00`),
                firstName: row["firstName"] ?? "",
                gender: (row["gender"] ?? "OTHER").toUpperCase() as never,
                lastName: row["lastName"] ?? "",
                previousSchool: row["previousSchool"]?.trim() || null,
                userId: null,
                yearId: yearRow.id,
              },
            });
            break;
          } catch (error) {
            if (
              error !== null &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "P2002" &&
              attempt < 4
            ) {
              const retrySeq = (seqByPrefix.get(prefix) ?? 0) + 1;
              seqByPrefix.set(prefix, retrySeq);
              admissionNo = `${prefix}/${String(retrySeq).padStart(3, "0")}`;
              usedAdmissionNos.add(admissionNo);
              continue;
            }
            throw error;
          }
        }
        if (!student) {
          applyFailed += 1;
          continue;
        }
        await prisma.studentGuardianLink.create({
          data: {
            canViewFees: true,
            guardianId: guardian.id,
            isPrimary: true,
            studentId: student.id,
          },
        });
      } else if (batch.kind === "ENROLLMENT") {
        const studentAdmission = row["admissionNo"] ?? "";
        const student =
          studentAdmission !== "" ?
            await prisma.studentProfile.findUnique({
              where: { admissionNo: studentAdmission },
            })
          : null;
        const yearRow = yearByName.get(row["yearName"] ?? "");
        const classRow = classByName.get(row["className"] ?? "");
        if (!student || !yearRow || !classRow) {
          applyFailed += 1;
          continue;
        }
        const sectionKey = `${classRow.id}|${yearRow.id}|${row["sectionName"] ?? ""}`;
        let section = sectionCache.get(sectionKey);
        if (!section) {
          const found = await prisma.section.findFirst({
            where: {
              classId: classRow.id,
              name: row["sectionName"] ?? "",
              yearId: yearRow.id,
            },
          });
          if (!found) {
            applyFailed += 1;
            continue;
          }
          section = { capacity: found.capacity, id: found.id };
          sectionCache.set(sectionKey, section);
        }
        const liveCount = await prisma.enrollment.count({
          where: {
            sectionId: section.id,
            status: { in: ["ENROLLED", "PROMOTED", "REPEATED"] },
          },
        });
        if (liveCount >= section.capacity) {
          applyFailed += 1;
          continue;
        }
        await prisma.enrollment.create({
          data: {
            classId: classRow.id,
            rollNo: row["rollNo"] ?? "",
            sectionId: section.id,
            status: "ENROLLED",
            studentId: student.id,
            yearId: yearRow.id,
          },
        });
      }
      applied += 1;
    } catch {
      applyFailed += 1;
      continue;
    }
  }
  const nextStatus = applied > 0 ? "APPLIED" : "FAILED";
  await prisma.importBatch.update({
    data: {
      errorCount: parsed.rows.length - applied,
      status: nextStatus as never,
      successCount: applied,
    },
    where: { id: batch.id },
  });
  await logAudit({
    action: "import-apply",
    actor,
    after: {
      applied,
      failed: applyFailed,
      kind: batch.kind,
      rowCount: parsed.rows.length,
      status: nextStatus,
    },
    before: { kind: batch.kind, status: batch.status },
    entity: "import-batch",
    entityId: batch.id,
  });
  void session;
  return { applied, failed: applyFailed, ok: true as const };
};

export const purgeOldImportFiles = async () => {
  const cutoff = new Date(Date.now() - 30 * 86400000);
  const old = await prisma.importBatch.findMany({
    select: { errors: true, id: true, kind: true },
    where: { createdAt: { lt: cutoff } },
  });
  let purged = 0;
  for (const batch of old) {
    const envelope = (batch.errors ?? {}) as Record<string, unknown>;
    const filePath =
      typeof envelope["filePath"] === "string" ? envelope["filePath"] : null;
    if (!filePath) continue;
    try {
      await deleteStoredFile(filePath);
      purged += 1;
    } catch {
      continue;
    }
  }
  const session = await requireSession();
  await logAudit({
    action: "import-purge",
    actor: { id: session.user.id },
    after: { batches: old.length, purged },
    before: null,
    entity: "import-batch",
    entityId: null,
  });
  return { purged };
};
