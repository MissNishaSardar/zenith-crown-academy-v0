"use client";

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/shadcnui/button";
import { Field, FieldError, FieldLabel } from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/shadcnui/table";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import {
  importBatchRequestSchema,
  type importBatchRequestType,
} from "@/lib/zodSchema";
import {
  applyImportBatch,
  approveImportBatch,
  dryRunImportBatch,
  rejectImportBatch,
} from "@/server/academics/importActions";

const TEMPLATE_COLUMNS: Record<string, string[]> = {
  ENROLLMENT: [
    "admissionNo",
    "yearName",
    "className",
    "sectionName",
    "rollNo",
    "status",
    "streamName",
  ],
  GUARDIAN: ["name", "phone", "email", "relation", "relationNote", "address"],
  STAFF: [
    "employeeId",
    "firstName",
    "lastName",
    "phone",
    "email",
    "address",
    "designation",
    "joiningDate",
  ],
  STUDENT: [
    "firstName",
    "lastName",
    "dob",
    "gender",
    "address",
    "className",
    "yearName",
    "sectionName",
    "previousSchool",
    "guardianPhone",
  ],
};

type ImportKindForm = Pick<importBatchRequestType, "kind">;

const importKindFormSchema = importBatchRequestSchema.pick({ kind: true });

type RecentRow = {
  created: string;
  errorCount: number;
  filename: string;
  id: string;
  kind: string;
  rowCount: number;
  status: string;
  successCount: number;
};

type WorkspaceProps = {
  canReview: boolean;
  canRun: boolean;
  rows: RecentRow[];
};

type DryResult = {
  batch: {
    errorCount: number;
    id: string;
    kind: string;
    rowCount: number;
    validCount: number;
  };
  errors: { message: string; row: number }[];
};

