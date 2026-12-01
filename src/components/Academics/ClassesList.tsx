"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { Route } from "next";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import {
  legacyCreateColumnHelper,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy";
import { Button, buttonVariants } from "@/components/shadcnui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/shadcnui/empty";
import { Badge } from "@/components/shadcnui/badge";
import { Card, CardContent } from "@/components/shadcnui/card";
import { cn } from "@/lib/utils";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Input } from "@/components/shadcnui/input";
import SeatMeter, {
  type ClassOverviewRow,
} from "@/components/Academics/SeatMeter";
import ClassesStats, {
  type ClassesStatsData,
} from "@/components/Academics/ClassesStats";

export type CardsGroup = {
  band: string;
  label: string;
  rows: ClassOverviewRow[];
};

type ClassesListProps = {
  band: string;
  cardsGroups: CardsGroup[];
  dir: string;
  needsSetup: boolean;
  search: string;
  sort: string;
  stats: ClassesStatsData;
  total: number;
  yearId: string;
  yearName: string;
};

const bandPills = [
  { label: "All", value: "all" },
  { label: "Pre-primary", value: "PRE_PRIMARY" },
  { label: "Primary", value: "PRIMARY" },
  { label: "Middle", value: "MIDDLE" },
  { label: "Secondary", value: "SECONDARY" },
  { label: "Senior secondary", value: "SENIOR_SECONDARY" },
];

const columnHelper = legacyCreateColumnHelper<ClassOverviewRow>();

type BandLedgerTableProps = {
  dir: string;
  group: CardsGroup;
  onSortChange: (nextSort: string, nextDir: string) => void;
  sort: string;
  yearId: string;
};

