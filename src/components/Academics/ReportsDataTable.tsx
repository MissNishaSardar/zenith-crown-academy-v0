"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import type { Route } from "next";
import { getCoreRowModel, useLegacyTable } from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Badge } from "@/components/shadcnui/badge";
import { Button } from "@/components/shadcnui/button";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Field, FieldError, FieldLabel } from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import {
  reportCorrectSchema,
  reportFinalizeSchema,
  type reportCorrectType,
  type reportFinalizeType,
} from "@/lib/zodSchema";
import {
  correctReport,
  finalizeReport,
  logReportPrint,
} from "@/server/academics/reportActions";

export type ReportTableRow = {
  admissionNo: string;
  attendanceRate: string;
  className: string;
  createdAt: string;
  examName: string;
  filePath: string;
  id: string;
  isLatest: boolean;
  promotion: string;
  requested: string;
  sectionName: string;
  studentName: string;
  version: number;
  yearName: string;
};

export type ReportFilterOption = { id: string; name: string };

export type ReportSectionOption = {
  classId: string;
  id: string;
  name: string;
  yearId: string;
};

export type ReportExamOption = { id: string; name: string; yearId: string };

export type ReportStudentOption = {
  admissionNo: string;
  classId: string;
  id: string;
  name: string;
  sectionId: string | null;
  yearId: string;
};

type ReportsDataTableProps = {
  canFinalize: boolean;
  classes: ReportFilterOption[];
  dir: string;
  exams: ReportExamOption[];
  page: number;
  rows: ReportTableRow[];
  sections: ReportSectionOption[];
  sort: string;
  students: ReportStudentOption[];
  total: number;
  totalPages: number;
  years: ReportFilterOption[];
};

const reportHelper = legacyCreateColumnHelper<ReportTableRow>();

