import { z } from "zod";

import {
  APPROVAL_ACTIONS,
  findIncompatibleRoleCombo,
  roleNames,
  type RoleName,
} from "./auth/permissions";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const isValidCalendarDate = (value: string): boolean => {
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
};

const toTodayKeyUTC = (): string => new Date().toISOString().slice(0, 10);

const isTodayOrFutureDate = (value: string): boolean =>
  datePattern.test(value) && value >= toTodayKeyUTC();

const emailFormatSchema = z.email();

const isEmailFormat = (value: string): boolean =>
  emailFormatSchema.safeParse(value).success;

const checkOptionalEmail = (
  data: { email?: string | null | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (
    data.email !== undefined &&
    data.email !== null &&
    data.email.trim() !== "" &&
    !isEmailFormat(data.email.trim().toLowerCase())
  ) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a valid email address",
      path: ["email"],
    });
  }
};

const normalizedEmail = (message: string) =>
  z
    .string()
    .trim()
    .transform((value) => value.toLowerCase())
    .pipe(z.email({ error: message }));

const fullNameField = z
  .string()
  .trim()
  .min(1, { error: "Enter a name" })
  .max(100, { error: "Name is too long" });

const firstNameField = z
  .string()
  .trim()
  .min(1, { error: "Enter a first name" })
  .max(50, { error: "First name is too long" });

const lastNameField = z
  .string()
  .trim()
  .min(1, { error: "Enter a last name" })
  .max(50, { error: "Last name is too long" });

const usernameField = z
  .string()
  .trim()
  .min(3, { error: "Username must be at least 3 characters" })
  .max(30, { error: "Username is too long" })
  .regex(/^[A-Za-z0-9_.]+$/, {
    error: "Username can only use letters, numbers, dots and underscores",
  })
  .transform((value) => value.toLowerCase());

const addressField = z
  .string()
  .trim()
  .min(1, { error: "Enter an address" })
  .max(200, { error: "Address is too long" });

const strongPassword = z
  .string()
  .min(12, { error: "Password must be at least 12 characters" })
  .max(128, { error: "Password is too long" })
  .regex(/[A-Z]/, { error: "Password must include an uppercase letter" })
  .regex(/[a-z]/, { error: "Password must include a lowercase letter" })
  .regex(/[0-9]/, { error: "Password must include a number" })
  .regex(/[^A-Za-z0-9]/, { error: "Password must include a symbol" });

export const assignableRoleNames = [
  "administrator",
  "principal",
  "vice_principal",
  "teacher",
  "student",
  "parent",
  "accountant",
  "office_staff",
  "librarian",
] as const;

const roleSelection = z.union(
  [
    z.enum(assignableRoleNames, { error: "Pick a valid role" }),
    z
      .array(z.enum(assignableRoleNames, { error: "Pick valid roles" }))
      .min(1, { error: "Pick at least one role" })
      .max(9, { error: "Too many roles" })
      .refine((roles) => new Set(roles).size === roles.length, {
        error: "Duplicate roles are not allowed",
      }),
  ],
  { error: "Pick valid roles" },
);

const checkRoleCombo = (
  role: RoleName | readonly RoleName[],
  ctx: z.RefinementCtx,
): void => {
  const roles = Array.isArray(role) ? role : [role];
  const problem = findIncompatibleRoleCombo(roles);
  if (problem) {
    ctx.addIssue({ code: "custom", message: problem, path: ["role"] });
  }
};

const phoneDigits = (value: string): string => value.replace(/\D/g, "");

const digitsInRange = (value: string, min: number, max: number): boolean => {
  const count = phoneDigits(value).length;
  return count >= min && count <= max;
};

const checkSourceNotTarget = (
  source: string,
  target: string,
  ctx: z.RefinementCtx,
  path: string,
): void => {
  if (source === target) {
    ctx.addIssue({
      code: "custom",
      message: "Source and target years must differ.",
      path: [path],
    });
  }
};

const hasTwoDecimalPlaces = (value: number): boolean =>
  Math.round(value * 100) / 100 === value;

const decimalSchema = (field: string, mode: "positive" | "nonNegative") => {
  const base = z
    .number({ error: `Enter ${field}` })
    .finite({ error: `Enter ${field}` });
  const bounded =
    mode === "positive" ?
      base.positive({ error: `${field} must be positive` })
    : base.min(0, { error: `${field} cannot be negative` });
  return bounded
    .max(100000, { error: `${field} is too large` })
    .refine(hasTwoDecimalPlaces, {
      error: `${field} allows at most 2 decimals`,
      path: [],
    });
};

const marksDecimal = (field: string) => decimalSchema(field, "positive");

const scoreDecimal = (field: string) => decimalSchema(field, "nonNegative");

export const signinSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, { error: "Enter your email or username" }),
  password: z.string().min(1, { error: "Enter your password" }),
  rememberMe: z.boolean(),
});

export type signinType = z.infer<typeof signinSchema>;

export const forgotPasswordSchema = z.object({
  email: z.email({ error: "Enter a valid email address" }),
});

export type forgotPasswordType = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    newPassword: z
      .string()
      .min(8, { error: "Password must be at least 8 characters" })
      .max(128, { error: "Password is too long" }),
    confirmPassword: z.string(),
  })
  .superRefine((data, ctx) => {
    if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match",
      });
    }
  });

export type resetPasswordType = z.infer<typeof resetPasswordSchema>;

export const createUserSchema = z
  .object({
    email: normalizedEmail("Enter a valid email address"),
    name: fullNameField,
    password: strongPassword,
    role: roleSelection,
    username: usernameField,
  })
  .superRefine((data, ctx) => {
    checkRoleCombo(data.role, ctx);
  });

export type createUserType = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  email: normalizedEmail("Enter a valid email address"),
  id: z.string().min(1, { error: "Missing user id" }),
  name: fullNameField,
  username: usernameField,
});

export type updateUserType = z.infer<typeof updateUserSchema>;

export const setRoleSchema = z
  .object({
    id: z.string().min(1, { error: "Missing user id" }),
    role: roleSelection,
  })
  .superRefine((data, ctx) => {
    checkRoleCombo(data.role, ctx);
  });

export type setRoleType = z.infer<typeof setRoleSchema>;

export const setPasswordSchema = z.object({
  id: z.string().min(1, { error: "Missing user id" }),
  password: strongPassword,
});

export type setPasswordType = z.infer<typeof setPasswordSchema>;

