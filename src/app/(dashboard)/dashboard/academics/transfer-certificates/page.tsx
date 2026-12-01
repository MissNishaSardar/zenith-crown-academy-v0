import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import CertificatesDataTable from "@/components/Academics/CertificatesDataTable";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import { getFreshRoleContext, requirePermission } from "@/server/guards";
import { firstParam, parseListPage } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Transfer certificates",
};

const PAGE_SIZE = 10;

type SearchParams = {
  dir?: string | string[] | undefined;
  page?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  year?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const sortKeys = ["number", "issuedAt"] as const;

const toDateKey = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const TransferCertificatesPage = async ({ searchParams }: PageProps) => {
  const session = await requirePermission("academic:manage-curriculum");
  const { active } = await getFreshRoleContext(session.user.id);
  const raw = await searchParams;

  const yearParam = firstParam(raw.year).trim() || "all";
  const sortParam = firstParam(raw.sort);
  const sort =
    (sortKeys as readonly string[]).includes(sortParam) ?
      sortParam
    : "issuedAt";
  const dir = firstParam(raw.dir) === "asc" ? "asc" : "desc";

  const years = await prisma.academicYear.findMany({
    orderBy: [{ startDate: "desc" }],
    select: { id: true, name: true },
  });
  const yearIds = new Set(years.map((row) => row.id));
  const year =
    yearParam !== "all" && yearIds.has(yearParam) ? yearParam : "all";

  const where: { yearId?: string } = {};
  if (year !== "all") {
    where.yearId = year;
  }

  const orderField = sort === "number" ? "number" : "issuedAt";

  const total = await prisma.transferCertificate.count({ where });
  const { page, totalPages } = parseListPage(raw, total, PAGE_SIZE);

  const rows = await prisma.transferCertificate.findMany({
    include: {
      issuer: { select: { name: true } },
      student: {
        select: {
          admissionNo: true,
          class: { select: { name: true } },
          firstName: true,
          lastName: true,
        },
      },
      year: { select: { name: true } },
    },
    orderBy: [{ [orderField]: dir }, { id: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    where,
  });

  const students = await prisma.studentProfile.findMany({
    orderBy: [{ admissionNo: "asc" }],
    select: {
      admissionNo: true,
      firstName: true,
      id: true,
      lastName: true,
    },
    take: 200,
  });

  const tableRows = rows.map((row) => {
    const payload =
      row.payload !== null && typeof row.payload === "object" ?
        (row.payload as Record<string, unknown>)
      : {};
    const warnings =
      Array.isArray(payload["warnings"]) ?
        (payload["warnings"] as unknown[]).filter(
          (entry): entry is string => typeof entry === "string",
        )
      : [];
    return {
      className: row.student.class.name,
      exitStatus:
        typeof payload["enrollmentStatus"] === "string" ?
          payload["enrollmentStatus"]
        : "",
      fileUrl: row.filePath ? `/api/files/${row.filePath}` : "",
      id: row.id,
      issued: toDateKey(row.issuedAt),
      issuedBy: row.issuer.name,
      number: row.number,
      reason: row.reason,
      studentName: `${row.student.firstName} ${row.student.lastName}`,
      warnings,
      yearName: row.year.name,
    };
  });

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Transfer certificates")} />
      <PageHeader
        subtitle="Trusted exits on approved withdrawal or graduation, reprinted from the stored copy"
        title="Transfer certificates"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="certificates-year">Year</FieldLabel>
          <NativeSelect
            defaultValue={year}
            id="certificates-year"
            name="year">
            <NativeSelectOption value="all">All years</NativeSelectOption>
            {years.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      <CertificatesDataTable
        canIssue={active === "principal"}
        dir={dir}
        page={page}
        rows={tableRows}
        sort={sort}
        students={students.map((row) => ({
          admissionNo: row.admissionNo,
          id: row.id,
          name: `${row.firstName} ${row.lastName}`,
        }))}
        total={total}
        totalPages={totalPages}
        year={year}
        years={years}
      />
    </div>
  );
};

export default TransferCertificatesPage;
