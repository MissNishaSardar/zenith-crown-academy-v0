import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import FilterDatePicker from "@/components/Layout/FilterDatePicker";
import PageHeader from "@/components/Layout/PageHeader";
import AttendanceGrid from "@/components/Academics/AttendanceGrid";
import AttendanceExceptionPanel from "@/components/Academics/AttendanceExceptionPanel";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import { resolveCurrentYear } from "@/lib/academicYear";
import { can } from "@/lib/auth/permissions";
import { addDaysUTC, todayKeyUTC, weekdayUTC } from "@/lib/workingDay";
import prisma from "@/lib/dbClient/prisma";
import { getFreshRoleContext, requirePermission } from "@/server/guards";
import { firstParam } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Attendance",
};

type SearchParams = {
  classId?: string | string[] | undefined;
  date?: string | string[] | undefined;
  sectionId?: string | string[] | undefined;
  yearId?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const AttendancePage = async ({ searchParams }: PageProps) => {
  const session = await requirePermission("academic:manage-attendance");
  const { active } = await getFreshRoleContext(session.user.id);
  const canWrite =
    active !== null &&
    can(active, "academic:manage-attendance") &&
    !can(active, "academic:manage-curriculum");
  const canDecide =
    active !== null && can(active, "academic:manage-curriculum");
  const raw = await searchParams;
  const years = await prisma.academicYear.findMany({
    orderBy: [{ name: "asc" }],
    select: {
      endDate: true,
      id: true,
      name: true,
      startDate: true,
      status: true,
    },
  });
  const currentYear = resolveCurrentYear(years) ?? years[0] ?? null;
  const yearParamRaw = firstParam(raw.yearId);
  const yearIds = new Set(years.map((row) => row.id));
  const yearId =
    yearParamRaw === "all" ? "all"
    : yearParamRaw && yearIds.has(yearParamRaw) ? yearParamRaw
    : (currentYear?.id ?? "all");
  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ order: "asc" }],
    select: { id: true, name: true },
  });
  const classId = firstParam(raw.classId) || classes[0]?.id || "all";
  const sections = await prisma.section.findMany({
    orderBy: [{ name: "asc" }],
    select: { classId: true, id: true, name: true, yearId: true },
    where: yearId !== "all" ? { yearId } : undefined,
  });
  const sectionOptions =
    classId !== "all" ?
      sections.filter((section) => section.classId === classId)
    : sections;
  const sectionId = firstParam(raw.sectionId) || sectionOptions[0]?.id || "all";
  const dateRaw = firstParam(raw.date).trim();
  let dateParam = dateRaw;
  let defaultWarning: string | null = null;
  let isWeekendFallback = false;
  if (!dateParam) {
    const today = todayKeyUTC();
    const weekday = weekdayUTC(today);
    if (weekday === 6 && yearId !== "all") {
      const saturday = new Date(`${today}T00:00:00Z`);
      const saturdayWork = await prisma.workingDay.findUnique({
        where: { yearId_date: { date: saturday, yearId } },
      });
      if (saturdayWork?.type === "WORKING_SATURDAY") {
        dateParam = today;
      } else {
        dateParam = addDaysUTC(today, -1);
        defaultWarning =
          "Saturday is not a working day. Showing Friday instead.";
        isWeekendFallback = true;
      }
    } else if (weekday === 6) {
      dateParam = addDaysUTC(today, -1);
      defaultWarning = "Saturday is not a working day. Showing Friday instead.";
      isWeekendFallback = true;
    } else if (weekday === 0) {
      dateParam = addDaysUTC(today, -2);
      defaultWarning = "Sunday is not a working day. Showing Friday instead.";
      isWeekendFallback = true;
    } else {
      dateParam = today;
    }
    if (isWeekendFallback) {
      for (let step = 0; step < 14; step += 1) {
        const candidate = weekdayUTC(dateParam);
        if (candidate === 0 || candidate === 6) {
          dateParam = addDaysUTC(dateParam, -1);
          continue;
        }
        if (yearId === "all") {
          break;
        }
        const blocked = await prisma.workingDay.findUnique({
          where: {
            yearId_date: { date: new Date(`${dateParam}T00:00:00Z`), yearId },
          },
        });
        if (
          blocked &&
          (blocked.type === "HOLIDAY" || blocked.type === "EXAM_BREAK")
        ) {
          dateParam = addDaysUTC(dateParam, -1);
          continue;
        }
        break;
      }
    }
  }

  const ready =
    yearId !== "all" &&
    classId !== "all" &&
    sectionId !== "all" &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateParam);

  const enrollments =
    ready ?
      await prisma.enrollment.findMany({
        include: {
          student: { select: { firstName: true, id: true, lastName: true } },
        },
        orderBy: [{ rollNo: "asc" }, { id: "asc" }],
        where: {
          classId,
          sectionId,
          status: { in: ["ENROLLED", "PROMOTED", "REPEATED"] },
          yearId,
        },
      })
    : [];

  const target =
    /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ?
      new Date(`${dateParam}T00:00:00Z`)
    : null;
  const records =
    ready && target ?
      await prisma.attendanceRecord.findMany({
        where: { classId, date: target, sectionId, yearId },
      })
    : [];
  const byStudent = new Map(records.map((row) => [row.studentId, row]));
  const initialRows = enrollments.map((enrollment) => {
    const existing = byStudent.get(enrollment.studentId);
    return {
      note: existing?.note ?? "",
      rollNo: enrollment.rollNo,
      status: existing?.status ?? "",
      studentId: enrollment.studentId,
      studentName: `${enrollment.student.firstName} ${enrollment.student.lastName}`,
    };
  });

  const workingDay =
    ready && target ?
      await prisma.workingDay.findUnique({
        where: { yearId_date: { date: target, yearId } },
      })
    : null;

  const exceptionRows =
    ready ?
      await prisma.attendanceException.findMany({
        include: {
          student: { select: { firstName: true, lastName: true } },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 50,
        where: { classId, yearId },
      })
    : [];

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Attendance")} />
      <PageHeader
        subtitle="Daily entry by class section with 75 percent working day checks"
        title="Attendance"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:flex-wrap sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="attendance-year">Year</FieldLabel>
          <NativeSelect
            defaultValue={yearId}
            disabled={years.length === 0}
            id="attendance-year"
            name="yearId">
            {years.length === 0 ?
              <NativeSelectOption value="all">No years yet</NativeSelectOption>
            : <>
                <NativeSelectOption value="all">Pick a year</NativeSelectOption>
                {years.map((year) => (
                  <NativeSelectOption
                    key={year.id}
                    value={year.id}>
                    {year.name}
                  </NativeSelectOption>
                ))}
              </>
            }
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="attendance-class">Class</FieldLabel>
          <NativeSelect
            defaultValue={classId}
            id="attendance-class"
            name="classId">
            <NativeSelectOption value="all">Pick a class</NativeSelectOption>
            {classes.map((schoolClass) => (
              <NativeSelectOption
                key={schoolClass.id}
                value={schoolClass.id}>
                {schoolClass.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="attendance-section">Section</FieldLabel>
          <NativeSelect
            defaultValue={sectionId}
            id="attendance-section"
            name="sectionId">
            <NativeSelectOption value="all">
              Select a section
            </NativeSelectOption>
            {sectionOptions.map((section) => (
              <NativeSelectOption
                key={section.id}
                value={section.id}>
                {section.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="attendance-date">Date</FieldLabel>
          <FilterDatePicker
            defaultValue={dateParam}
            id="attendance-date"
            key={dateParam}
            name="date"
          />
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      {!ready ?
        <p className="text-muted-foreground text-sm">
          Pick a year, class, section, and date to load the day roster.
        </p>
      : <>
          <AttendanceGrid
            canWrite={canWrite}
            classId={classId}
            date={dateParam}
            defaultWarning={defaultWarning}
            holidayLabel={
              workingDay ? workingDay.type.replaceAll("_", " ") : null
            }
            initialRows={initialRows}
            isWeekendFallback={isWeekendFallback}
            sectionId={sectionId}
            yearId={yearId}
          />
          <AttendanceExceptionPanel
            canDecide={canDecide}
            rows={exceptionRows.map((row) => ({
              denominator: row.denominator,
              examTerm: row.examTerm,
              id: row.id,
              rateHundredths: row.rateHundredths,
              reason: row.reason,
              requested: row.createdAt.toISOString().slice(0, 10),
              status: row.status,
              studentName: `${row.student.firstName} ${row.student.lastName}`,
            }))}
          />
        </>
      }
    </div>
  );
};

export default AttendancePage;