export const banUserSchema = z
  .object({
    banExpires: z.string().trim().optional(),
    banReason: z
      .string()
      .trim()
      .min(1, { error: "Enter a reason" })
      .max(500, { error: "Reason is too long" }),
    id: z.string().min(1, { error: "Missing user id" }),
  })
  .superRefine((data, ctx) => {
    const raw = data.banExpires?.trim() ?? "";
    if (raw === "") {
      return;
    }
    if (!datePattern.test(raw) || !isValidCalendarDate(raw)) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a valid date",
        path: ["banExpires"],
      });
      return;
    }
    if (!isTodayOrFutureDate(raw)) {
      ctx.addIssue({
        code: "custom",
        message: "Pick today or a future date",
        path: ["banExpires"],
      });
    }
  });

export type banUserType = z.infer<typeof banUserSchema>;

export const unbanUserSchema = z.object({
  id: z.string().min(1, { error: "Missing user id" }),
});

export type unbanUserType = z.infer<typeof unbanUserSchema>;

export const revokeSessionSchema = z.object({
  sessionId: z.string().min(1, { error: "Missing session" }),
});

export type revokeSessionType = z.infer<typeof revokeSessionSchema>;

export const revokeAllUserSessionsSchema = z.object({
  userId: z.string().min(1, { error: "Missing user" }),
});

export type revokeAllUserSessionsType = z.infer<
  typeof revokeAllUserSessionsSchema
>;

export const schoolSettingsSchema = z
  .object({
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}\/\d{4}$/, {
        error: "Use format YYYY/YYYY like 2026/2027",
      }),
    address: z.string().trim().max(200, { error: "Address is too long" }),
    email: normalizedEmail("Enter a valid email address"),
    motto: z.string().trim().max(150, { error: "Motto is too long" }),
    phone: z
      .string()
      .trim()
      .transform((value) => {
        const collapsed = value.replace(/\s+/g, " ").trim();
        if (collapsed === "") {
          return collapsed;
        }
        if (collapsed.startsWith("+")) {
          return collapsed;
        }
        const digits = collapsed.replace(/\D/g, "");
        if (/^[6-9]\d{9}$/.test(digits)) {
          return `+91 ${digits}`;
        }
        if (/^91[6-9]\d{9}$/.test(digits)) {
          return `+91 ${digits.slice(2)}`;
        }
        return collapsed;
      })
      .pipe(
        z
          .string()
          .min(7, { error: "Enter a valid phone number" })
          .max(20, { error: "Phone number is too long" })
          .regex(/^\+\d[\d\s\-.()]*$/, {
            error: "Use international format like +91 9876543210",
          })
          .refine((value) => digitsInRange(value, 7, 15), {
            error: "Enter a valid phone number",
          }),
      ),
    schoolName: z
      .string()
      .trim()
      .min(1, { error: "Enter the school name" })
      .max(100, { error: "School name is too long" }),
  })
  .superRefine((data, ctx) => {
    const parts = data.academicYear.split("/");
    const start = Number(parts[0]);
    const end = Number(parts[1]);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      end !== start + 1
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Second year must be one more than first year",
        path: ["academicYear"],
      });
    }
  });

export type schoolSettingsType = z.infer<typeof schoolSettingsSchema>;

export const roleSlugSchema = z.enum(roleNames, {
  error: "Pick a valid role",
});

export const grantRoleSchema = z.object({
  id: z.string().min(1, { error: "Missing user id" }),
  role: roleSlugSchema,
});

export type grantRoleType = z.infer<typeof grantRoleSchema>;

export const revokeRoleSchema = z.object({
  id: z.string().min(1, { error: "Missing user id" }),
  role: roleSlugSchema,
});

export type revokeRoleType = z.infer<typeof revokeRoleSchema>;

export const switchActiveRoleSchema = z.object({
  role: roleSlugSchema,
});

export type switchActiveRoleType = z.infer<typeof switchActiveRoleSchema>;

export const academicYearStatusNames = [
  "UPCOMING",
  "CURRENT",
  "CLOSED",
] as const;

export const academicYearSchema = z.object({
  endDate: z.string().trim().min(1, { error: "Pick an end date" }),
  name: z
    .string()
    .trim()
    .min(1, { error: "Enter a year name" })
    .max(40, { error: "Year name is too long" })
    .refine((value) => !value.includes("/"), {
      error: "Year name cannot contain slashes",
    }),
  startDate: z.string().trim().min(1, { error: "Pick a start date" }),
  status: z.enum(academicYearStatusNames, { error: "Pick a valid status" }),
});

export type academicYearType = z.infer<typeof academicYearSchema>;

export const workingDayTypeNames = [
  "HOLIDAY",
  "EXAM_BREAK",
  "WORKING_SATURDAY",
] as const;

export const workingDaySchema = z.object({
  date: z.string().trim().min(1, { error: "Pick a date" }),
  note: z.string().trim().max(200, { error: "Note is too long" }).optional(),
  type: z.enum(workingDayTypeNames, { error: "Pick a valid day type" }),
  yearId: z.string().min(1, { error: "Missing academic year" }),
});

export type workingDayType = z.infer<typeof workingDaySchema>;

export const cloneYearSchema = z
  .object({
    sourceYearId: z.string().min(1, { error: "Pick a source year" }),
    targetYearId: z.string().min(1, { error: "Pick a target year" }),
  })
  .superRefine((data, ctx) => {
    checkSourceNotTarget(
      data.sourceYearId,
      data.targetYearId,
      ctx,
      "targetYearId",
    );
  });

export type cloneYearType = z.infer<typeof cloneYearSchema>;

export const approvalActionNames = APPROVAL_ACTIONS;

export const approvalStatusNames = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "APPLIED",
  "FAILED",
  "EXPIRED",
] as const;

export const approvalDecisionSchema = z.object({
  id: z.string().min(1, { error: "Missing approval id" }),
  decision: z.enum(["APPROVE", "REJECT"], { error: "Pick a decision" }),
  reason: z
    .string()
    .trim()
    .max(500, { error: "Reason is too long" })
    .optional(),
});

export type approvalDecisionType = z.infer<typeof approvalDecisionSchema>;

export const approvalResubmitSchema = z.object({
  id: z.string().min(1, { error: "Missing approval id" }),
});

export type approvalResubmitType = z.infer<typeof approvalResubmitSchema>;

export const classBandNames = [
  "PRE_PRIMARY",
  "PRIMARY",
  "MIDDLE",
  "SECONDARY",
  "SENIOR_SECONDARY",
] as const;

const bandForOrder = (order: number): string | null => {
  if (order >= 1 && order <= 3) return "PRE_PRIMARY";
  if (order >= 4 && order <= 8) return "PRIMARY";
  if (order >= 9 && order <= 11) return "MIDDLE";
  if (order >= 12 && order <= 13) return "SECONDARY";
  if (order >= 14 && order <= 15) return "SENIOR_SECONDARY";
  return null;
};

