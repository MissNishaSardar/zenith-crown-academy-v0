"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import type { Route } from "next";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";
import AdmissionReviewDialog from "@/components/Academics/AdmissionReviewDialog";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import DatePickerField from "@/components/Layout/DatePickerField";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Button } from "@/components/shadcnui/button";
import { Field, FieldError, FieldLabel } from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import {
  delegationSchema,
  delegationScopeNames,
  type delegationType,
} from "@/lib/zodSchema";
import {
  createDelegation,
  revokeDelegation,
} from "@/server/academics/meetingActions";

export type ApprovalTableRow = {
  action: string;
  admissionNo: string;
  canReview: boolean;
  className: string;
  duplicateContact: boolean;
  id: string;
  isRedacted: boolean;
  meetingId: string;
  meetingTitle: string;
  reason: string;
  requested: string;
  requestedBy: string;
  status: string;
  studentName: string;
  wardFlag: boolean;
  yearName: string;
};

export type DelegationRow = {
  endAt: string;
  fromId: string;
  fromName: string;
  id: string;
  reason: string;
  scope: string;
  startAt: string;
  toId: string;
  toName: string;
};

export type DelegateUserOption = {
  email: string;
  id: string;
  name: string;
};

type ApprovalsDataTableProps = {
  activeRole: string;
  currentUserId: string;
  delegations: DelegationRow[];
  delegateUsers: DelegateUserOption[];
  dir: string;
  isRedacted: boolean;
  page: number;
  pendingCount: number;
  rows: ApprovalTableRow[];
  sort: string;
  total: number;
  totalPages: number;
};

const approvalHelper = legacyCreateColumnHelper<ApprovalTableRow>();
const delegationHelper = legacyCreateColumnHelper<DelegationRow>();

const toTodayKey = (): string => new Date().toISOString().slice(0, 10);

const expiryLabel = (startAt: string, endAt: string): string => {
  const today = toTodayKey();
  if (endAt < today) return "Expired";
  if (startAt > today) return `Starts ${startAt}`;
  const days =
    Math.round(
      (new Date(`${endAt}T00:00:00`).getTime() -
        new Date(`${today}T00:00:00`).getTime()) /
        86400000,
    ) + 1;
  return `Active, ${days} day${days === 1 ? "" : "s"} left`;
};

