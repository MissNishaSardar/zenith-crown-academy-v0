import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import NoticesDataTable from "@/components/Academics/NoticesDataTable";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import type { Prisma } from "@generated/prisma/client";
import { noticeTypeNames } from "@/lib/zodSchema";
import { requireSession } from "@/server/guards";
import {
  getNoticeViewerScope,
  isNoticeVisible,
} from "@/server/academics/noticeActions";
import { clampPage, firstParam } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Notices",
};

const PAGE_SIZE = 10;

type SearchParams = {
  classId?: string | string[] | undefined;
  dir?: string | string[] | undefined;
  page?: string | string[] | undefined;
  sort?: string | string[] | undefined;
  type?: string | string[] | undefined;
  unread?: string | string[] | undefined;
  year?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const sortKeys = ["title", "type", "createdAt"] as const;

const toDateKey = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const NoticesPage = async ({ searchParams }: PageProps) => {
  const session = await requireSession();
  const scope = await getNoticeViewerScope(session.user.id);
  const raw = await searchParams;

  const yearParam = firstParam(raw.year).trim() || "all";
  const classParam = firstParam(raw.classId).trim() || "all";
  const typeParam = firstParam(raw.type).trim();
  const type =
    (noticeTypeNames as readonly string[]).includes(typeParam) ?
      typeParam
    : "all";
  const unreadOnly = firstParam(raw.unread).trim() === "1";
  const sortParam = firstParam(raw.sort);
  const sort =
    (sortKeys as readonly string[]).includes(sortParam) ?
      sortParam
    : "createdAt";
  const dir = firstParam(raw.dir) === "asc" ? "asc" : "desc";
  const parsedPage = Number.parseInt(firstParam(raw.page), 10);
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const years = await prisma.academicYear.findMany({
    orderBy: [{ startDate: "desc" }],
    select: { id: true, name: true },
  });
  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ order: "asc" }],
    select: { id: true, name: true },
  });

  const yearIds = new Set(years.map((row) => row.id));
  const classIds = new Set(classes.map((row) => row.id));
  const year =
    yearParam !== "all" && yearIds.has(yearParam) ? yearParam : "all";
  const classId =
    classParam !== "all" && classIds.has(classParam) ? classParam : "all";

  const baseWithoutUnread: Prisma.NoticeWhereInput = {};
  if (type !== "all") {
    baseWithoutUnread.type = type as Prisma.NoticeWhereInput["type"];
  }
  if (year !== "all") {
    baseWithoutUnread.yearId = year;
  } else if (scope.visibleYearIds.length > 0) {
    baseWithoutUnread.OR = [
      { yearId: null },
      ...scope.visibleYearIds.map((id) => ({ yearId: id as string | null })),
    ];
  }
  if (classId !== "all") {
    baseWithoutUnread.classId = classId;
  }

  const orderField =
    sort === "title" ? "title"
    : sort === "type" ? "type"
    : "createdAt";

  const hasFilter =
    year !== "all" || classId !== "all" || type !== "all" || unreadOnly;

  type LoadedNotice = {
    body: string;
    class: { name: string } | null;
    classId: string | null;
    createdAt: Date;
    creator: { name: string };
    id: string;
    meetingId: string | null;
    title: string;
    type: string;
    year: { name: string } | null;
    yearId: string | null;
    reads: { userId: string }[];
  };

  let total = 0;
  let rows: LoadedNotice[] = [];
  let unreadCount = 0;

  if (scope.isFullViewer) {
    const where =
      unreadOnly ?
        {
          ...baseWithoutUnread,
          reads: { none: { userId: session.user.id } },
        }
      : baseWithoutUnread;
    total = await prisma.notice.count({ where });
    const totalPagesForClamp = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const pageForQuery = clampPage(requestedPage, totalPagesForClamp);
    rows = (await prisma.notice.findMany({
      include: {
        class: { select: { name: true } },
        creator: { select: { name: true } },
        reads: {
          select: { userId: true },
          where: { userId: session.user.id },
        },
        year: { select: { name: true } },
      },
      orderBy: [{ [orderField]: dir }, { id: "asc" }],
      skip: (pageForQuery - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      where,
    })) as LoadedNotice[];
    const unreadWhere = {
      ...baseWithoutUnread,
      reads: { none: { userId: session.user.id } },
    };
    unreadCount = await prisma.notice.count({ where: unreadWhere });
  } else {
    const all = (await prisma.notice.findMany({
      include: {
        class: { select: { name: true } },
        creator: { select: { name: true } },
        reads: {
          select: { userId: true },
          where: { userId: session.user.id },
        },
        year: { select: { name: true } },
      },
      orderBy: [{ [orderField]: dir }, { id: "asc" }],
      take: 500,
      where: baseWithoutUnread,
    })) as LoadedNotice[];
    const visibility = await Promise.all(
      all.map((row) => isNoticeVisible(row, scope)),
    );
    const scoped = all.filter((_, index) => visibility[index]);
    unreadCount = scoped.filter((row) => row.reads.length === 0).length;
    const filtered =
      unreadOnly ? scoped.filter((row) => row.reads.length === 0) : scoped;
    total = filtered.length;
    const totalPagesForClamp = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const pageForQuery = clampPage(requestedPage, totalPagesForClamp);
    rows = filtered.slice(
      (pageForQuery - 1) * PAGE_SIZE,
      pageForQuery * PAGE_SIZE,
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = clampPage(requestedPage, totalPages);

  const tableRows = rows.map((row) => ({
    body: row.body,
    className: row.class?.name ?? "All classes",
    created: toDateKey(row.createdAt),
    createdBy: row.creator.name,
    id: row.id,
    isUnread: row.reads.length === 0,
    title: row.title,
    type: row.type,
    yearName: row.year?.name ?? "All years",
  }));

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Notices")} />
      <PageHeader
        subtitle="In-app notices only, scoped by year plus class with retention to current plus one"
        title="Notices"
      />
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-end"
        method="get">
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="notices-year">Year</FieldLabel>
          <NativeSelect
            defaultValue={year}
            id="notices-year"
            name="year">
            <NativeSelectOption value="all">
              All recent years
            </NativeSelectOption>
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
          <FieldLabel htmlFor="notices-class">Class</FieldLabel>
          <NativeSelect
            defaultValue={classId}
            id="notices-class"
            name="classId">
            <NativeSelectOption value="all">All classes</NativeSelectOption>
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
          <FieldLabel htmlFor="notices-type">Type</FieldLabel>
          <NativeSelect
            defaultValue={type}
            id="notices-type"
            name="type">
            <NativeSelectOption value="all">All types</NativeSelectOption>
            {noticeTypeNames.map((option) => (
              <NativeSelectOption
                key={option}
                value={option}>
                {option.replace(/_/g, " ")}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="w-full sm:w-48">
          <FieldLabel htmlFor="notices-unread">Read state</FieldLabel>
          <NativeSelect
            defaultValue={unreadOnly ? "1" : "all"}
            id="notices-unread"
            name="unread">
            <NativeSelectOption value="all">All notices</NativeSelectOption>
            <NativeSelectOption value="1">Unread only</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Button type="submit">Apply filters</Button>
      </form>
      <NoticesDataTable
        canPublish={scope.isPublisher}
        classes={classes}
        dir={dir}
        hasFilter={hasFilter}
        page={page}
        rows={tableRows}
        sort={sort}
        total={total}
        totalPages={totalPages}
        unreadCount={unreadCount}
        years={years}
      />
    </div>
  );
};

export default NoticesPage;