export const schoolClassSchema = z
  .object({
    band: z.enum(classBandNames, { error: "Pick a valid band" }),
    id: z.string().min(1, { error: "Missing class id" }).optional(),
    isActive: z.boolean(),
    name: z
      .string()
      .trim()
      .min(1, { error: "Enter a class name" })
      .max(40, { error: "Class name is too long" }),
    order: z
      .number()
      .int({ error: "Order must be a whole number" })
      .min(1)
      .max(15),
  })
  .superRefine((data, ctx) => {
    const expected = bandForOrder(data.order);
    if (!expected) {
      ctx.addIssue({
        code: "custom",
        message: "Order must be 1 to 15",
        path: ["order"],
      });
      return;
    }
    if (data.band !== expected) {
      ctx.addIssue({
        code: "custom",
        message: `Order ${data.order} must use band ${expected}`,
        path: ["band"],
      });
    }
  });

export type schoolClassType = z.infer<typeof schoolClassSchema>;

export const sectionSchema = z.object({
  capacity: z
    .number()
    .int({ error: "Capacity must be a whole number" })
    .min(1, { error: "Capacity must be at least 1" })
    .max(200, { error: "Capacity is too large" }),
  classId: z.string().min(1, { error: "Pick a class" }),
  classTeacherId: z.string().min(1, { error: "Pick a class teacher" }),
  id: z.string().min(1, { error: "Missing section id" }).optional(),
  name: z
    .string()
    .trim()
    .min(1, { error: "Enter a section name" })
    .max(20, { error: "Section name is too long" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type sectionType = z.infer<typeof sectionSchema>;

export const subjectSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, { error: "Enter a subject code" })
    .max(20, { error: "Code is too long" })
    .regex(/^[A-Za-z0-9-]+$/, {
      error: "Code can use letters, numbers and dashes",
    })
    .transform((value) => value.toUpperCase()),
  id: z.string().min(1, { error: "Missing subject id" }).optional(),
  name: z
    .string()
    .trim()
    .min(1, { error: "Enter a subject name" })
    .max(80, { error: "Name is too long" }),
});

export type subjectType = z.infer<typeof subjectSchema>;

export const classSubjectSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  isOptional: z.boolean(),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
});

export type classSubjectType = z.infer<typeof classSubjectSchema>;

export const streamSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  id: z.string().min(1, { error: "Missing stream id" }).optional(),
  name: z
    .string()
    .trim()
    .min(1, { error: "Enter a stream name" })
    .max(40, { error: "Stream name is too long" }),
});

export type streamType = z.infer<typeof streamSchema>;

export const streamSubjectSchema = z.object({
  streamId: z.string().min(1, { error: "Pick a stream" }),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
});

export type streamSubjectType = z.infer<typeof streamSubjectSchema>;

export const phoneSchema = z
  .string()
  .trim()
  .min(7, { error: "Enter a valid phone number" })
  .max(20, { error: "Phone number is too long" })
  .refine(
    (value) => digitsInRange(value, 10, 15) && /^\+?[0-9\s\-.()]+$/.test(value),
    { error: "Enter 10 to 15 digits with optional + prefix" },
  );

export type phoneType = z.infer<typeof phoneSchema>;

export const genderNames = ["MALE", "FEMALE", "OTHER"] as const;

export const guardianRelationNames = [
  "FATHER",
  "MOTHER",
  "GUARDIAN",
  "SIBLING",
  "GRANDPARENT",
  "OTHER",
] as const;

export const studentAdmissionStatusNames = [
  "PENDING",
  "ACTIVE",
  "INACTIVE",
] as const;

const optionalEmail = z
  .string()
  .trim()
  .max(100, { error: "Email is too long" })
  .nullable()
  .optional();

const optionalId = z.string().trim().max(100).nullable().optional();

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const studentCoreFields = {
  address: addressField,
  classId: z.string().min(1, { error: "Pick a class" }),
  dob: z.string().trim().min(1, { error: "Pick a date of birth" }),
  firstName: firstNameField,
  gender: z.enum(genderNames, { error: "Pick a valid gender" }),
  lastName: lastNameField,
  photoPath: optionalText(255),
  previousSchool: optionalText(120),
  sectionId: optionalId,
  yearId: z.string().min(1, { error: "Pick an academic year" }),
};

const checkStudentDetails = (
  data: { dob: string; photoPath?: string | null | undefined },
  ctx: z.RefinementCtx,
): void => {
  if (!datePattern.test(data.dob) || !isValidCalendarDate(data.dob)) {
    ctx.addIssue({
      code: "custom",
      message: "Pick a valid date of birth",
      path: ["dob"],
    });
    return;
  }
  const dob = new Date(`${data.dob}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (dob >= today) {
    ctx.addIssue({
      code: "custom",
      message: "Date of birth must be in the past",
      path: ["dob"],
    });
    return;
  }
  const age =
    (today.getTime() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
  if (age < 2 || age > 30) {
    ctx.addIssue({
      code: "custom",
      message: "Age must be between 2 and 30 years",
      path: ["dob"],
    });
  }
  const photo = (data.photoPath ?? "").trim();
  if (photo !== "") {
    if (
      photo.includes("..") ||
      photo.startsWith("/") ||
      photo.length > 255 ||
      !/^[A-Za-z0-9._\-/]+$/.test(photo)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Photo path is not valid",
        path: ["photoPath"],
      });
    } else {
      const lower = photo.toLowerCase();
      const allowed = [".png", ".jpg", ".jpeg", ".webp", ".pdf"];
      if (!allowed.some((ext) => lower.endsWith(ext))) {
        ctx.addIssue({
          code: "custom",
          message: "Photo must be an image or PDF",
          path: ["photoPath"],
        });
      }
    }
  }
};

const guardianCoreFields = {
  address: addressField,
  email: optionalEmail,
  name: fullNameField,
  phone: phoneSchema,
  relation: z.enum(guardianRelationNames, {
    error: "Pick a valid relation",
  }),
  relationNote: optionalText(100),
};

const checkGuardianDetails = (
  data: {
    email?: string | null | undefined;
    relation: string;
    relationNote?: string | null | undefined;
  },
  ctx: z.RefinementCtx,
): void => {
  checkOptionalEmail(data, ctx);
  const note = (data.relationNote ?? "").trim();
  if (data.relation === "OTHER" && note === "") {
    ctx.addIssue({
      code: "custom",
      message: "Add a note for relation other",
      path: ["relationNote"],
    });
  }
};

export const staffSchema = z
  .object({
    address: addressField,
    designation: z
      .string()
      .trim()
      .min(1, { error: "Enter a designation" })
      .max(80, { error: "Designation is too long" }),
    email: optionalEmail,
    employeeId: z
      .string()
      .trim()
      .min(1, { error: "Enter an employee ID" })
      .max(20, { error: "Employee ID is too long" })
      .regex(/^[A-Za-z0-9-]+$/, {
        error: "Employee ID can use letters, numbers and dashes",
      }),
    firstName: firstNameField,
    id: z.string().min(1, { error: "Missing staff id" }).optional(),
    isActive: z.boolean(),
    joiningDate: z.string().trim().min(1, { error: "Pick a joining date" }),
    lastName: lastNameField,
    phone: phoneSchema,
    userId: optionalId,
    wardNote: optionalText(500),
    wardStudentId: optionalId,
  })
  .superRefine((data, ctx) => {
    checkOptionalEmail(data, ctx);
    if (
      !datePattern.test(data.joiningDate) ||
      !isValidCalendarDate(data.joiningDate)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a valid date",
        path: ["joiningDate"],
      });
      return;
    }
    const joining = new Date(`${data.joiningDate}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (joining > today) {
      ctx.addIssue({
        code: "custom",
        message: "Joining date cannot be in the future",
        path: ["joiningDate"],
      });
    }
  });