const RevokeDelegationButton = ({
  canRevoke,
  id,
}: {
  canRevoke: boolean;
  id: string;
}) => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canRevoke) {
    return (
      <span className="text-muted-foreground text-xs">
        Only the grantor or principal can revoke.
      </span>
    );
  }

  const onRevoke = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await withMinimumLoad(revokeDelegation({ id }));
      if (!result.ok) {
        setError(result.errors.root ?? "Could not revoke this delegation.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="flex flex-col gap-1">
      <Button
        disabled={busy}
        onClick={onRevoke}
        size="sm"
        type="button"
        variant="outline">
        {busy ?
          <>
            <Loader2Icon
              aria-hidden="true"
              className="animate-spin"
            />
            Revoking
          </>
        : "Revoke"}
      </Button>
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

const DelegationCreateForm = ({
  currentUserId,
  users,
}: {
  currentUserId: string;
  users: DelegateUserOption[];
}) => {
  void currentUserId;
  const router = useRouter();
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<delegationType>({
    defaultValues: {
      endAt: "",
      reason: "",
      scope: "admission",
      startAt: toTodayKey(),
      toId: "",
    },
    mode: "all",
    resolver: zodResolver(delegationSchema),
  });

  const onSubmit = async (values: delegationType) => {
    const result = await withMinimumLoad(createDelegation(values));
    if (!result.ok) {
      if (result.errors.root) {
        setError("root", { message: result.errors.root });
      }
      if (result.errors.toId) {
        setError("toId", { message: result.errors.toId });
      }
      if (result.errors.scope) {
        setError("scope", { message: result.errors.scope });
      }
      if (result.errors.startAt) {
        setError("startAt", { message: result.errors.startAt });
      }
      if (result.errors.endAt) {
        setError("endAt", { message: result.errors.endAt });
      }
      return;
    }
    reset({
      endAt: "",
      reason: "",
      scope: "admission",
      startAt: toTodayKey(),
      toId: "",
    });
    router.refresh();
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="flex flex-col gap-3 rounded-xl border px-4 py-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Controller
          name="toId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Delegate to</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a user</NativeSelectOption>
                {users.map((user) => (
                  <NativeSelectOption
                    key={user.id}
                    value={user.id}>
                    {user.name} ({user.email})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="scope"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Scope</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                {delegationScopeNames.map((option) => (
                  <NativeSelectOption
                    key={option}
                    value={option}>
                    {option === "*" ? "All actions" : option.replace(/_/g, " ")}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="startAt"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Start date</FieldLabel>
              <DatePickerField
                id={field.name}
                value={field.value ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ariaInvalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="endAt"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>End date</FieldLabel>
              <DatePickerField
                id={field.name}
                value={field.value ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ariaInvalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
      <Controller
        name="reason"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={field.name}>Reason</FieldLabel>
            <Input
              {...field}
              value={field.value ?? ""}
              id={field.name}
              type="text"
              autoComplete="off"
              placeholder="Cover during leave"
              aria-invalid={fieldState.invalid}
            />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      {errors.root ?
        <Alert variant="destructive">
          <AlertDescription>{errors.root.message}</AlertDescription>
        </Alert>
      : null}
      <div>
        <Button
          type="submit"
          disabled={!isDirty || isSubmitting}>
          {isSubmitting ?
            <>
              <Loader2Icon
                aria-hidden="true"
                className="animate-spin"
              />
              Saving
            </>
          : "Grant delegation"}
        </Button>
      </div>
    </form>
  );
};

const ApprovalsDataTable = ({
  activeRole,
  currentUserId,
  delegations,
  delegateUsers,
  dir,
  isRedacted,
  page,
  pendingCount,
  rows,
  sort,
  total,
  totalPages,
}: ApprovalsDataTableProps) => {
  const router = useRouter();
  const pathname = usePathname();

  const columns = approvalHelper.columns([
    approvalHelper.accessor("admissionNo", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: "Reference",
    }),
    approvalHelper.accessor("action", {
      cell: ({ getValue }) => <span>{getValue().replace(/_/g, " ")}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Action"
        />
      ),
    }),
    approvalHelper.accessor("studentName", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Student",
    }),
    approvalHelper.accessor("className", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Class",
    }),
    approvalHelper.accessor("yearName", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Year",
    }),
    approvalHelper.accessor("status", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Status"
        />
      ),
    }),
    approvalHelper.accessor("requested", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Requested"
        />
      ),
    }),
    approvalHelper.accessor("meetingTitle", {
      cell: ({ getValue, row }) => (
        <span className="text-muted-foreground">
          {getValue() ||
            (row.original.meetingId ?
              row.original.meetingId.slice(0, 8)
            : "No meeting")}
        </span>
      ),
      header: "Meeting",
    }),
    approvalHelper.display({
      cell: ({ row }) =>
        row.original.action === "admission" ?
          <AdmissionReviewDialog
            approval={{
              admissionNo: row.original.admissionNo,
              canReview: row.original.canReview,
              className: row.original.className,
              duplicateContact: row.original.duplicateContact,
              id: row.original.id,
              isRedacted: row.original.isRedacted,
              status: row.original.status,
              studentName: row.original.studentName,
              wardFlag: row.original.wardFlag,
              yearName: row.original.yearName,
            }}
          />
        : <span className="flex flex-col gap-1">
            <Button
              disabled
              size="sm"
              type="button"
              variant="outline"
              title={
                row.original.status !== "PENDING" ?
                  "Already decided. Only pending requests can be reviewed."
                : "Review this action in its dedicated queue."
              }>
              Review
            </Button>
            <span className="text-muted-foreground text-xs">
              {row.original.status !== "PENDING" ?
                "Already decided."
              : row.original.reason ?
                row.original.reason.slice(0, 80)
              : "Review in its dedicated queue."}
            </span>
          </span>,
      header: "Review",
      id: "review",
    }),
  ]);

  const table = useLegacyTable({
    columns,
    data: rows,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    manualPagination: true,
    manualSorting: true,
    onSortingChange: (updater) => {
      const current = [{ desc: dir === "desc", id: sort }];
      const next = typeof updater === "function" ? updater(current) : updater;
      const first = next[0];
      const params = new URLSearchParams(window.location.search);
      if (first) {
        params.set("sort", first.id);
        params.set("dir", first.desc ? "desc" : "asc");
      }
      params.set("page", "1");
      router.replace(`${pathname}?${params.toString()}` as Route);
    },
    pageCount: totalPages,
    state: {
      pagination: { pageIndex: page - 1, pageSize: 10 },
      sorting: [{ desc: dir === "desc", id: sort }],
    },
  });

  const delegationColumns = delegationHelper.columns([
    delegationHelper.accessor("toName", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: "Delegate",
    }),
    delegationHelper.accessor("scope", {
      cell: ({ getValue }) => <span>{getValue().replace(/_/g, " ")}</span>,
      header: "Scope",
    }),
    delegationHelper.accessor("startAt", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Start",
    }),
    delegationHelper.accessor("endAt", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "End",
    }),
    delegationHelper.display({
      cell: ({ row }) => (
        <span className="text-muted-foreground text-xs">
          {expiryLabel(row.original.startAt, row.original.endAt)}
        </span>
      ),
      header: "Expiry",
      id: "expiry",
    }),
    delegationHelper.display({
      cell: ({ row }) => (
        <RevokeDelegationButton
          canRevoke={
            row.original.fromId === currentUserId ||
            activeRole === "principal" ||
            activeRole === "administrator"
          }
          id={row.original.id}
        />
      ),
      header: "Revoke",
      id: "revoke",
    }),
  ]);

  const delegationPageSize = 10;
  const delegationTotalPages = Math.max(
    1,
    Math.ceil(delegations.length / delegationPageSize),
  );
  const [delegationPageIndex, setDelegationPageIndex] = useState(0);
  const safeDelegationPageIndex = Math.min(
    delegationPageIndex,
    delegationTotalPages - 1,
  );
  if (safeDelegationPageIndex !== delegationPageIndex) {
    setDelegationPageIndex(safeDelegationPageIndex);
  }

  const delegationTable = useLegacyTable({
    columns: delegationColumns,
    data: delegations,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (row) => row.id,
    onPaginationChange: (updater) => {
      const current = {
        pageIndex: delegationPageIndex,
        pageSize: delegationPageSize,
      };
      const next = typeof updater === "function" ? updater(current) : updater;
      setDelegationPageIndex(next.pageIndex);
    },
    state: {
      pagination: {
        pageIndex: delegationPageIndex,
        pageSize: delegationPageSize,
      },
    },
  });

  const goPage = (nextPage: number) => {
    const params = new URLSearchParams(window.location.search);
    params.set("page", String(nextPage));
    router.replace(`${pathname}?${params.toString()}` as Route);
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">
            Approval queue
          </h2>
          <p className="text-muted-foreground text-sm">
            {pendingCount} pending requests in this filter. Members see linked
            students only. No one can approve their own request.
            {isRedacted ? " Redacted view for administrator." : ""}
          </p>
        </div>
        <DataTable
          emptyMessage="No approval requests match these filters."
          minWidthClass="min-w-[960px]"
          table={table}
        />
        <DataTablePagination
          onNext={() => goPage(Math.min(totalPages, page + 1))}
          onPrevious={() => goPage(Math.max(1, page - 1))}
          page={page}
          pageLabel={`Showing ${rows.length} of ${total} records. Page ${page} of ${totalPages}.`}
          totalPages={totalPages}
        />
      </div>
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">
            Delegation cover
          </h2>
          <p className="text-muted-foreground text-sm">
            Grant per-action or full cover with start and end dates. Expired
            cover stops working automatically.
          </p>
        </div>
        <div className="px-4 pb-3">
          <DelegationCreateForm
            currentUserId={currentUserId}
            users={delegateUsers}
          />
        </div>
        <DataTable
          emptyMessage="No delegations yet. Grant cover for leave or workload sharing."
          minWidthClass="min-w-[720px]"
          table={delegationTable}
        />
        <DataTablePagination
          onNext={() =>
            setDelegationPageIndex((prev) =>
              Math.min(delegationTotalPages - 1, prev + 1),
            )
          }
          onPrevious={() =>
            setDelegationPageIndex((prev) => Math.max(0, prev - 1))
          }
          page={delegationPageIndex + 1}
          pageLabel={`Showing ${delegationTable.getRowModel().rows.length} of ${delegations.length} records. Page ${delegationPageIndex + 1} of ${delegationTotalPages}.`}
          totalPages={delegationTotalPages}
        />
      </div>
    </div>
  );
};

export default ApprovalsDataTable;
