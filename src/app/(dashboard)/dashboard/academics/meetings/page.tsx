import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import MeetingsDataTable from "@/components/Academics/MeetingsDataTable";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import prisma from "@/lib/dbClient/prisma";
import { getFreshRoleContext, requireSession } from "@/server/guards";
import { firstParam, parseListPage } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Meetings",
};

const PAGE_SIZE = 10;

type SearchParams = {
  dir?: string | string[] | undefined;
  mine?: string | string[] | undefined;
  page?: string | string[] | undefined;
  sort?: string | string[] | undefined;
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

const sortKeys = ["title", "scheduledAt", "createdAt"] as const;

const MeetingsPage = async ({ searchParams }: PageProps) => {
  const session = await requireSession();
  const { active } = await getFreshRoleContext(session.user.id);
  const raw = await searchParams;
  const sortParam = firstParam(raw.sort);
  const sort =
    (sortKeys as readonly string[]).includes(sortParam) ?
      sortParam
    : "scheduledAt";
  const dir = firstParam(raw.dir) === "desc" ? "desc" : "asc";
  const mineOnly =
    firstParam(raw.mine) === "1" ||
    !(
      active === "principal" ||
      active === "vice_principal" ||
      active === "administrator"
    );

  const canManage =
    active === "principal" ||
    active === "vice_principal" ||
    active === "administrator";

  const where =
    mineOnly ? { attendees: { some: { userId: session.user.id } } } : {};
  const total = await prisma.meeting.count({ where });
  const { page, totalPages } = parseListPage(raw, total, PAGE_SIZE);

  const meetings = await prisma.meeting.findMany({
    include: {
      attendees: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: [{ userId: "asc" }],
      },
      creator: { select: { name: true } },
    },
    orderBy: [{ [sort]: dir }, { id: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    where,
  });

  const users = await prisma.user.findMany({
    orderBy: [{ name: "asc" }],
    select: { email: true, id: true, name: true, role: true },
    take: 100,
  });

  const rows = meetings.map((meeting) => {
    const year = meeting.scheduledAt.getFullYear();
    const month = String(meeting.scheduledAt.getMonth() + 1).padStart(2, "0");
    const day = String(meeting.scheduledAt.getDate()).padStart(2, "0");
    const dateKey = `${year}-${month}-${day}`;
    return {
      agenda: meeting.agenda ?? "",
      attendeeCount: meeting.attendees.length,
      attendees: meeting.attendees.map((row) => ({
        present: row.present,
        userId: row.userId,
        userName: row.user.name,
      })),
      createdBy: meeting.creator.name,
      id: meeting.id,
      location: meeting.location ?? "",
      minutes: meeting.minutes ?? "",
      minutesStatus: meeting.minutes ? "Closed" : "Draft",
      pendingCount: meeting.attendees.filter((row) => row.present === null)
        .length,
      presentCount: meeting.attendees.filter((row) => row.present === true)
        .length,
      scheduledAt: dateKey,
      scheduledAtKey: dateKey,
      title: meeting.title,
    };
  });

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Meetings")} />
      <PageHeader
        subtitle="Staff meetings with attendance gate before minutes close"
        title="Meetings"
      />
      <MeetingsDataTable
        canManage={canManage}
        currentUserId={session.user.id}
        dir={dir}
        mineOnly={mineOnly}
        page={page}
        rows={rows}
        sort={sort}
        total={total}
        totalPages={totalPages}
        users={users}
      />
    </div>
  );
};

export default MeetingsPage;
