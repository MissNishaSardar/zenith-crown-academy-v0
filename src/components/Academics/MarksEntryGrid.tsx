"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import type { Control } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/shadcnui/button";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/shadcnui/empty";
import { Badge } from "@/components/shadcnui/badge";
import { Card, CardContent } from "@/components/shadcnui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/shadcnui/table";
import { Field, FieldError, FieldLabel } from "@/components/shadcnui/field";
import { Input } from "@/components/shadcnui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/toast";
import type { marksEntryType } from "@/lib/zodSchema";
import {
  applyMarksApproval,
  decideMarksApproval,
  requestMarksReopen,
  requestMarksSubmit,
  saveMarksEntry,
} from "@/server/academics/markActions";

export type MarksGridRow = {
  hasException: boolean;
  internalMarks: string;
  isShortage: boolean;
  practicalMarks: string;
  rateHundredths: number;
  rollNo: string;
  sectionName: string;
  state: string;
  status: string;
  studentId: string;
  studentName: string;
  theoryMarks: string;
  totalMarks: string;
};

export type PendingMarkApproval = {
  action: string;
  id: string;
  status: string;
};

type PaperInfo = {
  className: string;
  components: { kind: string; maxMarks: string; passMarks: string }[];
  date: string;
  durationMin: number;
  examName: string;
  examStatus: string;
  id: string;
  isLocked: boolean;
  maxMarks: string;
  passMarks: string;
  subjectName: string;
  yearName: string;
};

const gridRowSchema = z.object({
  internalMarks: z.string().trim().max(20),
  practicalMarks: z.string().trim().max(20),
  state: z.enum(["SCORED", "ABSENT", "EXEMPT"]),
  studentId: z.string().min(1),
  theoryMarks: z.string().trim().max(20),
  totalMarks: z.string().trim().max(20),
});

const gridSchema = z.object({
  rows: z.array(gridRowSchema).min(1).max(300),
});

type GridForm = z.infer<typeof gridSchema>;

const parseDecimal = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return Number.NaN;
  return parsed;
};

const kindsOf = (paper: PaperInfo): string[] =>
  paper.components.map((row) => row.kind);

const ScoreInput = ({
  control,
  index,
  name,
  paperId,
  disabled,
}: {
  control: Control<GridForm>;
  disabled: boolean;
  index: number;
  name: "theoryMarks" | "practicalMarks" | "internalMarks" | "totalMarks";
  paperId: string;
}) => (
  <Controller
    name={`rows.${index}.${name}`}
    control={control}
    render={({ field, fieldState }) => (
      <Field data-invalid={fieldState.invalid}>
        <Input
          id={`${paperId}-${field.name}`}
          type="number"
          min={0}
          step="0.01"
          value={String(field.value ?? "")}
          onChange={field.onChange}
          onBlur={field.onBlur}
          disabled={disabled}
          aria-invalid={fieldState.invalid}
          className="w-24"
        />
        <FieldError errors={[fieldState.error]} />
      </Field>
    )}
  />
);

