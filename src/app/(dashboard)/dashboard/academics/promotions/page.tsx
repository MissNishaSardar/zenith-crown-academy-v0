import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import { PromotionRunsTable } from "@/components/Academics/PromotionRunDialog";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import { resolveCurrentYear } from "@/lib/academicYear";
import { can } from "@/lib/auth/permissions";
import prisma from "@/lib/dbClient/prisma";
import { promotionRunStatusNames } from "@/lib/zodSchema";
import { getFreshRoleContext, requirePermission } from "@/server/guards";
import { firstParam, parseListPage } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Promotions",
};

const PAGE_SIZE = 10;

type SearchParams = {
  classId?: string | string[] | undefined;
  dir?: string | string[] | undefined;
  fromYearId?: string | string[] | undefined;
  page?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  status?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const sortKeys = ["createdAt", "status"] as const;

type SortKey = (typeof sortKeys)[number];

const isSortKey = (value: string): value is SortKey =>
  (sortKeys as readonly string[]).includes(value);

const PromotionsPage = async ({ searchParams }: PageProps) => {
  const session = await requirePermission("academic:view");
  const { active } = await getFreshRoleContext(session.user.id);
  const canCreate =
    active !== null && can(active, "academic:manage-promotions");
  const canDecide = active === "principal";
  const canApply = active !== null && can(active, "academic:manage-promotions");
  const canRetry = active !== null && can(active, "system:manage");
  const raw = await searchParams;
  const classParam = firstParam(raw.classId);
  const fromYearParamRaw = firstParam(raw.fromYearId);
  const statusParam = firstParam(raw.status);
  const status =
    (promotionRunStatusNames as readonly string[]).includes(statusParam) ?
      statusParam
    : "all";
  const sortParam = firstParam(raw.sort);
  const sort: SortKey = isSortKey(sortParam) ? sortParam : "createdAt";
  const dir = firstParam(raw.dir) === "asc" ? "asc" : "desc";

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
  const yearIds = new Set(years.map((row) => row.id));
  const fromYearParam =
    fromYearParamRaw && yearIds.has(fromYearParamRaw) ?
      fromYearParamRaw
    : (currentYear?.id ?? "all");
  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ order: "asc" }],
    select: { id: true, name: true, order: true },
  });
  const classIds = new Set(classes.map((row) => row.id));
  const classFilter =
    classParam && classIds.has(classParam) ? classParam : "all";
  const sections = await prisma.section.findMany({
    orderBy: [{ name: "asc" }],
    select: {
      capacity: true,
      classId: true,
      id: true,
      name: true,
      yearId: true,
    },
  });
  const streams = await prisma.stream.findMany({
    orderBy: [{ name: "asc" }],
    select: { classId: true, id: true, name: true },
  });

  const where: { AND?: object[] } = {};
  const clauses: object[] = [];
  if (fromYearParam !== "all") clauses.push({ fromYearId: fromYearParam });
  if (classFilter !== "all") clauses.push({ classId: classFilter });
  if (status !== "all") clauses.push({ status });
  if (clauses.length > 0) where.AND = clauses;

  const total = await prisma.promotionRun.count({ where });
  const { page, totalPages } = parseListPage(raw, total, PAGE_SIZE);

  const runs = await prisma.promotionRun.findMany({
    include: {
      _count: { select: { decisions: true } },
      approval: { select: { status: true } },
      class: { select: { name: true, order: true } },
      fromYear: { select: { name: true } },
      toYear: { select: { name: true } },
    },
    orderBy: [{ [sort]: dir }, { id: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    where,
  });

  const rows = runs.map((run) => ({
    approvalStatus: run.approval?.status ?? "None",
    className: run.class.name,
    decisions: run._count.decisions,
    fromYearName: run.fromYear.name,
    id: run.id,
    status: run.status,
    toYearName: run.toYear.name,
  }));

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Promotions")} />
      <PageHeader
        subtitle="Staged promotion runs with approval before next year placement"
        title="Promotions"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:flex-wrap sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="promotions-year">Source year</FieldLabel>
          <NativeSelect
            defaultValue={fromYearParam}
            disabled={years.length === 0}
            id="promotions-year"
            name="fromYearId">
            <NativeSelectOption value="all">All years</NativeSelectOption>
            {years.map((year) => (
              <NativeSelectOption
                key={year.id}
                value={year.id}>
                {`${year.name} (${year.status})`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="promotions-class">Class</FieldLabel>
          <NativeSelect
            defaultValue={classFilter}
            id="promotions-class"
            name="classId">
            <NativeSelectOption value="all">All classes</NativeSelectOption>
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
          <FieldLabel htmlFor="promotions-status">Status</FieldLabel>
          <NativeSelect
            defaultValue={status}
            id="promotions-status"
            name="status">
            <NativeSelectOption value="all">All statuses</NativeSelectOption>
            {promotionRunStatusNames.map((option) => (
              <NativeSelectOption
                key={option}
                value={option}>
                {option}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      <PromotionRunsTable
        canApply={canApply}
        canCreate={canCreate}
        canDecide={canDecide}
        canRetry={canRetry}
        classes={classes}
        dir={dir}
        page={page}
        rows={rows}
        sections={sections}
        sort={sort}
        streams={streams}
        total={total}
        totalPages={totalPages}
        years={years}
      />
    </div>
  );
};

export default PromotionsPage;
