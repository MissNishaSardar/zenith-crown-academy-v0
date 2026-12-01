import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import YearsList from "@/components/Academics/YearsList";
import CloneYearCard from "@/components/Academics/CloneYearCard";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import { getFreshRoleContext, requirePermission } from "@/server/guards";
import { firstParam, parseListPage } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Academic years",
};

const PAGE_SIZE = 10;

type SearchParams = {
  dir?: string | string[] | undefined;
  page?: string | string[] | undefined;
  search?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  status?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const sortKeys = [
  "createdAt",
  "endDate",
  "name",
  "startDate",
  "status",
] as const;

type SortKey = (typeof sortKeys)[number];

const isSortKey = (value: string): value is SortKey =>
  (sortKeys as readonly string[]).includes(value);

const statusOptions = ["UPCOMING", "CURRENT", "CLOSED"] as const;

const YearsPage = async ({ searchParams }: PageProps) => {
  const session = await requirePermission("academic:manage-curriculum");
  const { active } = await getFreshRoleContext(session.user.id);
  const canRollover = active === "principal";
  const raw = await searchParams;
  const search = firstParam(raw.search).trim().slice(0, 100);
  const statusParam = firstParam(raw.status);
  const status =
    (statusOptions as readonly string[]).includes(statusParam) ?
      statusParam
    : "all";
  const sortParam = firstParam(raw.sort);
  const sort: SortKey = isSortKey(sortParam) ? sortParam : "createdAt";
  const dir = firstParam(raw.dir) === "desc" ? "desc" : "asc";

  const where: { AND?: object[] } = {};
  const clauses: object[] = [];
  if (search) {
    clauses.push({ name: { contains: search } });
  }
  if (status !== "all") {
    clauses.push({ status });
  }
  if (clauses.length > 0) {
    where.AND = clauses;
  }

  const total = await prisma.academicYear.count({ where });
  const { page, totalPages } = parseListPage(raw, total, PAGE_SIZE);

  const years = await prisma.academicYear.findMany({
    orderBy: [{ [sort]: dir }, { id: "asc" }],
    select: {
      endDate: true,
      id: true,
      name: true,
      startDate: true,
      status: true,
    },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    where,
  });

  const rows = years.map((year) => ({
    endDate: year.endDate.toISOString().slice(0, 10),
    id: year.id,
    name: year.name,
    startDate: year.startDate.toISOString().slice(0, 10),
    status: year.status,
  }));

  const yearOptions = await prisma.academicYear.findMany({
    orderBy: [{ name: "asc" }],
    select: { id: true, name: true, status: true },
  });

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Academic years")} />
      <PageHeader
        subtitle="Setup and lifecycle for academic years"
        title="Academic years"
      />
      <CloneYearCard
        canClone={canRollover}
        years={yearOptions}
      />
      <YearsList
        canRollover={canRollover}
        dir={dir}
        page={page}
        pageSize={PAGE_SIZE}
        rows={rows}
        search={search}
        sort={sort}
        status={status}
        total={total}
        totalPages={totalPages}
      />
    </div>
  );
};

export default YearsPage;