const MarksEntryGrid = ({
  canWrite,
  paper,
  pending,
  rows,
}: {
  canWrite: boolean;
  paper: PaperInfo;
  pending: PendingMarkApproval[];
  rows: MarksGridRow[];
}) => {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const kinds = useMemo(() => kindsOf(paper), [paper]);
  const hasComponents = kinds.length > 0;
  const hasRows = rows.length > 0;
  const hasDraft = useMemo(
    () => rows.some((row) => row.status === "DRAFT"),
    [rows],
  );
  const hasLocked = useMemo(
    () => rows.some((row) => row.status !== "DRAFT"),
    [rows],
  );

  const {
    control,
    handleSubmit,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<GridForm>({
    defaultValues: {
      rows: rows.map((row) => ({
        internalMarks: row.internalMarks,
        practicalMarks: row.practicalMarks,
        state: row.state as "SCORED" | "ABSENT" | "EXEMPT",
        studentId: row.studentId,
        theoryMarks: row.theoryMarks,
        totalMarks: row.totalMarks,
      })),
    },
    mode: "all",
    resolver: zodResolver(gridSchema),
  });

  const { fields } = useFieldArray({ control, name: "rows" });

  const editable = canWrite && !paper.isLocked;

  const onSave = async (values: GridForm) => {
    setFeedback(null);
    const payload: marksEntryType = {
      paperId: paper.id,
      rows: values.rows.map((row) => {
        if (row.state !== "SCORED") {
          return {
            internalMarks: null,
            practicalMarks: null,
            state: row.state,
            studentId: row.studentId,
            theoryMarks: null,
            totalMarks: null,
          };
        }
        if (hasComponents) {
          return {
            internalMarks:
              kinds.includes("INTERNAL") ?
                parseDecimal(row.internalMarks)
              : null,
            practicalMarks:
              kinds.includes("PRACTICAL") ?
                parseDecimal(row.practicalMarks)
              : null,
            state: row.state,
            studentId: row.studentId,
            theoryMarks:
              kinds.includes("THEORY") ? parseDecimal(row.theoryMarks) : null,
            totalMarks: null,
          };
        }
        return {
          internalMarks: null,
          practicalMarks: null,
          state: row.state,
          studentId: row.studentId,
          theoryMarks: null,
          totalMarks: parseDecimal(row.totalMarks),
        };
      }),
    };
    for (const row of payload.rows) {
      if (row.state !== "SCORED") continue;
      const numbers = [
        row.theoryMarks,
        row.practicalMarks,
        row.internalMarks,
        row.totalMarks,
      ].filter((value) => value !== null);
      if (
        numbers.some(
          (value) => typeof value !== "number" || !Number.isFinite(value),
        )
      ) {
        setFeedback("Enter valid numbers with at most 2 decimals.");
        return;
      }
      if (hasComponents && row.totalMarks !== null) {
        setFeedback("Total is derived from components for this paper.");
        return;
      }
      if (
        !hasComponents &&
        (row.totalMarks === null || row.totalMarks === undefined)
      ) {
        setFeedback("Enter total marks for every scored row.");
        return;
      }
      if (row.state === "SCORED" && hasComponents && numbers.length === 0) {
        setFeedback("Enter component marks for every scored row.");
        return;
      }
    }
    const result = await withMinimumLoad(saveMarksEntry(payload));
    if (!result.ok) {
      const message =
        result.errors.root ?? "Could not save these marks. Try again.";
      setFeedback(message);
      notifyError(message);
      return;
    }
    notifySuccess(`Saved ${result.saved} marks.`);
    router.refresh();
  };

  const runSubmit = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await withMinimumLoad(
        requestMarksSubmit({ paperId: paper.id }),
      );
      if (!result.ok) {
        const message = result.errors.root ?? "Could not submit.";
        setFeedback(message);
        notifyError(message);
        return;
      }
      notifySuccess("Marks submitted for approval.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const runReopen = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await withMinimumLoad(
        requestMarksReopen({ paperId: paper.id, reason: reopenReason }),
      );
      if (!result.ok) {
        const message =
          result.errors.reason ??
          result.errors.root ??
          "Could not request reopen.";
        setFeedback(message);
        notifyError(message);
        return;
      }
      setReopenReason("");
      notifyInfo("Reopen requested.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const runDecide = async (
    approval: PendingMarkApproval,
    decision: "APPROVE" | "REJECT",
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const decided = await withMinimumLoad(
        decideMarksApproval({
          action: approval.action as "marks_submit" | "marks_reopen",
          decision,
          id: approval.id,
          reason:
            decision === "REJECT" ? "Rejected from marks queue." : undefined,
        }),
      );
      if (!decided.ok) {
        const message = decided.errors.root ?? "Could not decide.";
        setFeedback(message);
        notifyError(message);
        return;
      }
      notifySuccess(
        `Marks ${decision === "APPROVE" ? "approved" : "rejected"}.`,
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const runApply = async (approval: PendingMarkApproval) => {
    setBusy(true);
    setFeedback(null);
    try {
      const applied = await withMinimumLoad(
        applyMarksApproval({
          action: approval.action as "marks_submit" | "marks_reopen",
          id: approval.id,
        }),
      );
      if (!applied.ok) {
        const message = applied.errors.root ?? "Could not apply.";
        setFeedback(message);
        notifyError(message);
        return;
      }
      notifySuccess("Marks approval applied.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col">
            <span className="font-medium">
              {paper.subjectName}, {paper.className}, {paper.date}
            </span>
            <span className="text-muted-foreground text-sm">
              {paper.examName}, {paper.yearName}, max {paper.maxMarks} pass{" "}
              {paper.passMarks}, {paper.durationMin} min, {paper.examStatus}
              {hasComponents ?
                `, ${paper.components.map((component) => `${component.kind} ${component.maxMarks}/${component.passMarks}`).join(", ")}`
              : ", no components"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex flex-col gap-1">
              <Button
                disabled={
                  !canWrite ||
                  !editable ||
                  busy ||
                  isSubmitting ||
                  !hasRows ||
                  !hasDraft
                }
                onClick={runSubmit}
                size="sm"
                type="button"
                title={
                  !canWrite ? "Ask an administrator for access."
                  : !hasRows ?
                    "No students in scope"
                  : !hasDraft ?
                    "No draft marks left to submit"
                  : editable ?
                    "Submit for principal approval"
                  : "Locked. Ask an admin to unlock to edit."
                }
                aria-describedby={
                  !canWrite || !editable || !hasRows || !hasDraft ?
                    `marks-submit-note-${paper.id}`
                  : undefined
                }>
                {busy ?
                  <>
                    <Loader2Icon
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    Working
                  </>
                : "Submit"}
              </Button>
              {!canWrite || !editable || !hasRows || !hasDraft ?
                <span
                  id={`marks-submit-note-${paper.id}`}
                  className="text-muted-foreground text-xs">
                  {!canWrite ?
                    "Ask an administrator for access."
                  : !hasRows ?
                    "No students in scope."
                  : !hasDraft ?
                    "No draft marks left. All rows are locked or approved."
                  : "Locked. Ask an admin to unlock to edit."}
                </span>
              : null}
            </span>
          </div>
        </CardContent>
      </Card>
      <form
        onSubmit={handleSubmit(onSave)}
        noValidate
        className="flex flex-col gap-3">
        <div className="overflow-x-auto rounded-xl border">
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Attendance</TableHead>
                {hasComponents ?
                  <>
                    {kinds.includes("THEORY") && <TableHead>Theory</TableHead>}
                    {kinds.includes("PRACTICAL") && (
                      <TableHead>Practical</TableHead>
                    )}
                    {kinds.includes("INTERNAL") && (
                      <TableHead>Internal</TableHead>
                    )}
                  </>
                : <TableHead>Total</TableHead>}
                <TableHead>State</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fields.map((field, index) => {
                const source = rows[index];
                if (!source) return null;
                return (
                  <TableRow key={field.id}>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">
                          {source.studentName}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {source.sectionName}, roll {source.rollNo}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="text-muted-foreground text-xs">
                          {(source.rateHundredths / 100).toFixed(2)} percent
                        </span>
                        {source.isShortage ?
                          <Badge variant="destructive">Shortage</Badge>
                        : null}
                        {source.hasException ?
                          <Badge variant="outline">Exception</Badge>
                        : null}
                      </div>
                    </TableCell>
                    {hasComponents ?
                      <>
                        {kinds.includes("THEORY") && (
                          <TableCell>
                            <ScoreInput
                              control={control}
                              disabled={!editable}
                              index={index}
                              name="theoryMarks"
                              paperId={paper.id}
                            />
                          </TableCell>
                        )}
                        {kinds.includes("PRACTICAL") && (
                          <TableCell>
                            <ScoreInput
                              control={control}
                              disabled={!editable}
                              index={index}
                              name="practicalMarks"
                              paperId={paper.id}
                            />
                          </TableCell>
                        )}
                        {kinds.includes("INTERNAL") && (
                          <TableCell>
                            <ScoreInput
                              control={control}
                              disabled={!editable}
                              index={index}
                              name="internalMarks"
                              paperId={paper.id}
                            />
                          </TableCell>
                        )}
                      </>
                    : <TableCell>
                        <ScoreInput
                          control={control}
                          disabled={!editable}
                          index={index}
                          name="totalMarks"
                          paperId={paper.id}
                        />
                      </TableCell>
                    }
                    <TableCell>
                      <Controller
                        name={`rows.${index}.state`}
                        control={control}
                        render={({ field: stateField, fieldState }) => (
                          <Field data-invalid={fieldState.invalid}>
                            <NativeSelect
                              value={String(stateField.value)}
                              onChange={stateField.onChange}
                              onBlur={stateField.onBlur}
                              disabled={!editable}
                              aria-label={`State for ${source.studentName}`}>
                              <NativeSelectOption value="SCORED">
                                Scored
                              </NativeSelectOption>
                              <NativeSelectOption value="ABSENT">
                                Absent
                              </NativeSelectOption>
                              <NativeSelectOption value="EXEMPT">
                                Exempt
                              </NativeSelectOption>
                            </NativeSelect>
                            <FieldError errors={[fieldState.error]} />
                          </Field>
                        )}
                      />
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{source.status}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        {rows.length === 0 ?
          <Empty className="border-0 p-6">
            <EmptyHeader>
              <EmptyTitle>
                No students in scope for this paper. Check enrollment and stream
                picks. Check unenrolled queue on Enrollments page.
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        : !hasDraft ?
          <Empty className="border-0 p-6">
            <EmptyHeader>
              <EmptyTitle>
                No draft marks left to submit. All rows are locked or approved.
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        : null}
        {errors.root ?
          <Alert variant="destructive">
            <AlertDescription>{errors.root.message}</AlertDescription>
          </Alert>
        : null}
        {feedback ?
          <Alert variant="destructive">
            <AlertDescription>{feedback}</AlertDescription>
          </Alert>
        : null}
        <div className="flex flex-wrap gap-2">
          <span className="flex flex-col gap-1">
            <Button
              type="submit"
              disabled={!canWrite || !editable || !isDirty || isSubmitting}
              title={
                !canWrite ? "Ask an administrator for access."
                : !editable ?
                  "Locked. Ask an admin to unlock to edit."
                : undefined
              }
              aria-describedby={
                !canWrite || !editable ?
                  `marks-save-note-${paper.id}`
                : undefined
              }>
              {isSubmitting ?
                <>
                  <Loader2Icon
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  Saving
                </>
              : "Save marks"}
            </Button>
            {!canWrite || !editable ?
              <span
                id={`marks-save-note-${paper.id}`}
                className="text-muted-foreground text-xs">
                {!canWrite ?
                  "Ask an administrator for access."
                : "Locked. Ask an admin to unlock to edit."}
              </span>
            : null}
          </span>
        </div>
      </form>
      <Card>
        <CardContent className="flex flex-col gap-3">
          <span className="font-medium">Submit and reopen</span>
          {pending.length === 0 ?
            <span className="text-muted-foreground text-sm">
              No pending approvals for this paper.
            </span>
          : pending.map((approval) => (
              <div
                key={approval.id}
                className="flex flex-col gap-2 rounded-xl border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm">
                  {approval.action.replace(/_/g, " ")}, {approval.status}
                </span>
                <div className="flex flex-wrap gap-2">
                  {approval.status === "PENDING" ?
                    <span className="flex flex-col gap-1">
                      <span className="flex flex-wrap gap-2">
                        <Button
                          disabled={!canWrite || busy}
                          onClick={() => runDecide(approval, "APPROVE")}
                          size="sm"
                          type="button"
                          variant="outline"
                          title={
                            !canWrite ?
                              "Ask an administrator for access."
                            : "Approve these marks"
                          }
                          aria-describedby={
                            !canWrite && !busy ?
                              `marks-decide-note-${approval.id}`
                            : undefined
                          }>
                          {busy ?
                            <>
                              <Loader2Icon
                                aria-hidden="true"
                                className="animate-spin"
                              />
                              Working
                            </>
                          : "Approve"}
                        </Button>
                        <Button
                          disabled={!canWrite || busy}
                          onClick={() => runDecide(approval, "REJECT")}
                          size="sm"
                          type="button"
                          variant="outline"
                          title={
                            !canWrite ?
                              "Ask an administrator for access."
                            : "Reject these marks"
                          }
                          aria-describedby={
                            !canWrite && !busy ?
                              `marks-decide-note-${approval.id}`
                            : undefined
                          }>
                          Reject
                        </Button>
                      </span>
                      {!canWrite && !busy ?
                        <span
                          id={`marks-decide-note-${approval.id}`}
                          className="text-muted-foreground text-xs">
                          Ask an administrator for access.
                        </span>
                      : null}
                    </span>
                  : null}
                  {approval.status === "APPROVED" ?
                    <span className="flex flex-col gap-1">
                      <Button
                        disabled={!canWrite || busy}
                        onClick={() => runApply(approval)}
                        size="sm"
                        type="button"
                        variant="outline"
                        title={
                          !canWrite ?
                            "Ask an administrator for access."
                          : "Apply this approval"
                        }
                        aria-describedby={
                          !canWrite && !busy ?
                            `marks-apply-note-${approval.id}`
                          : undefined
                        }>
                        {busy ?
                          <>
                            <Loader2Icon
                              aria-hidden="true"
                              className="animate-spin"
                            />
                            Working
                          </>
                        : "Apply"}
                      </Button>
                      {!canWrite && !busy ?
                        <span
                          id={`marks-apply-note-${approval.id}`}
                          className="text-muted-foreground text-xs">
                          Ask an administrator for access.
                        </span>
                      : null}
                    </span>
                  : null}
                </div>
              </div>
            ))
          }
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field className="w-full sm:max-w-sm">
              <FieldLabel htmlFor={`reopen-${paper.id}`}>
                Reopen reason
              </FieldLabel>
              <Input
                id={`reopen-${paper.id}`}
                value={reopenReason}
                onChange={(event) => setReopenReason(event.target.value)}
                placeholder="Why locked marks need edits"
                autoComplete="off"
                maxLength={500}
                disabled={!canWrite}
              />
            </Field>
            <span className="flex flex-col gap-1">
              <Button
                disabled={
                  !canWrite || busy || reopenReason.trim() === "" || !hasLocked
                }
                onClick={runReopen}
                size="sm"
                type="button"
                variant="outline"
                title={
                  !canWrite ? "Ask an administrator for access."
                  : !hasLocked ?
                    "No locked marks need reopening"
                  : undefined
                }
                aria-describedby={
                  !canWrite && !busy ?
                    `marks-reopen-note-${paper.id}`
                  : undefined
                }>
                Request reopen
              </Button>
              {!canWrite && !busy ?
                <span
                  id={`marks-reopen-note-${paper.id}`}
                  className="text-muted-foreground text-xs">
                  Ask an administrator for access.
                </span>
              : null}
            </span>
          </div>
          {!hasLocked ?
            <p className="text-muted-foreground text-xs">
              No locked marks need reopening. Submit draft marks first.
            </p>
          : null}
        </CardContent>
      </Card>
    </div>
  );
};

export default MarksEntryGrid;
