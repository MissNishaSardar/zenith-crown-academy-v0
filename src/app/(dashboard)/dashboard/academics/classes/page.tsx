import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import ClassesList from "@/components/Academics/ClassesList";
import type { ClassOverviewRow } from "@/components/Academics/SeatMeter";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import { resolveCurrentYear } from "@/lib/academicYear";
import prisma from "@/lib/dbClient/prisma";
import { requirePermission } from "@/server/guards";

export const metadata: Metadata = {
  title: "Classes",
};

type SearchParams = {
  band?: string | string[] | undefined;
  dir?: string | string[] | undefined;
  needsSetup?: string | string[] | undefined;
  search?: string | string[] | undefined;
  sort?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const bandOptions = [
  "PRE_PRIMARY",
  "PRIMARY",
  "MIDDLE",
  "SECONDARY",
  "SENIOR_SECONDARY",
] as const;

const bandLabels: Record<string, string> = {
  MIDDLE: "Middle",
  PRE_PRIMARY: "Pre-primary",
  PRIMARY: "Primary",
  SECONDARY: "Secondary",
  SENIOR_SECONDARY: "Senior secondary",
};

const tableSortKeys = [
  "band",
  "fix",
  "name",
  "order",
  "seats",
  "sections",
  "subjects",
] as const;

type TableSortKey = (typeof tableSortKeys)[number];

const firstParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");

const isTableSortKey = (value: string): value is TableSortKey =>
  (tableSortKeys as readonly string[]).includes(value);

const bandRank = (band: string): number => {
  const index = (bandOptions as readonly string[]).indexOf(band);
  return index === -1 ? bandOptions.length : index;
};

const compareRows = (
  a: ClassOverviewRow,
  b: ClassOverviewRow,
  sort: TableSortKey,
  dir: string,
): number => {
  const factor = dir === "desc" ? -1 : 1;
  switch (sort) {
    case "name":
      return a.name.localeCompare(b.name) * factor || a.order - b.order;
    case "band":
      return (
        (bandRank(a.band) - bandRank(b.band)) * factor ||
        (a.order - b.order) * factor ||
        a.id.localeCompare(b.id)
      );
    case "sections":
      return (
        (a.sectionCount - b.sectionCount) * factor ||
        a.order - b.order ||
        a.id.localeCompare(b.id)
      );
    case "seats":
      return (
        (a.enrolled - b.enrolled) * factor ||
        (a.capacity - b.capacity) * factor ||
        a.order - b.order
      );
    case "subjects":
      return (
        (a.subjectCount - b.subjectCount) * factor ||
        a.order - b.order ||
        a.id.localeCompare(b.id)
      );
    case "fix":
      return (
        (a.fixCount - b.fixCount) * factor ||
        a.order - b.order ||
        a.id.localeCompare(b.id)
      );
    case "order":
    default:
      return (a.order - b.order) * factor || a.id.localeCompare(b.id);
  }
};

const ClassesPage = async ({ searchParams }: PageProps) => {
  await requirePermission("academic:view");
  const raw = await searchParams;
  const search = firstParam(raw.search).trim().slice(0, 100);
  const bandParam = firstParam(raw.band);
  const band =
    (bandOptions as readonly string[]).includes(bandParam) ? bandParam : "all";
  const needsSetup = firstParam(raw.needsSetup) === "1";
  const sortParam = firstParam(raw.sort);
  const sort: TableSortKey = isTableSortKey(sortParam) ? sortParam : "order";
  const dir = firstParam(raw.dir) === "desc" ? "desc" : "asc";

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
  const yearId = currentYear?.id ?? "all";
  const yearName = currentYear?.name ?? "No year yet";

  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ order: "asc" }],
    select: { band: true, id: true, name: true, order: true },
  });

  const sections =
    currentYear ?
      await prisma.section.findMany({
        select: { capacity: true, classId: true },
        where: { yearId: currentYear.id },
      })
    : [];
  const enrollments =
    currentYear ?
      await prisma.enrollment.findMany({
        select: { classId: true, status: true },
        where: { status: "ENROLLED", yearId: currentYear.id },
      })
    : [];
  const classSubjects = await prisma.classSubject.findMany({
    select: { classId: true },
  });
  const staffedAssignments =
    currentYear ?
      await prisma.teacherAssignment.findMany({
        select: { classId: true },
        where: { isActive: true, yearId: currentYear.id },
      })
    : [];

  const sectionCountByClass = new Map<string, number>();
  const capacityByClass = new Map<string, number>();
  for (const section of sections) {
    sectionCountByClass.set(
      section.classId,
      (sectionCountByClass.get(section.classId) ?? 0) + 1,
    );
    capacityByClass.set(
      section.classId,
      (capacityByClass.get(section.classId) ?? 0) + section.capacity,
    );
  }
  const enrolledByClass = new Map<string, number>();
  for (const enrollment of enrollments) {
    enrolledByClass.set(
      enrollment.classId,
      (enrolledByClass.get(enrollment.classId) ?? 0) + 1,
    );
  }
  const subjectCountByClass = new Map<string, number>();
  for (const link of classSubjects) {
    subjectCountByClass.set(
      link.classId,
      (subjectCountByClass.get(link.classId) ?? 0) + 1,
    );
  }
  const staffedClassIds = new Set(staffedAssignments.map((row) => row.classId));

  const allRows: ClassOverviewRow[] = classes.map((schoolClass) => {
    const sectionCount = sectionCountByClass.get(schoolClass.id) ?? 0;
    const subjectCount = subjectCountByClass.get(schoolClass.id) ?? 0;
    const fixCount =
      (sectionCount === 0 ? 1 : 0) + (subjectCount === 0 ? 1 : 0);
    return {
      band: schoolClass.band,
      capacity: capacityByClass.get(schoolClass.id) ?? 0,
      enrolled: enrolledByClass.get(schoolClass.id) ?? 0,
      fixCount,
      hasTeacher: staffedClassIds.has(schoolClass.id),
      id: schoolClass.id,
      name: schoolClass.name,
      order: schoolClass.order,
      sectionCount,
      subjectCount,
    };
  });

  const stats = {
    capacity: allRows.reduce((sum, row) => sum + row.capacity, 0),
    enrolled: allRows.reduce((sum, row) => sum + row.enrolled, 0),
    needsSetupCount: allRows.filter((row) => row.fixCount > 0).length,
    totalClasses: allRows.length,
    totalSections: sections.length,
  };

  const query = search.toLowerCase();
  const filtered = allRows.filter((row) => {
    if (band !== "all" && row.band !== band) return false;
    if (needsSetup && row.fixCount === 0) return false;
    if (query && !row.name.toLowerCase().includes(query)) return false;
    return true;
  });

  const cardsGroups = (bandOptions as readonly string[])
    .map((bandKey) => ({
      band: bandKey,
      label: bandLabels[bandKey] ?? bandKey,
      rows: [...filtered]
        .filter((row) => row.band === bandKey)
        .sort((a, b) => compareRows(a, b, sort, dir)),
    }))
    .filter((group) => group.rows.length > 0);

  const total = filtered.length;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Classes")} />
      <PageHeader
        subtitle="See every class at a glance: how full it is, who teaches it and what still needs setting up."
        title="Classes"
      />
      <ClassesList
        band={band}
        cardsGroups={cardsGroups}
        dir={dir}
        needsSetup={needsSetup}
        search={search}
        sort={sort}
        stats={stats}
        total={total}
        yearId={yearId}
        yearName={yearName}
      />
    </div>
  );
};

export default ClassesPage;