const BandLedgerTable = ({
  dir,
  group,
  onSortChange,
  sort,
  yearId,
}: BandLedgerTableProps) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- TanStack v9 column union mixes string, boolean, and number accessors, any TValue is the documented table wiring type
  const columns: LegacyColumnDef<ClassOverviewRow, any>[] = [
    columnHelper.accessor("name", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Class"
        />
      ),
    }),
    columnHelper.accessor("hasTeacher", {
      cell: ({ row }) =>
        row.original.sectionCount === 0 ?
          <span className="text-sm font-medium text-amber-600 dark:text-amber-400">
            No sections
          </span>
        : !row.original.hasTeacher ?
          <span className="text-sm font-medium text-amber-600 dark:text-amber-400">
            No teacher
          </span>
        : <span className="text-muted-foreground text-sm">Staffed</span>,
      enableSorting: false,
      header: "Staffing",
      id: "teacher",
    }),
    columnHelper.accessor("sectionCount", {
      cell: ({ getValue }) => {
        const count = getValue();
        return (
          <span className="text-muted-foreground text-sm whitespace-nowrap">
            {count === 0 ?
              "No sections"
            : `${count} ${count === 1 ? "section" : "sections"}`}
          </span>
        );
      },
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Sections"
        />
      ),
      id: "sections",
    }),
    columnHelper.accessor("enrolled", {
      cell: ({ getValue, row }) => (
        <SeatMeter
          capacity={row.original.capacity}
          enrolled={getValue()}
        />
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Seats"
        />
      ),
      id: "seats",
    }),
    columnHelper.accessor("subjectCount", {
      cell: ({ getValue }) => {
        const count = getValue();
        return count === 0 ?
            <span className="text-sm font-medium whitespace-nowrap text-amber-600 dark:text-amber-400">
              No subjects
            </span>
          : <span className="text-muted-foreground text-sm whitespace-nowrap">
              {count} {count === 1 ? "subject" : "subjects"}
            </span>;
      },
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Subjects"
        />
      ),
      id: "subjects",
    }),
    columnHelper.accessor("fixCount", {
      cell: ({ getValue }) => {
        const count = getValue();
        return count === 0 ?
            <Badge variant="secondary">Ready</Badge>
          : <span className="text-sm font-medium whitespace-nowrap text-amber-600 dark:text-amber-400">
              {count === 1 ? "1 to fix" : `${count} to fix`}
            </span>;
      },
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Setup"
        />
      ),
      id: "fix",
    }),
    columnHelper.accessor("id", {
      cell: ({ row }) => {
        const sectionsHref = `/dashboard/academics/sections?yearId=${encodeURIComponent(yearId)}&classId=${encodeURIComponent(row.original.id)}`;
        const enrollmentsHref = `/dashboard/academics/enrollments?yearId=${encodeURIComponent(yearId)}&classId=${encodeURIComponent(row.original.id)}`;
        const linkClass = cn(
          buttonVariants({ size: "sm", variant: "outline" }),
        );
        return (
          <span className="flex flex-wrap gap-1.5">
            <a
              className={linkClass}
              href={sectionsHref}>
              Sections
            </a>
            <a
              className={linkClass}
              href={enrollmentsHref}>
              Enrolments
            </a>
          </span>
        );
      },
      enableSorting: false,
      header: "Open",
      id: "open",
    }),
  ];

  const [pageIndex, setPageIndex] = useState(0);
  const [prevGroupKey, setPrevGroupKey] = useState(group.band);
  if (prevGroupKey !== group.band) {
    setPrevGroupKey(group.band);
    setPageIndex(0);
  }
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(group.rows.length / pageSize));

  const table = useLegacyTable({
    autoResetPageIndex: false,
    columns,
    data: group.rows,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (row) => row.id,
    manualSorting: true,
    onPaginationChange: (updater) => {
      const current = { pageIndex, pageSize };
      const next = typeof updater === "function" ? updater(current) : updater;
      setPageIndex(next.pageIndex);
    },
    onSortingChange: (updater) => {
      const current = [{ desc: dir === "desc", id: sort }];
      const next = typeof updater === "function" ? updater(current) : updater;
      const first = next[0];
      if (!first) {
        onSortChange("order", "asc");
        return;
      }
      onSortChange(first.id, first.desc ? "desc" : "asc");
    },
    state: {
      pagination: { pageIndex, pageSize },
      sorting: [{ desc: dir === "desc", id: sort }],
    },
  });

  const capacity = group.rows.reduce((sum, row) => sum + row.capacity, 0);
  const enrolled = group.rows.reduce((sum, row) => sum + row.enrolled, 0);
  const percent = capacity > 0 ? Math.round((enrolled / capacity) * 100) : 0;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-foreground text-sm font-semibold">{group.label}</h2>
        <span className="text-muted-foreground text-sm tabular-nums">
          {group.rows.length} {group.rows.length === 1 ? "class" : "classes"} ·{" "}
          {enrolled} of {capacity} seats · {percent}% full
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border">
        <DataTable
          emptyMessage="No classes match these filters."
          minWidthClass="min-w-[880px]"
          table={table}
        />
        <DataTablePagination
          onNext={() =>
            setPageIndex((prev) => Math.min(totalPages - 1, prev + 1))
          }
          onPrevious={() => setPageIndex((prev) => Math.max(0, prev - 1))}
          page={pageIndex + 1}
          pageLabel={`Showing ${table.getRowModel().rows.length} of ${group.rows.length} records. Page ${pageIndex + 1} of ${totalPages}.`}
          totalPages={totalPages}
        />
      </div>
    </section>
  );
};