export type staffType = z.infer<typeof staffSchema>;

export const guardianSchema = z
  .object({
    ...guardianCoreFields,
    id: z.string().min(1, { error: "Missing guardian id" }).optional(),
    userId: optionalId,
  })
  .superRefine((data, ctx) => {
    checkGuardianDetails(data, ctx);
  });

export type guardianType = z.infer<typeof guardianSchema>;

export const studentSchema = z
  .object({
    ...studentCoreFields,
    admissionStatus: z
      .enum(studentAdmissionStatusNames, {
        error: "Pick a valid status",
      })
      .optional(),
    id: z.string().min(1, { error: "Missing student id" }).optional(),
    userId: optionalId,
  })
  .superRefine((data, ctx) => {
    checkStudentDetails(data, ctx);
  });

export type studentType = z.infer<typeof studentSchema>;

export const documentTypeNames = [
  "BIRTH_CERTIFICATE",
  "MEDICAL",
  "PHOTO",
  "TRANSFER_CERTIFICATE",
  "CLASS_ITEM",
] as const;

export const documentStatusNames = [
  "PENDING",
  "COLLECTED",
  "VERIFIED",
] as const;

export const guardianLinkSchema = z.object({
  canViewFees: z.boolean().optional(),
  guardianId: z.string().min(1, { error: "Pick a guardian" }),
  id: z.string().min(1, { error: "Missing link id" }).optional(),
  isPrimary: z.boolean(),
  studentId: z.string().min(1, { error: "Pick a student" }),
});

export type guardianLinkType = z.infer<typeof guardianLinkSchema>;

export const documentChecklistSchema = z
  .object({
    docType: z.enum(documentTypeNames, { error: "Pick a valid document" }),
    id: z.string().min(1, { error: "Missing checklist id" }).optional(),
    label: z.string().trim().max(80).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    status: z.enum(documentStatusNames, { error: "Pick a valid status" }),
    studentId: z.string().min(1, { error: "Pick a student" }),
  })
  .superRefine((data, ctx) => {
    const label = (data.label ?? "").trim();
    if (data.docType === "CLASS_ITEM" && label === "") {
      ctx.addIssue({
        code: "custom",
        message: "Add a label for this class item",
        path: ["label"],
      });
    }
  });

export type documentChecklistType = z.infer<typeof documentChecklistSchema>;

export const admissionStudentSchema = z
  .object({
    ...studentCoreFields,
  })
  .superRefine((data, ctx) => {
    checkStudentDetails(data, ctx);
  });

export const admissionGuardianSchema = z
  .object({
    ...guardianCoreFields,
  })
  .superRefine((data, ctx) => {
    checkGuardianDetails(data, ctx);
  });

export const admissionSubmitSchema = z.object({
  guardian: admissionGuardianSchema,
  student: admissionStudentSchema,
});

export type admissionSubmitType = z.infer<typeof admissionSubmitSchema>;

export type ChecklistProgress = {
  collected: number;
  pending: number;
  percentReady: number;
  percentVerified: number;
  total: number;
  verified: number;
};

export const getChecklistProgress = (
  items: readonly { status: string }[],
): ChecklistProgress => {
  const total = items.length;
  let pending = 0;
  let collected = 0;
  let verified = 0;
  for (const item of items) {
    if (item.status === "VERIFIED") verified += 1;
    else if (item.status === "COLLECTED") collected += 1;
    else pending += 1;
  }
  return {
    collected,
    pending,
    percentReady:
      total > 0 ? Math.round(((collected + verified) * 100) / total) : 0,
    percentVerified: total > 0 ? Math.round((verified * 100) / total) : 0,
    total,
    verified,
  };
};

export const CLASS_LOGIN_MIN_ORDER = 9;

export const isEligibleForStudentLogin = (order: number): boolean =>
  order >= CLASS_LOGIN_MIN_ORDER;

export const enrollmentStatusNames = [
  "ENROLLED",
  "PROMOTED",
  "REPEATED",
  "TRANSFERRED",
  "WITHDRAWN",
  "GRADUATED",
] as const;

export const SENIOR_SECONDARY_MIN_ORDER = 14;

export const isSeniorSecondaryOrder = (order: number): boolean =>
  order >= SENIOR_SECONDARY_MIN_ORDER;

export const enrollmentSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  id: z.string().min(1, { error: "Missing enrollment id" }).optional(),
  rollNo: z
    .string()
    .trim()
    .min(1, { error: "Enter a roll number" })
    .max(20, { error: "Roll number is too long" })
    .regex(/^[A-Za-z0-9-]+$/, {
      error: "Roll number can use letters, numbers and dashes",
    }),
  sectionId: z.string().min(1, { error: "Select a section" }),
  status: z.enum(enrollmentStatusNames, { error: "Pick a valid status" }),
  streamId: z.string().trim().max(100).nullable().optional(),
  studentId: z.string().min(1, { error: "Pick a student" }),
  subjectPickIds: z
    .array(z.string().min(1, { error: "Pick valid subjects" }))
    .max(12, { error: "Too many subject picks" })
    .optional(),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type enrollmentType = z.infer<typeof enrollmentSchema>;

export const promotionRunStatusNames = [
  "STAGED",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "APPLIED",
  "FAILED",
] as const;

export const promotionDecisionKindNames = [
  "PROMOTE",
  "REPEAT",
  "DETAIN",
  "GRADUATED",
] as const;

