import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import ReportsDataTable from "@/components/Academics/ReportsDataTable";
import { dashboardRoute, getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import { can, resolveRolePath } from "@/lib/auth/permissions";
import { CLASS_LOGIN_MIN_ORDER, formatHundredths } from "@/lib/zodSchema";
import { getFreshRoleContext, requireSession } from "@/server/guards";
import { firstParam, parseListPage } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Reports",
};

const PAGE_SIZE = 10;

const sortKeys = ["createdAt", "version"] as const;

type SortKey = (typeof sortKeys)[number];

type SearchParams = {
  classId?: string | string[] | undefined;
  dir?: string | string[] | undefined;
  examId?: string | string[] | undefined;
  page?: string | string[] | undefined;
  search?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  yearId?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const isSortKey = (value: string): value is SortKey =>
  (sortKeys as readonly string[]).includes(value);

const ReportsPage = async ({ searchParams }: PageProps) => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  if (active === "administrator") {
    redirect(dashboardRoute(resolveRolePath(session.user.role)));
  }
  const raw = await searchParams;
  const yearId = firstParam(raw.yearId).trim().slice(0, 100);
  const classId = firstParam(raw.classId).trim().slice(0, 100);
  const examId = firstParam(raw.examId).trim().slice(0, 100);
  const search = firstParam(raw.search).trim().slice(0, 100);
  const sortParam = firstParam(raw.sort);
  const sort: SortKey = isSortKey(sortParam) ? sortParam : "createdAt";
  const dir = firstParam(raw.dir) === "asc" ? "asc" : "desc";

  const canFinalize = !!active && can(active, "academic:finalize-reports");
  const canViewAll =
    canFinalize || (!!active && can(active, "academic:view-reports"));

  const where: Record<string, unknown> = {};
  if (yearId !== "") where.yearId = yearId;
  if (classId !== "") where.classId = classId;
  if (examId !== "") where.examId = examId;
  if (search !== "") {
    where.OR = [
      { student: { firstName: { contains: search } } },
      { student: { lastName: { contains: search } } },
      { student: { admissionNo: { contains: search } } },
    ];
  }

  if (!canViewAll) {
    const teacherLinks = await prisma.teacherAssignment.findMany({
      select: { classId: true, sectionId: true, yearId: true },
      where: { isActive: true, teacherId: session.user.id },
    });
    const guardian = await prisma.guardian.findFirst({
      include: { studentLinks: { select: { studentId: true } } },
      where: { userId: session.user.id },
    });
    const ownStudent = await prisma.studentProfile.findFirst({
      select: { class: { select: { order: true } }, id: true },
      where: { userId: session.user.id },
    });
    const linkedIds = new Set<string>();
    for (const link of guardian?.studentLinks ?? [])
      linkedIds.add(link.studentId);
    const teacherPairs = teacherLinks.map((row) => ({
      classId: row.classId,
      sectionId: row.sectionId,
      yearId: row.yearId,
    }));
    const staff = await prisma.staffProfile.findFirst({
      select: { wardStudentId: true },
      where: { userId: session.user.id },
    });
    let wardClass: {
      classId: string;
      sectionId: string;
      yearId: string;
    } | null = null;
    if (staff?.wardStudentId) {
      const ward = await prisma.studentProfile.findFirst({
        select: { classId: true, sectionId: true, yearId: true },
        where: { id: staff.wardStudentId },
      });
      if (ward?.sectionId) {
        wardClass = {
          classId: ward.classId,
          sectionId: ward.sectionId,
          yearId: ward.yearId,
        };
      }
    }
    const orClauses: Record<string, unknown>[] = [];
    if (linkedIds.size > 0)
      orClauses.push({ studentId: { in: [...linkedIds] } });
    if (ownStudent && ownStudent.class.order >= CLASS_LOGIN_MIN_ORDER) {
      orClauses.push({ studentId: ownStudent.id });
    }
    for (const pair of teacherPairs) {
      if (
        wardClass &&
        wardClass.classId === pair.classId &&
        wardClass.sectionId === (pair.sectionId ?? wardClass.sectionId) &&
        wardClass.yearId === pair.yearId
      ) {
        continue;
      }
      if (pair.sectionId) {
        orClauses.push({
          classId: pair.classId,
          sectionId: pair.sectionId,
          yearId: pair.yearId,
        });
      } else {
        orClauses.push({ classId: pair.classId, yearId: pair.yearId });
      }
    }
    if (orClauses.length === 0) {
      where.id = "__none__";
    } else if (orClauses.length === 1) {
      Object.assign(where, orClauses[0]);
    } else {
      (where as { AND?: unknown[] }).AND = [{ OR: orClauses }];
    }
  }

  const total = await prisma.reportCard.count({ where });
  const { page, totalPages } = parseListPage(raw, total, PAGE_SIZE);

  const reports = await prisma.reportCard.findMany({
    include: {
      class: { select: { name: true } },
      exam: { select: { name: true } },
      section: { select: { name: true } },
      student: {
        select: { admissionNo: true, firstName: true, lastName: true },
      },
      year: { select: { name: true } },
    },
    orderBy: [{ [sort]: dir }, { id: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    where,
  });

  const rows = reports.map((report) => ({
    admissionNo: report.student.admissionNo,
    attendanceRate: `${formatHundredths(report.attendanceRate)}%`,
    className: report.class.name,
    createdAt: report.createdAt.toISOString(),
    examName: report.exam.name,
    filePath: report.filePath ?? "",
    id: report.id,
    isLatest: report.isLatest,
    promotion: report.promotionDecision ?? "Pending",
    requested: report.createdAt.toISOString().slice(0, 10),
    sectionName: report.section.name,
    studentName: `${report.student.firstName} ${report.student.lastName}`,
    version: report.version,
    yearName: report.year.name,
  }));

  const [years, classes, exams, sections, students] = await Promise.all([
    prisma.academicYear.findMany({
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true },
      take: 50,
    }),
    prisma.schoolClass.findMany({
      orderBy: [{ order: "asc" }],
      select: { id: true, name: true },
      take: 50,
    }),
    prisma.exam.findMany({
      orderBy: [{ createdAt: "desc" }],
      select: { id: true, name: true, yearId: true },
      take: 100,
      where: yearId !== "" ? { yearId } : undefined,
    }),
    prisma.section.findMany({
      orderBy: [{ name: "asc" }],
      select: { classId: true, id: true, name: true, yearId: true },
      take: 100,
      where: {
        ...(yearId !== "" ? { yearId } : {}),
        ...(classId !== "" ? { classId } : {}),
      },
    }),
    prisma.studentProfile.findMany({
      orderBy: [{ firstName: "asc" }],
      select: {
        admissionNo: true,
        classId: true,
        firstName: true,
        id: true,
        lastName: true,
        sectionId: true,
        yearId: true,
      },
      take: 100,
      where: {
        ...(yearId !== "" ? { yearId } : {}),
        ...(classId !== "" ? { classId } : {}),
      },
    }),
  ]);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Reports")} />
      <PageHeader
        subtitle="Versioned snapshots with remarks, attendance, and promotion"
        title="Reports"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="reports-year">Year</FieldLabel>
          <NativeSelect
            defaultValue={yearId}
            id="reports-year"
            name="yearId">
            <NativeSelectOption value="">All years</NativeSelectOption>
            {years.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="reports-class">Class</FieldLabel>
          <NativeSelect
            defaultValue={classId}
            id="reports-class"
            name="classId">
            <NativeSelectOption value="">All classes</NativeSelectOption>
            {classes.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="reports-exam">Exam</FieldLabel>
          <NativeSelect
            defaultValue={examId}
            id="reports-exam"
            name="examId">
            <NativeSelectOption value="">All exams</NativeSelectOption>
            {exams.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:flex-1">
          <FieldLabel htmlFor="reports-search">Search</FieldLabel>
          <Input
            autoComplete="off"
            defaultValue={search}
            id="reports-search"
            name="search"
            placeholder="Student name or admission number"
            type="search"
          />
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      <ReportsDataTable
        canFinalize={canFinalize}
        classes={classes}
        dir={dir}
        exams={exams}
        page={page}
        rows={rows}
        sections={sections}
        sort={sort}
        students={students.map((row) => ({
          admissionNo: row.admissionNo,
          classId: row.classId,
          id: row.id,
          name: `${row.firstName} ${row.lastName}`,
          sectionId: row.sectionId,
          yearId: row.yearId,
        }))}
        total={total}
        totalPages={totalPages}
        years={years}
      />
    </div>
  );
};

export default ReportsPage;