const ClassesList = ({
  band: initialBand,
  cardsGroups,
  dir,
  needsSetup: initialNeedsSetup,
  search: initialSearch,
  sort,
  stats,
  total,
  yearId,
  yearName,
}: ClassesListProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlSearch = (searchParams.get("search") ?? initialSearch)
    .trim()
    .slice(0, 100);
  const [search, setSearch] = useState(initialSearch);
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (prevUrlSearch !== urlSearch) {
    setPrevUrlSearch(urlSearch);
    setSearch(urlSearch);
  }
  const band = searchParams.get("band") ?? initialBand;
  const needsSetupActive =
    (searchParams.get("needsSetup") ?? (initialNeedsSetup ? "1" : null)) ===
    "1";

  const buildParams = useCallback(
    (overrides?: {
      band?: string;
      dir?: string | null;
      needsSetup?: boolean;
      searchValue?: string;
      sort?: string | null;
    }): URLSearchParams => {
      const params = new URLSearchParams();
      const searchValue = overrides?.searchValue ?? search;
      if (searchValue.trim()) params.set("search", searchValue.trim());
      const nextBand = overrides?.band ?? band;
      if (nextBand !== "all") params.set("band", nextBand);
      const nextNeedsSetup = overrides?.needsSetup ?? needsSetupActive;
      if (nextNeedsSetup) params.set("needsSetup", "1");
      const nextSort = overrides?.sort ?? sort;
      const nextDir = overrides?.dir ?? dir;
      if (nextSort !== "order" || nextDir !== "asc") {
        params.set("sort", nextSort);
        params.set("dir", nextDir);
      }
      return params;
    },
    [band, dir, needsSetupActive, search, sort],
  );

  useEffect(() => {
    if (search.trim() === urlSearch) return;
    const timer = setTimeout(() => {
      const params = buildParams({ searchValue: search });
      router.replace(`${pathname}?${params.toString()}` as Route);
    }, 500);
    return () => clearTimeout(timer);
  }, [search, urlSearch, pathname, router, buildParams]);

  const handleSortChange = (nextSort: string, nextDir: string) => {
    const params = buildParams({ dir: nextDir, sort: nextSort });
    router.replace(`${pathname}?${params.toString()}` as Route);
  };

  const filtersClean =
    search.trim() === "" && band === "all" && !needsSetupActive;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <a
          className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
          href="/dashboard/academics/years">
          Academic year {yearName}
        </a>
      </div>
      <ClassesStats
        active={needsSetupActive}
        onToggleSetup={() => {
          const params = buildParams({ needsSetup: !needsSetupActive });
          router.replace(`${pathname}?${params.toString()}` as Route);
        }}
        stats={stats}
      />
      <Card>
        <CardContent className="gap-3">
          <Input
            aria-label="Search classes"
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search a class, such as Class 6"
            type="search"
            value={search}
          />
          <div className="flex flex-wrap items-center gap-2">
            <div
              aria-label="Filter by band"
              className="flex flex-wrap items-center gap-2"
              role="group">
              {bandPills.map((pill) => (
                <Button
                  aria-pressed={band === pill.value}
                  key={pill.value}
                  onClick={() => {
                    const params = buildParams({ band: pill.value });
                    router.replace(`${pathname}?${params.toString()}` as Route);
                  }}
                  size="sm"
                  type="button"
                  variant={band === pill.value ? "default" : "outline"}>
                  {pill.label}
                </Button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button
                disabled={filtersClean}
                onClick={() => {
                  setSearch("");
                  router.replace(pathname as Route);
                }}
                size="sm"
                type="button"
                variant="outline">
                Clear
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      {total === 0 ?
        <Card>
          <CardContent>
            <Empty className="border-0 p-6">
              <EmptyHeader>
                <EmptyTitle>No classes match these filters.</EmptyTitle>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      : <div className="flex flex-col gap-6">
          <p className="text-muted-foreground text-sm tabular-nums">
            Showing {total} of {stats.totalClasses}{" "}
            {stats.totalClasses === 1 ? "class" : "classes"} in{" "}
            {cardsGroups.length} {cardsGroups.length === 1 ? "band" : "bands"}.
            Sorted by {sort} {dir}.
          </p>
          {cardsGroups.map((group) => (
            <BandLedgerTable
              dir={dir}
              group={group}
              key={group.band}
              onSortChange={handleSortChange}
              sort={sort}
              yearId={yearId}
            />
          ))}
        </div>
      }
    </div>
  );
};

export default ClassesList;