export const promotionRunSchema = z
  .object({
    classId: z.string().min(1, { error: "Pick a class" }),
    fromYearId: z.string().min(1, { error: "Pick a source year" }),
    toYearId: z.string().min(1, { error: "Pick a target year" }),
  })
  .superRefine((data, ctx) => {
    checkSourceNotTarget(data.fromYearId, data.toYearId, ctx, "toYearId");
  });

export type promotionRunType = z.infer<typeof promotionRunSchema>;

export const promotionDecisionUpdateSchema = z
  .object({
    decision: z.enum(promotionDecisionKindNames, {
      error: "Pick a valid decision",
    }),
    id: z.string().min(1, { error: "Missing decision id" }),
    reason: z.string().trim().max(500).nullable().optional(),
    streamId: z.string().trim().max(100).nullable().optional(),
    toClassId: z.string().trim().max(100).nullable().optional(),
    toRoll: z
      .string()
      .trim()
      .max(20)
      .nullable()
      .optional()
      .refine(
        (value) => {
          const trimmed = (value ?? "").trim();
          return trimmed === "" || /^[A-Za-z0-9-]+$/.test(trimmed);
        },
        { error: "Roll number can use letters, numbers and dashes" },
      ),
    toSectionId: z.string().trim().max(100).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const targetClass = (data.toClassId ?? "").trim();
    const targetSection = (data.toSectionId ?? "").trim();
    const targetRoll = (data.toRoll ?? "").trim();
    const reason = (data.reason ?? "").trim();
    if (data.decision === "GRADUATED") {
      if (targetClass !== "" || targetSection !== "" || targetRoll !== "") {
        ctx.addIssue({
          code: "custom",
          message: "Graduation needs no target class or roll.",
          path: ["toClassId"],
        });
      }
      return;
    }
    if (targetClass === "") {
      ctx.addIssue({
        code: "custom",
        message: "Pick a target class.",
        path: ["toClassId"],
      });
    }
    if (targetSection === "") {
      ctx.addIssue({
        code: "custom",
        message: "Pick a target section.",
        path: ["toSectionId"],
      });
    }
    if (targetRoll === "") {
      ctx.addIssue({
        code: "custom",
        message: "Enter a target roll number.",
        path: ["toRoll"],
      });
    }
    if (
      (data.decision === "REPEAT" || data.decision === "DETAIN") &&
      reason === ""
    ) {
      ctx.addIssue({
        code: "custom",
        message: "A reason is required to hold back.",
        path: ["reason"],
      });
    }
  });

export type promotionDecisionUpdateType = z.infer<
  typeof promotionDecisionUpdateSchema
>;

export const promotionRunRequestSchema = z.object({
  runId: z.string().min(1, { error: "Missing promotion run" }),
});

export type promotionRunRequestType = z.infer<typeof promotionRunRequestSchema>;

export const transferRequestSchema = z.object({
  enrollmentId: z.string().min(1, { error: "Missing enrollment" }),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  targetSectionId: z.string().min(1, { error: "Pick a target section" }),
});

export type transferRequestType = z.infer<typeof transferRequestSchema>;

export const withdrawalRequestSchema = z.object({
  enrollmentId: z.string().min(1, { error: "Missing enrollment" }),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
});

export type withdrawalRequestType = z.infer<typeof withdrawalRequestSchema>;

