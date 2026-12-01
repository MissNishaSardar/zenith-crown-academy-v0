"use client";

import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Button } from "@/components/shadcnui/button";
import { Input } from "@/components/shadcnui/input";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import { decideAttendanceException } from "@/server/academics/attendanceActions";

export type AttendanceExceptionRow = {
  denominator: number;
  examTerm: string;
  id: string;
  rateHundredths: number;
  reason: string;
  requested: string;
  status: string;
  studentName: string;
};

type AttendanceExceptionPanelProps = {
  canDecide: boolean;
  rows: AttendanceExceptionRow[];
};

const exceptionHelper = legacyCreateColumnHelper<AttendanceExceptionRow>();

const ExceptionDecision = ({
  canDecide,
  id,
  status,
}: {
  canDecide: boolean;
  id: string;
  status: string;
}) => {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status !== "PENDING") {
    return (
      <span className="text-muted-foreground text-sm">
        {status === "APPROVED" ? "Approved" : "Rejected"}
      </span>
    );
  }

  if (!canDecide) {
    return (
      <span className="text-muted-foreground text-xs">
        Waiting for Principal.
      </span>
    );
  }

  const onDecide = async (decision: "APPROVE" | "REJECT") => {
    setBusy(true);
    setError(null);
    try {
      const result = await withMinimumLoad(
        decideAttendanceException({
          decision,
          id,
          reason: decision === "REJECT" ? reason.trim() : undefined,
        }),
      );
      if (!result.ok) {
        setError(
          result.errors.reason ?? result.errors.root ?? "Could not decide.",
        );
        return;
      }
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="flex min-w-44 flex-col gap-1.5">
      <span className="flex flex-wrap gap-1.5">
        <Button
          disabled={busy}
          onClick={() => void onDecide("APPROVE")}
          size="sm"
          type="button"
          variant="outline">
          {busy ?
            <Loader2Icon
              aria-hidden="true"
              className="animate-spin"
            />
          : "Approve"}
        </Button>
        <Button
          disabled={busy || reason.trim() === ""}
          onClick={() => void onDecide("REJECT")}
          size="sm"
          type="button"
          variant="destructive"
          title={
            reason.trim() === "" ? "Enter a reason to reject." : undefined
          }>
          Reject
        </Button>
      </span>
      <Input
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        disabled={busy}
        autoComplete="off"
        placeholder="Reason to reject"
        aria-label="Reason to reject"
      />
      {error ?
        <span
          role="alert"
          className="text-destructive text-xs">
          {error}
        </span>
      : null}
    </span>
  );
};

const AttendanceExceptionPanel = ({
  canDecide,
  rows,
}: AttendanceExceptionPanelProps) => {
  const columns = exceptionHelper.columns([
    exceptionHelper.accessor("studentName", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Student"
        />
      ),
    }),
    exceptionHelper.accessor("examTerm", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Term"
        />
      ),
    }),
    exceptionHelper.accessor("rateHundredths", {
      cell: ({ getValue }) => <span>{getValue() / 100}%</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Rate"
        />
      ),
    }),
    exceptionHelper.accessor("denominator", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">of {getValue()} days</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Days"
        />
      ),
    }),
    exceptionHelper.accessor("reason", {
      cell: ({ getValue }) => (
        <span
          className="max-w-56 truncate"
          title={getValue()}>
          {getValue()}
        </span>
      ),
      header: "Reason",
    }),
    exceptionHelper.accessor("status", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Status"
        />
      ),
    }),
    exceptionHelper.display({
      cell: ({ row }) => (
        <ExceptionDecision
          canDecide={canDecide}
          id={row.original.id}
          status={row.original.status}
        />
      ),
      header: "Decision",
      id: "decision",
    }),
  ]);

  const [pageIndex, setPageIndex] = useState(0);
  const [sorting, setSorting] = useState<{ desc: boolean; id: string }[]>([]);
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  if (safePageIndex !== pageIndex) {
    setPageIndex(safePageIndex);
  }

  const table = useLegacyTable({
    columns,
    data: rows,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (row) => row.id,
    getSortedRowModel: getSortedRowModel(),
    onPaginationChange: (updater) => {
      const current = { pageIndex, pageSize };
      const next = typeof updater === "function" ? updater(current) : updater;
      setPageIndex(next.pageIndex);
    },
    onSortingChange: setSorting,
    state: {
      pagination: { pageIndex, pageSize },
      sorting,
    },
  });

  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="px-4 py-3">
        <h2 className="text-foreground text-base font-semibold">
          Shortage exceptions
        </h2>
        <p className="text-muted-foreground text-sm">
          Vice Principal recommends, Principal decides. Scoped to this year and
          class.
        </p>
      </div>
      <DataTable
        emptyMessage="No shortage exceptions for this year and class."
        minWidthClass="min-w-[860px]"
        table={table}
      />
      <DataTablePagination
        onNext={() =>
          setPageIndex((prev) => Math.min(totalPages - 1, prev + 1))
        }
        onPrevious={() => setPageIndex((prev) => Math.max(0, prev - 1))}
        page={pageIndex + 1}
        pageLabel={`Showing ${table.getRowModel().rows.length} of ${rows.length} records. Page ${pageIndex + 1} of ${totalPages}.`}
        totalPages={totalPages}
      />
    </div>
  );
};

export default AttendanceExceptionPanel;