const FinalizeReportForm = ({
  classes,
  exams,
  sections,
  students,
  years,
}: {
  classes: ReportFilterOption[];
  exams: ReportExamOption[];
  sections: ReportSectionOption[];
  students: ReportStudentOption[];
  years: ReportFilterOption[];
}) => {
  const router = useRouter();
  const {
    control,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<reportFinalizeType>({
    defaultValues: {
      classId: "",
      examId: "",
      remarks: "",
      sectionId: "",
      studentId: "",
      yearId: "",
    },
    mode: "all",
    resolver: zodResolver(reportFinalizeSchema),
  });
  const yearId = watch("yearId");
  const classId = watch("classId");
  const visibleSections = useMemo(() => {
    return sections.filter(
      (row) =>
        (yearId === "" || row.yearId === yearId) &&
        (classId === "" || row.classId === classId),
    );
  }, [sections, yearId, classId]);
  const visibleExams = useMemo(() => {
    return exams.filter((row) => yearId === "" || row.yearId === yearId);
  }, [exams, yearId]);
  const visibleStudents = useMemo(() => {
    return students.filter(
      (row) =>
        (yearId === "" || row.yearId === yearId) &&
        (classId === "" || row.classId === classId),
    );
  }, [students, yearId, classId]);

  const onSubmit = async (values: reportFinalizeType) => {
    const result = await withMinimumLoad(finalizeReport(values));
    if (!result.ok) {
      if (result.errors.root) setError("root", { message: result.errors.root });
      if (result.errors.yearId)
        setError("yearId", { message: result.errors.yearId });
      if (result.errors.studentId)
        setError("studentId", { message: result.errors.studentId });
      if (result.errors.classId)
        setError("classId", { message: result.errors.classId });
      if (result.errors.sectionId)
        setError("sectionId", { message: result.errors.sectionId });
      if (result.errors.examId)
        setError("examId", { message: result.errors.examId });
      if (result.errors.remarks)
        setError("remarks", { message: result.errors.remarks });
      return;
    }
    reset();
    router.refresh();
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="flex flex-col gap-3 rounded-xl border px-4 py-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Controller
          name="yearId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Year</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a year</NativeSelectOption>
                {years.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="classId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Class</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a class</NativeSelectOption>
                {classes.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="sectionId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Section</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a section</NativeSelectOption>
                {visibleSections.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="studentId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Student</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a student</NativeSelectOption>
                {visibleStudents.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.name} {row.admissionNo}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="examId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Exam</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick an exam</NativeSelectOption>
                {visibleExams.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="remarks"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>
                Remarks, required for Nursery to 8
              </FieldLabel>
              <Input
                {...field}
                value={field.value ?? ""}
                id={field.name}
                type="text"
                autoComplete="off"
                placeholder="Teacher remarks for lower classes"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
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
              Finalizing
            </>
          : "Finalize version 1"}
        </Button>
      </div>
    </form>
  );
};

const CorrectReportForm = ({ rows }: { rows: ReportTableRow[] }) => {
  const router = useRouter();
  const latest = rows.filter((row) => row.isLatest);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<reportCorrectType>({
    defaultValues: { reason: "", remarks: "", reportId: "" },
    mode: "all",
    resolver: zodResolver(reportCorrectSchema),
  });
  const onSubmit = async (values: reportCorrectType) => {
    const result = await withMinimumLoad(correctReport(values));
    if (!result.ok) {
      if (result.errors.root) setError("root", { message: result.errors.root });
      if (result.errors.reportId)
        setError("reportId", { message: result.errors.reportId });
      if (result.errors.remarks)
        setError("remarks", { message: result.errors.remarks });
      if (result.errors.reason)
        setError("reason", { message: result.errors.reason });
      return;
    }
    reset({ reason: "", remarks: "", reportId: "" });
    router.refresh();
  };
  if (latest.length === 0) return null;
  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="flex flex-col gap-3 rounded-xl border px-4 py-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Controller
          name="reportId"
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Report to correct</FieldLabel>
              <NativeSelect
                id={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                aria-invalid={fieldState.invalid}>
                <NativeSelectOption value="">Pick a report</NativeSelectOption>
                {latest.map((row) => (
                  <NativeSelectOption
                    key={row.id}
                    value={row.id}>
                    {row.studentName} v{row.version} {row.examName}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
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
                placeholder="Why version 2 is needed"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
      <Controller
        name="remarks"
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={field.name}>Updated remarks</FieldLabel>
            <Input
              {...field}
              value={field.value ?? ""}
              id={field.name}
              type="text"
              autoComplete="off"
              placeholder="Updated remarks for Nursery to 8"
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
          : "Create version 2"}
        </Button>
      </div>
    </form>
  );
};

const DownloadReportButton = ({
  filePath,
  id,
}: {
  filePath: string;
  id: string;
}) => {
  const [busy, setBusy] = useState(false);
  const onDownload = async () => {
    if (busy || filePath === "") return;
    setBusy(true);
    try {
      const result = await withMinimumLoad(logReportPrint(id));
      if (!result.ok) return;
      window.open(
        `/api/files/${filePath}` as Route,
        "_blank",
        "noopener,noreferrer",
      );
    } finally {
      setBusy(false);
    }
  };
  if (filePath === "")
    return <span className="text-muted-foreground text-xs">No file</span>;
  return (
    <Button
      disabled={busy}
      onClick={onDownload}
      size="sm"
      type="button"
      variant="outline">
      {busy ?
        <>
          <Loader2Icon
            aria-hidden="true"
            className="animate-spin"
          />
          Opening
        </>
      : "Download"}
    </Button>
  );
};

const ReportsDataTable = ({
  canFinalize,
  classes,
  dir,
  exams,
  page,
  rows,
  sections,
  sort,
  students,
  total,
  totalPages,
  years,
}: ReportsDataTableProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const columns = reportHelper.columns([
    reportHelper.accessor("studentName", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: "Student",
    }),
    reportHelper.accessor("admissionNo", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Admission",
    }),
    reportHelper.accessor("className", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Class",
    }),
    reportHelper.accessor("examName", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Exam",
    }),
    reportHelper.accessor("version", {
      cell: ({ getValue }) => (
        <span className="font-medium">v{getValue()}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Version"
        />
      ),
    }),
    reportHelper.accessor("isLatest", {
      cell: ({ getValue }) =>
        getValue() ?
          <Badge
            variant="secondary"
            className="w-fit whitespace-nowrap">
            Latest
          </Badge>
        : <span className="text-muted-foreground text-xs">Superseded</span>,
      header: "Latest",
    }),
    reportHelper.accessor("attendanceRate", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Attendance",
    }),
    reportHelper.accessor("promotion", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Promotion",
    }),
    reportHelper.accessor("requested", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Created"
        />
      ),
    }),
    reportHelper.display({
      cell: ({ row }) => (
        <DownloadReportButton
          filePath={row.original.filePath}
          id={row.original.id}
        />
      ),
      header: "File",
      id: "file",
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
  const goPage = (nextPage: number) => {
    const params = new URLSearchParams(window.location.search);
    params.set("page", String(nextPage));
    router.replace(`${pathname}?${params.toString()}` as Route);
  };
  return (
    <div className="flex flex-1 flex-col gap-6">
      {canFinalize ?
        <>
          <FinalizeReportForm
            classes={classes}
            exams={exams}
            sections={sections}
            students={students}
            years={years}
          />
          <CorrectReportForm rows={rows} />
        </>
      : null}
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">
            Report versions
          </h2>
          <p className="text-muted-foreground text-sm">
            Immutable snapshots. Version 1 stays identical after correction.
            Downloads are logged.
          </p>
        </div>
        <DataTable
          emptyMessage="No reports match these filters."
          minWidthClass="min-w-[960px]"
          table={table}
        />
        <DataTablePagination
          onNext={() => goPage(Math.min(totalPages, page + 1))}
          onPrevious={() => goPage(Math.max(1, page - 1))}
          page={page}
          pageLabel={`Showing ${rows.length} of ${total} reports. Page ${page} of ${totalPages}.`}
          totalPages={totalPages}
        />
      </div>
    </div>
  );
};

export default ReportsDataTable;