export const teacherAssignmentSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  id: z.string().min(1, { error: "Missing assignment id" }).optional(),
  isActive: z.boolean(),
  sectionId: z.string().trim().max(100).nullable().optional(),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
  teacherId: z.string().min(1, { error: "Pick a teacher" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type teacherAssignmentType = z.infer<typeof teacherAssignmentSchema>;

export const attendanceStatusNames = [
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
] as const;

export const attendanceExceptionStatusNames = [
  "PENDING",
  "APPROVED",
  "REJECTED",
] as const;

export const attendanceRowSchema = z
  .object({
    note: z.string().trim().max(500).nullable().optional(),
    status: z.enum(attendanceStatusNames, { error: "Pick a valid status" }),
    studentId: z.string().min(1, { error: "Pick a student" }),
  })
  .superRefine((data, ctx) => {
    if (data.status === "EXCUSED" && (data.note ?? "").trim() === "") {
      ctx.addIssue({
        code: "custom",
        message: "Add a note for excused absence",
        path: ["note"],
      });
    }
  });

export type attendanceRowType = z.infer<typeof attendanceRowSchema>;

export const attendanceMarkSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  date: z.string().trim().min(1, { error: "Pick a date" }),
  rows: z
    .array(attendanceRowSchema)
    .min(1, { error: "Add at least one student" })
    .max(300, { error: "Too many rows" }),
  sectionId: z.string().min(1, { error: "Select a section" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type attendanceMarkType = z.infer<typeof attendanceMarkSchema>;

export const attendanceExceptionSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  denominator: z
    .number()
    .int({ error: "Denominator must be a whole number" })
    .min(1, { error: "Denominator must be at least 1" })
    .max(366, { error: "Denominator is too large" }),
  examTerm: z
    .string()
    .trim()
    .min(1, { error: "Enter an exam term" })
    .max(80, { error: "Exam term is too long" }),
  rateHundredths: z
    .number()
    .int({ error: "Rate must be a whole number" })
    .min(0, { error: "Rate cannot be negative" })
    .max(10000, { error: "Rate is too large" }),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  studentId: z.string().min(1, { error: "Pick a student" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type attendanceExceptionType = z.infer<typeof attendanceExceptionSchema>;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

export const timetableSlotSchema = z
  .object({
    classId: z.string().min(1, { error: "Pick a class" }),
    dayOfWeek: z
      .number()
      .int({ error: "Day must be a whole number" })
      .min(1, { error: "Day must be Monday to Friday" })
      .max(5, { error: "Day must be Monday to Friday" }),
    endTime: z.string().trim().min(1, { error: "Enter an end time" }),
    id: z.string().min(1, { error: "Missing slot id" }).optional(),
    periodNo: z
      .number()
      .int({ error: "Period must be a whole number" })
      .min(1, { error: "Period must be at least 1" })
      .max(8, { error: "Period is at most 8" }),
    sectionId: z.string().min(1, { error: "Select a section" }),
    startTime: z.string().trim().min(1, { error: "Enter a start time" }),
    subjectId: z.string().min(1, { error: "Pick a subject" }),
    teacherId: z.string().min(1, { error: "Pick a teacher" }),
    yearId: z.string().min(1, { error: "Pick an academic year" }),
  })
  .superRefine((data, ctx) => {
    if (!timePattern.test(data.startTime)) {
      ctx.addIssue({
        code: "custom",
        message: "Start time uses HH MM like 09:00",
        path: ["startTime"],
      });
    }
    if (!timePattern.test(data.endTime)) {
      ctx.addIssue({
        code: "custom",
        message: "End time uses HH MM like 09:45",
        path: ["endTime"],
      });
    }
    if (timePattern.test(data.startTime) && timePattern.test(data.endTime)) {
      if (data.endTime <= data.startTime) {
        ctx.addIssue({
          code: "custom",
          message: "End time must be after start time",
          path: ["endTime"],
        });
      }
    }
  });

export type timetableSlotType = z.infer<typeof timetableSlotSchema>;

export const substitutionSchema = z.object({
  coverTeacherId: z.string().min(1, { error: "Pick a cover teacher" }),
  date: z.string().trim().min(1, { error: "Pick a date" }),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  slotId: z.string().min(1, { error: "Pick a slot" }),
});

export type substitutionType = z.infer<typeof substitutionSchema>;

export const disciplineCategoryNames = [
  "LATE",
  "MISCONDUCT",
  "BULLYING",
  "CHEATING",
  "VANDALISM",
  "ABSENTEEISM",
  "OTHER",
] as const;

export const disciplineStatusNames = ["OPEN", "CLOSED"] as const;

export const disciplineSchema = z
  .object({
    actionTaken: z.string().trim().max(500).nullable().optional(),
    category: z.enum(disciplineCategoryNames, {
      error: "Pick a valid category",
    }),
    categoryNote: z.string().trim().max(100).nullable().optional(),
    date: z.string().trim().min(1, { error: "Pick a date" }),
    description: z
      .string()
      .trim()
      .min(1, { error: "Enter a description" })
      .max(1000, { error: "Description is too long" }),
    id: z.string().min(1, { error: "Missing incident id" }).optional(),
    status: z.enum(disciplineStatusNames, { error: "Pick a valid status" }),
    studentId: z.string().min(1, { error: "Pick a student" }),
    yearId: z.string().min(1, { error: "Pick an academic year" }),
  })
  .superRefine((data, ctx) => {
    const note = (data.categoryNote ?? "").trim();
    if (data.category === "OTHER" && note === "") {
      ctx.addIssue({
        code: "custom",
        message: "Add a note for category other",
        path: ["categoryNote"],
      });
    }
    if (data.status === "CLOSED" && (data.actionTaken ?? "").trim() === "") {
      ctx.addIssue({
        code: "custom",
        message: "Action taken is required to close",
        path: ["actionTaken"],
      });
    }
  });

export type disciplineType = z.infer<typeof disciplineSchema>;

export const staffAttendanceStatusNames = [
  "PRESENT",
  "LEAVE",
  "ON_DUTY",
] as const;

export const staffAttendanceSchema = z.object({
  date: z.string().trim().min(1, { error: "Pick a date" }),
  leaveRequestId: z.string().trim().max(100).nullable().optional(),
  staffId: z.string().min(1, { error: "Pick a staff member" }),
  status: z.enum(staffAttendanceStatusNames, { error: "Pick a valid status" }),
});

export type staffAttendanceType = z.infer<typeof staffAttendanceSchema>;

export const leaveTargetNames = ["STAFF", "STUDENT"] as const;

export const leaveStatusNames = ["PENDING", "APPROVED", "REJECTED"] as const;

export const leaveRequestSchema = z
  .object({
    endDate: z.string().trim().min(1, { error: "Pick an end date" }),
    reason: z
      .string()
      .trim()
      .min(1, { error: "Enter a reason" })
      .max(500, { error: "Reason is too long" }),
    staffId: z.string().trim().max(100).nullable().optional(),
    startDate: z.string().trim().min(1, { error: "Pick a start date" }),
    studentId: z.string().trim().max(100).nullable().optional(),
    target: z.enum(leaveTargetNames, { error: "Pick a valid target" }),
  })
  .superRefine((data, ctx) => {
    if (data.target === "STAFF" && !(data.staffId ?? "").trim()) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a staff member",
        path: ["staffId"],
      });
    }
    if (data.target === "STUDENT" && !(data.studentId ?? "").trim()) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a student",
        path: ["studentId"],
      });
    }
    if (data.startDate > data.endDate) {
      ctx.addIssue({
        code: "custom",
        message: "End date is before start date",
        path: ["endDate"],
      });
    }
  });

export type leaveRequestType = z.infer<typeof leaveRequestSchema>;

export const assignmentStatusNames = ["DRAFT", "PUBLISHED", "CLOSED"] as const;

export const submissionStatusNames = [
  "PENDING",
  "SUBMITTED",
  "GRADED",
] as const;

export const assignmentSchema = z
  .object({
    classId: z.string().min(1, { error: "Pick a class" }),
    dueDate: z.string().trim().max(20).nullable().optional(),
    id: z.string().min(1, { error: "Missing assignment id" }).optional(),
    instructions: z.string().trim().max(2000).nullable().optional(),
    sectionId: z.string().trim().max(100).nullable().optional(),
    status: z.enum(assignmentStatusNames, { error: "Pick a valid status" }),
    subjectId: z.string().min(1, { error: "Pick a subject" }),
    title: z
      .string()
      .trim()
      .min(1, { error: "Enter a title" })
      .max(120, { error: "Title is too long" }),
    yearId: z.string().min(1, { error: "Pick an academic year" }),
  })
  .superRefine((data, ctx) => {
    const raw = (data.dueDate ?? "").trim();
    if (data.status === "PUBLISHED" || data.status === "CLOSED") {
      if (raw === "") {
        ctx.addIssue({
          code: "custom",
          message: "Due date is required to publish",
          path: ["dueDate"],
        });
        return;
      }
    }
    if (raw !== "" && (!datePattern.test(raw) || !isValidCalendarDate(raw))) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a valid due date",
        path: ["dueDate"],
      });
    }
  });

export type assignmentType = z.infer<typeof assignmentSchema>;

export const assignmentSubmitSchema = z.object({
  assignmentId: z.string().min(1, { error: "Missing assignment" }),
  filePath: z.string().trim().max(255).nullable().optional(),
  text: z.string().trim().max(2000).nullable().optional(),
});

export type assignmentSubmitType = z.infer<typeof assignmentSubmitSchema>;

export const assignmentGradeSchema = z.object({
  feedback: z.string().trim().max(1000).nullable().optional(),
  gradeLabel: z.string().trim().max(20).nullable().optional(),
  submissionId: z.string().min(1, { error: "Missing submission" }),
});

export type assignmentGradeType = z.infer<typeof assignmentGradeSchema>;

export const curriculumSourceNames = ["SCHOOL_DEFINED", "CBSE_LOCKED"] as const;

export const SYSTEM_CURRICULUM_FLOOR = 4;

export const MIN_CURRICULUM_MINIMUM = 4;

