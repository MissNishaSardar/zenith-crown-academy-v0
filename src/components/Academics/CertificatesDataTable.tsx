"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import type { Route } from "next";
import { getCoreRowModel, useLegacyTable } from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Button } from "@/components/shadcnui/button";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/shadcnui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import {
  certificateIssueSchema,
  type certificateIssueType,
} from "@/lib/zodSchema";
import {
  issueCertificate,
  reprintCertificate,
} from "@/server/academics/certificateActions";

export type CertificateRow = {
  className: string;
  exitStatus: string;
  fileUrl: string;
  id: string;
  issued: string;
  issuedBy: string;
  number: string;
  reason: string;
  studentName: string;
  warnings: string[];
  yearName: string;
};

export type CertificateStudentOption = {
  admissionNo: string;
  id: string;
  name: string;
};

export type CertificateYearOption = {
  id: string;
  name: string;
};

type CertificatesDataTableProps = {
  canIssue: boolean;
  dir: string;
  page: number;
  rows: CertificateRow[];
  sort: string;
  students: CertificateStudentOption[];
  total: number;
  totalPages: number;
  year: string;
  years: CertificateYearOption[];
};

const certificateHelper = legacyCreateColumnHelper<CertificateRow>();

const IssueCertificateDialog = ({
  students,
  years,
}: {
  students: CertificateStudentOption[];
  years: CertificateYearOption[];
}) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState<{
    fileUrl: string;
    number: string;
    warnings: string[];
  } | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<certificateIssueType>({
    defaultValues: {
      number: "",
      reason: "",
      studentId: "",
      yearId: "",
    },
    mode: "all",
    resolver: zodResolver(certificateIssueSchema),
  });

  useEffect(() => {
    if (open) {
      reset({ number: "", reason: "", studentId: "", yearId: "" });
    }
  }, [open, reset]);

  const onSubmit = async (values: certificateIssueType) => {
    const payload: certificateIssueType = {
      number: values.number?.trim() ? values.number.trim() : null,
      reason: values.reason,
      studentId: values.studentId,
      yearId: values.yearId,
    };
    const result = await withMinimumLoad(issueCertificate(payload));
    if (!result.ok) {
      if (result.errors.root) {
        setError("root", { message: result.errors.root });
      }
      if (result.errors.studentId) {
        setError("studentId", { message: result.errors.studentId });
      }
      if (result.errors.yearId) {
        setError("yearId", { message: result.errors.yearId });
      }
      if (result.errors.reason) {
        setError("reason", { message: result.errors.reason });
      }
      if (result.errors.number) {
        setError("number", { message: result.errors.number });
      }
      return;
    }
    setIssued({
      fileUrl: result.certificate.fileUrl,
      number: result.certificate.number,
      warnings: result.warnings,
    });
  };

  const onDone = () => {
    setOpen(false);
    setIssued(null);
    router.refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setIssued(null);
        setOpen(next);
      }}>
      <Button
        onClick={() => {
          setIssued(null);
          setOpen(true);
        }}
        type="button">
        Issue certificate
      </Button>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Issue transfer certificate</DialogTitle>
          <DialogDescription>
            Only the principal issues certificates, and only after approved
            withdrawal or graduation. Missing documents warn but still allow
            issue.
          </DialogDescription>
        </DialogHeader>
        {issued ?
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-relaxed">
              Issued {issued.number}. Reprints read this stored copy, so they
              stay identical.
            </p>
            {issued.warnings.length > 0 ?
              <ul className="bg-muted/40 flex flex-col gap-1 rounded-md border px-3.5 py-3 text-sm">
                {issued.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            : null}
            <DialogFooter>
              <a
                className="text-sm font-medium underline"
                href={issued.fileUrl}>
                Download stored copy
              </a>
              <Button
                onClick={onDone}
                type="button">
                Done
              </Button>
            </DialogFooter>
          </div>
        : <form
            onSubmit={handleSubmit(onSubmit)}
            noValidate>
            <FieldGroup>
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
                      <NativeSelectOption value="">
                        Pick a student
                      </NativeSelectOption>
                      {students.map((row) => (
                        <NativeSelectOption
                          key={row.id}
                          value={row.id}>
                          {row.name} ({row.admissionNo})
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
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
                      <NativeSelectOption value="">
                        Pick a year
                      </NativeSelectOption>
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
                name="reason"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Reason</FieldLabel>
                    <Input
                      {...field}
                      id={field.name}
                      type="text"
                      autoComplete="off"
                      placeholder="Family moved to another city"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                name="number"
                control={control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>
                      Number (optional)
                    </FieldLabel>
                    <Input
                      {...field}
                      value={field.value ?? ""}
                      id={field.name}
                      type="text"
                      autoComplete="off"
                      placeholder="Leave empty for the next number"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
            </FieldGroup>
            {errors.root ?
              <Alert
                variant="destructive"
                className="mt-4">
                <AlertDescription>{errors.root.message}</AlertDescription>
              </Alert>
            : null}
            <DialogFooter className="mt-5">
              <Button
                onClick={() => setOpen(false)}
                type="button"
                variant="outline">
                Cancel
              </Button>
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
                : "Issue certificate"}
              </Button>
            </DialogFooter>
          </form>
        }
      </DialogContent>
    </Dialog>
  );
};

const ReprintButton = ({ row }: { row: CertificateRow }) => {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const onReprint = async () => {
    setPending(true);
    setFailed(false);
    const result = await withMinimumLoad(reprintCertificate({ id: row.id }));
    setPending(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    linkRef.current?.click();
  };

  return (
    <span className="flex flex-col gap-1">
      <Button
        onClick={onReprint}
        disabled={pending}
        size="sm"
        type="button"
        variant="outline">
        {pending ?
          <>
            <Loader2Icon
              aria-hidden="true"
              className="animate-spin"
            />
            Saving
          </>
        : "Reprint"}
      </Button>
      <a
        ref={linkRef}
        href={row.fileUrl}
        download
        className="hidden">
        Download
      </a>
      {failed ?
        <span className="text-destructive text-xs">Could not reprint.</span>
      : null}
    </span>
  );
};

const CertificatesDataTable = ({
  canIssue,
  dir,
  page,
  rows,
  sort,
  students,
  total,
  totalPages,
  year,
  years,
}: CertificatesDataTableProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<string[]>([]);

  const toggleRow = (rowId: string) => {
    setExpanded((current) =>
      current.includes(rowId) ?
        current.filter((id) => id !== rowId)
      : [...current, rowId],
    );
  };

  const columns = certificateHelper.columns([
    certificateHelper.accessor("number", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Number"
        />
      ),
    }),
    certificateHelper.accessor("studentName", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Student",
    }),
    certificateHelper.accessor("className", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Class",
    }),
    certificateHelper.accessor("yearName", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Year",
    }),
    certificateHelper.accessor("exitStatus", {
      cell: ({ getValue }) => (
        <span>{String(getValue()).replace(/_/g, " ")}</span>
      ),
      header: "Exit",
    }),
    certificateHelper.accessor("issued", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Issued"
        />
      ),
    }),
    certificateHelper.display({
      cell: ({ row }) =>
        row.original.warnings.length > 0 ?
          <span>{row.original.warnings.length} warnings</span>
        : <span className="text-muted-foreground text-xs">Clear</span>,
      header: "Checklist",
      id: "checklist",
    }),
    certificateHelper.display({
      cell: ({ row }) => <ReprintButton row={row.original} />,
      header: "Manage",
      id: "manage",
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
      {canIssue ?
        <div className="flex justify-end">
          <IssueCertificateDialog
            students={students}
            years={years}
          />
        </div>
      : null}
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">
            Transfer certificates
          </h2>
          <p className="text-muted-foreground text-sm">
            Showing {rows.length} of {total} certificates. Reprints read the
            stored copy. Select a row for reason and issuer.
          </p>
        </div>
        <DataTable
          emptyMessage={
            year !== "all" ?
              "No certificates match these filters."
            : "No certificates yet. The principal issues the first one after withdrawal or graduation."
          }
          isRowExpanded={(rowId) => expanded.includes(rowId)}
          minWidthClass="min-w-[860px]"
          onRowToggle={toggleRow}
          renderExpandedRow={(row) => (
            <span className="text-sm leading-relaxed">
              <span className="font-medium">Reason: </span>
              {row.original.reason}
              <span className="text-muted-foreground">
                {" "}
                Issued by {row.original.issuedBy}
              </span>
              {row.original.warnings.length > 0 ?
                <span className="text-muted-foreground">
                  {" "}
                  Warnings: {row.original.warnings.join("; ")}
                </span>
              : null}
            </span>
          )}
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
    </div>
  );
};

export default CertificatesDataTable;