const ImportWorkspace = ({ canReview, canRun, rows }: WorkspaceProps) => {
  const {
    control,
    formState: { isDirty, isSubmitted },
    getValues,
    handleSubmit,
  } = useForm<ImportKindForm>({
    defaultValues: { kind: "GUARDIAN" },
    mode: "all",
    resolver: zodResolver(importKindFormSchema),
  });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [dry, setDry] = useState<DryResult | null>(null);
  const [reason, setReason] = useState("");
  const [applied, setApplied] = useState<number | null>(null);

  const hasChanged = isDirty && file !== null;

  const onDryRun = async (values: ImportKindForm) => {
    if (!file) {
      setFormError("Attach a CSV file.");
      return;
    }
    setBusy(true);
    setFormError(null);
    setApplied(null);
    try {
      const formData = new FormData();
      formData.set("kind", values.kind);
      formData.set("file", file);
      const result = await withMinimumLoad(dryRunImportBatch(formData));
      if (!result.ok) {
        setFormError(
          result.errors.file ??
            result.errors.kind ??
            result.errors.root ??
            "Could not dry run this file.",
        );
        return;
      }
      setDry({ batch: result.batch, errors: result.errors });
    } finally {
      setBusy(false);
    }
  };

  const runGuarded = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setFormError(null);
    try {
      await withMinimumLoad(work());
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = (kind: string) => {
    const columns = TEMPLATE_COLUMNS[kind] ?? [];
    const blob = new Blob([`${columns.join(",")}\n`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${kind.toLowerCase()}-template.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-3 rounded-xl border px-4 py-3"
        onSubmit={handleSubmit(onDryRun)}
        noValidate>
        <Controller
          control={control}
          name="kind"
          render={({ field, fieldState }) => {
            const showError =
              fieldState.invalid && (fieldState.isTouched || isSubmitted);
            return (
              <Field data-invalid={showError}>
                <FieldLabel htmlFor={field.name}>Kind</FieldLabel>
                <NativeSelect
                  disabled={!canRun || busy}
                  id={field.name}
                  name={field.name}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  aria-invalid={showError}
                  value={field.value}>
                  <NativeSelectOption value="">Pick a kind</NativeSelectOption>
                  {Object.keys(TEMPLATE_COLUMNS).map((kind) => (
                    <NativeSelectOption
                      key={kind}
                      value={kind}>
                      {kind}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {showError ?
                  <FieldError errors={[fieldState.error]} />
                : null}
              </Field>
            );
          }}
        />
        <Field>
          <FieldLabel htmlFor="import-file">CSV file</FieldLabel>
          <Input
            accept=".csv"
            disabled={!canRun || busy}
            id="import-file"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            type="file"
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!canRun || !hasChanged || busy}
            type="submit">
            {busy && <Loader2Icon className="animate-spin" />}
            Dry run
          </Button>
          <Button
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              downloadTemplate(getValues("kind"));
            }}
            type="button"
            variant="outline">
            Template download
          </Button>
        </div>
        {formError && <p className="text-destructive text-sm">{formError}</p>}
        {!canRun && (
          <p className="text-muted-foreground text-sm">
            Office staff or curriculum managers run imports. Others have read
            only access.
          </p>
        )}
      </form>

      {dry && (
        <div className="flex flex-col gap-3 rounded-xl border px-4 py-3">
          <p className="text-sm">
            Batch {dry.batch.id} holds {dry.batch.rowCount} rows with{" "}
            {dry.batch.validCount} valid and {dry.batch.errorCount} errors.
            Valid rows apply only, errors stay rejected.
          </p>
          {dry.errors.length > 0 && (
            // DataTable paging does not fit here because this is a capped static preview of 20 rows.
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Row</TableHead>
                  <TableHead>Error</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dry.errors.slice(0, 20).map((failure) => (
                  <TableRow key={failure.row}>
                    <TableCell>{failure.row}</TableCell>
                    <TableCell>{failure.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!canReview || busy}
              onClick={() =>
                runGuarded(async () => {
                  const result = await approveImportBatch({
                    id: dry.batch.id,
                  });
                  if (!result.ok) {
                    setFormError(
                      ("root" in result.errors && result.errors.root) ||
                        "Could not approve this batch.",
                    );
                  }
                })
              }
              type="button">
              {busy && <Loader2Icon className="animate-spin" />}
              Principal approve
            </Button>
            <Button
              disabled={!canReview || busy || reason.trim() === ""}
              onClick={() =>
                runGuarded(async () => {
                  const result = await rejectImportBatch({
                    id: dry.batch.id,
                    reason,
                  });
                  if (!result.ok) {
                    setFormError(
                      ("root" in result.errors && result.errors.root) ||
                        ("reason" in result.errors && result.errors.reason) ||
                        "Could not reject this batch.",
                    );
                  }
                })
              }
              type="button"
              variant="outline">
              Reject
            </Button>
            <Input
              aria-label="Reject reason"
              disabled={!canReview || busy}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Reject reason"
              value={reason}
            />
            <Button
              disabled={!canRun || busy}
              onClick={() =>
                runGuarded(async () => {
                  const result = await applyImportBatch({
                    id: dry.batch.id,
                  });
                  if (!result.ok) {
                    setFormError(
                      result.errors.root ?? "Could not apply this batch.",
                    );
                    return;
                  }
                  setApplied(result.applied);
                })
              }
              type="button"
              variant="secondary">
              {busy && <Loader2Icon className="animate-spin" />}
              Apply valid rows
            </Button>
          </div>
          {applied !== null && (
            <p className="text-muted-foreground text-sm">
              Applied {applied} valid rows. Rejected rows stayed out.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border px-4 py-3">
        <p className="text-sm font-medium">Recent batches, last 10, static</p>
        {/* DataTable paging does not fit here because recent batches are a capped static preview. */}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kind</TableHead>
              <TableHead>File</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Rows</TableHead>
              <TableHead>Valid</TableHead>
              <TableHead>Errors</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>No import batches yet.</TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.kind}</TableCell>
                <TableCell>{row.filename}</TableCell>
                <TableCell>{row.status}</TableCell>
                <TableCell>{row.rowCount}</TableCell>
                <TableCell>{row.successCount}</TableCell>
                <TableCell>{row.errorCount}</TableCell>
                <TableCell>{row.created}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export default ImportWorkspace;