export const MAX_CURRICULUM_MINIMUM = 30;

export const isLockedClassOrder = (order: number): boolean => order >= 12;

export const curriculumUnitSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  id: z.string().min(1, { error: "Missing unit id" }).optional(),
  objectives: z.string().trim().max(2000).nullable().optional(),
  order: z
    .number()
    .int({ error: "Order must be a whole number" })
    .min(1, { error: "Order must be at least 1" })
    .max(200, { error: "Order is too large" })
    .optional(),
  streamId: z.string().trim().max(100).nullable().optional(),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
  title: z
    .string()
    .trim()
    .min(1, { error: "Enter a title" })
    .max(120, { error: "Title is too long" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type curriculumUnitType = z.infer<typeof curriculumUnitSchema>;

export const curriculumMinimumSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  minUnits: z
    .number()
    .int({ error: "Minimum must be a whole number" })
    .min(MIN_CURRICULUM_MINIMUM, {
      error: `Minimum is at least ${MIN_CURRICULUM_MINIMUM}`,
    })
    .max(MAX_CURRICULUM_MINIMUM, {
      error: `Minimum is at most ${MAX_CURRICULUM_MINIMUM}`,
    }),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type curriculumMinimumType = z.infer<typeof curriculumMinimumSchema>;

export const curriculumReorderSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  streamId: z.string().trim().max(100).nullable().optional(),
  subjectId: z.string().min(1, { error: "Pick a subject" }),
  unitIds: z
    .array(z.string().min(1, { error: "Pick valid units" }))
    .min(1, { error: "Add at least one unit" })
    .max(200, { error: "Too many units" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type curriculumReorderType = z.infer<typeof curriculumReorderSchema>;

export const curriculumLockedEditRequestSchema = z.object({
  objectives: z.string().trim().max(2000).nullable().optional(),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  title: z
    .string()
    .trim()
    .min(1, { error: "Enter a title" })
    .max(120, { error: "Title is too long" }),
  unitId: z.string().min(1, { error: "Missing unit" }),
});

export type curriculumLockedEditRequestType = z.infer<
  typeof curriculumLockedEditRequestSchema
>;

export const examNameNames = [
  "UNIT_TEST",
  "HALF_YEARLY",
  "ANNUAL",
  "BOARD_PRELIM",
] as const;

export const examStatusNames = [
  "DRAFT",
  "SCHEDULED",
  "PUBLISHED",
  "LOCKED",
  "FINALIZED",
] as const;

export const componentKindNames = ["THEORY", "PRACTICAL", "INTERNAL"] as const;

export const EXAM_STATUS_ORDER: Record<string, number> = {
  DRAFT: 0,
  SCHEDULED: 1,
  PUBLISHED: 2,
  LOCKED: 3,
  FINALIZED: 4,
};

export const examNameLabels: Record<string, string> = {
  UNIT_TEST: "Unit test",
  HALF_YEARLY: "Half yearly",
  ANNUAL: "Annual",
  BOARD_PRELIM: "Board prelim",
};

export const toMarksHundredths = (value: number): number =>
  Math.round(value * 100);

export const formatHundredths = (value: number): string => {
  const text = (value / 100).toFixed(2);
  return text.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
};

export const examSchema = z
  .object({
    classId: z.string().trim().max(100).nullable().optional(),
    endDate: z
      .string()
      .trim()
      .regex(datePattern, { error: "Use YYYY-MM-DD" })
      .refine(isValidCalendarDate, { error: "Enter a valid end date" }),
    name: z.enum(examNameNames, { error: "Pick a valid exam" }),
    startDate: z
      .string()
      .trim()
      .regex(datePattern, { error: "Use YYYY-MM-DD" })
      .refine(isValidCalendarDate, { error: "Enter a valid start date" }),
    streamId: z.string().trim().max(100).nullable().optional(),
    yearId: z.string().min(1, { error: "Pick an academic year" }),
  })
  .superRefine((data, ctx) => {
    if (data.startDate > data.endDate) {
      ctx.addIssue({
        code: "custom",
        message: "Start date must be on or before end date",
        path: ["endDate"],
      });
    }
  });

export type examType = z.infer<typeof examSchema>;

export const examPaperSchema = z
  .object({
    classId: z.string().min(1, { error: "Pick a class" }),
    date: z
      .string()
      .trim()
      .regex(datePattern, { error: "Use YYYY-MM-DD" })
      .refine(isValidCalendarDate, { error: "Enter a valid date" }),
    durationMin: z
      .number({ error: "Enter duration" })
      .int({ error: "Duration must be whole minutes" })
      .min(1, { error: "Duration must be at least 1 minute" })
      .max(600, { error: "Duration is too large" }),
    examId: z.string().min(1, { error: "Missing exam" }),
    maxMarks: marksDecimal("Max marks"),
    passMarks: scoreDecimal("Pass marks"),
    subjectId: z.string().min(1, { error: "Pick a subject" }),
  })
  .superRefine((data, ctx) => {
    if (data.passMarks >= data.maxMarks) {
      ctx.addIssue({
        code: "custom",
        message: "Pass marks must be less than max marks",
        path: ["passMarks"],
      });
    }
  });

export type examPaperType = z.infer<typeof examPaperSchema>;

export const paperComponentSchema = z
  .object({
    kind: z.enum(componentKindNames, { error: "Pick a valid component" }),
    maxMarks: marksDecimal("Max marks"),
    passMarks: scoreDecimal("Pass marks"),
  })
  .superRefine((data, ctx) => {
    if (data.passMarks >= data.maxMarks) {
      ctx.addIssue({
        code: "custom",
        message: "Pass must be less than max",
        path: ["passMarks"],
      });
    }
  });

export type paperComponentType = z.infer<typeof paperComponentSchema>;

export const paperComponentsSchema = z.object({
  components: z
    .array(paperComponentSchema)
    .max(3, { error: "At most 3 components" }),
  paperId: z.string().min(1, { error: "Missing paper" }),
});

export type paperComponentsType = z.infer<typeof paperComponentsSchema>;

export const examTransitionSchema = z.object({
  examId: z.string().min(1, { error: "Missing exam" }),
  target: z.enum(examStatusNames, { error: "Pick a valid status" }),
});

export type examTransitionType = z.infer<typeof examTransitionSchema>;

export const markStateNames = ["SCORED", "ABSENT", "EXEMPT"] as const;

export const markStatusNames = ["DRAFT", "SUBMITTED", "APPROVED"] as const;

export const markRowSchema = z
  .object({
    internalMarks: scoreDecimal("Internal marks").nullable().optional(),
    practicalMarks: scoreDecimal("Practical marks").nullable().optional(),
    state: z.enum(markStateNames, { error: "Pick a valid state" }),
    studentId: z.string().min(1, { error: "Missing student" }),
    theoryMarks: scoreDecimal("Theory marks").nullable().optional(),
    totalMarks: scoreDecimal("Total marks").nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.state !== "SCORED") {
      const hasValue =
        data.theoryMarks != null ||
        data.practicalMarks != null ||
        data.internalMarks != null ||
        data.totalMarks != null;
      if (hasValue) {
        ctx.addIssue({
          code: "custom",
          message: "Absent or exempt rows store no scores",
          path: ["totalMarks"],
        });
      }
    }
  });

export type markRowType = z.infer<typeof markRowSchema>;

export const marksEntrySchema = z.object({
  paperId: z.string().min(1, { error: "Missing paper" }),
  rows: z
    .array(markRowSchema)
    .min(1, { error: "Add at least one row" })
    .max(300, { error: "Too many rows" }),
});

export type marksEntryType = z.infer<typeof marksEntrySchema>;

export const noticeTypeNames = [
  "ADMISSION",
  "APPROVAL",
  "FEE_RECEIPT",
  "EXAM_UPDATE",
  "MEETING",
  "GENERAL",
] as const;

export const importKindNames = [
  "GUARDIAN",
  "STUDENT",
  "STAFF",
  "ENROLLMENT",
] as const;

export const importStatusNames = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "APPLIED",
  "FAILED",
] as const;

export const delegationScopeNames = [...APPROVAL_ACTIONS, "*"] as const;

export const delegationSchema = z
  .object({
    endAt: z.string().trim().min(1, { error: "Pick an end date" }),
    id: z.string().min(1, { error: "Missing delegation id" }).optional(),
    reason: z.string().trim().max(500).nullable().optional(),
    scope: z.enum(delegationScopeNames, { error: "Pick a valid scope" }),
    startAt: z.string().trim().min(1, { error: "Pick a start date" }),
    toId: z.string().min(1, { error: "Pick a delegate" }),
  })
  .superRefine((data, ctx) => {
    const startValid =
      datePattern.test(data.startAt) && isValidCalendarDate(data.startAt);
    const endValid =
      datePattern.test(data.endAt) && isValidCalendarDate(data.endAt);
    if (!startValid) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a valid start date",
        path: ["startAt"],
      });
    }
    if (!endValid) {
      ctx.addIssue({
        code: "custom",
        message: "Pick a valid end date",
        path: ["endAt"],
      });
    }
    if (!startValid || !endValid) return;
    if (data.startAt > data.endAt) {
      ctx.addIssue({
        code: "custom",
        message: "End date is before start date",
        path: ["endAt"],
      });
    }
  });

export type delegationType = z.infer<typeof delegationSchema>;

export const meetingSchema = z.object({
  agenda: z.string().trim().max(2000).nullable().optional(),
  attendeeIds: z.array(z.string().trim().min(1)).max(200).optional(),
  id: z.string().min(1, { error: "Missing meeting id" }).optional(),
  inviteNote: z.string().trim().max(2000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  minutes: z.string().trim().max(5000).nullable().optional(),
  scheduledAt: z.string().trim().min(1, { error: "Pick a date and time" }),
  title: z
    .string()
    .trim()
    .min(1, { error: "Enter a title" })
    .max(120, { error: "Title is too long" }),
});

export type meetingType = z.infer<typeof meetingSchema>;

export const meetingAttendeeSchema = z.object({
  meetingId: z.string().min(1, { error: "Missing meeting" }),
  present: z.boolean().nullable(),
  userId: z.string().min(1, { error: "Pick a user" }),
});

export type meetingAttendeeType = z.infer<typeof meetingAttendeeSchema>;

export const meetingBulkAttendanceSchema = z.object({
  marks: z
    .array(
      z.object({
        present: z.boolean().nullable(),
        userId: z.string().min(1, { error: "Pick a user" }),
      }),
    )
    .max(500),
  meetingId: z.string().min(1, { error: "Missing meeting" }),
});

export type meetingBulkAttendanceType = z.infer<
  typeof meetingBulkAttendanceSchema
>;

export const meetingUserSearchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  role: z.string().trim().max(50).optional(),
});

export type meetingUserSearchType = z.infer<typeof meetingUserSearchSchema>;

export const noticeSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, { error: "Enter a body" })
    .max(5000, { error: "Body is too long" }),
  classId: z.string().trim().max(100).nullable().optional(),
  id: z.string().min(1, { error: "Missing notice id" }).optional(),
  title: z
    .string()
    .trim()
    .min(1, { error: "Enter a title" })
    .max(120, { error: "Title is too long" }),
  type: z.enum(noticeTypeNames, { error: "Pick a valid type" }),
  yearId: z.string().trim().max(100).nullable().optional(),
});

export type noticeType = z.infer<typeof noticeSchema>;

export const certificateIssueSchema = z.object({
  number: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .optional()
    .refine(
      (value) => {
        const trimmed = (value ?? "").trim();
        return trimmed === "" || /^[A-Za-z0-9/-]+$/.test(trimmed);
      },
      { error: "Number can use letters, numbers, slash and dash" },
    ),
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  studentId: z.string().min(1, { error: "Pick a student" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type certificateIssueType = z.infer<typeof certificateIssueSchema>;

export const importBatchRequestSchema = z.object({
  filename: z
    .string()
    .trim()
    .min(1, { error: "Missing filename" })
    .max(120, { error: "Filename is too long" }),
  kind: z.enum(importKindNames, { error: "Pick a valid kind" }),
});

export type importBatchRequestType = z.infer<typeof importBatchRequestSchema>;

export const importDecideSchema = z.object({
  id: z.string().min(1, { error: "Missing batch id" }),
  reason: z.string().trim().max(500).nullable().optional(),
});

export type importDecideType = z.infer<typeof importDecideSchema>;

export const reportFinalizeSchema = z.object({
  classId: z.string().min(1, { error: "Pick a class" }),
  examId: z.string().min(1, { error: "Pick an exam" }),
  remarks: z.string().trim().max(1000).nullable().optional(),
  sectionId: z.string().min(1, { error: "Select a section" }),
  studentId: z.string().min(1, { error: "Pick a student" }),
  yearId: z.string().min(1, { error: "Pick an academic year" }),
});

export type reportFinalizeType = z.infer<typeof reportFinalizeSchema>;

export const reportCorrectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, { error: "Enter a reason" })
    .max(500, { error: "Reason is too long" }),
  remarks: z.string().trim().max(1000).nullable().optional(),
  reportId: z.string().min(1, { error: "Missing report" }),
});

export type reportCorrectType = z.infer<typeof reportCorrectSchema>;
