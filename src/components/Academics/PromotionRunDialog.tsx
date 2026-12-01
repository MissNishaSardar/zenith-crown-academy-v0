"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { Route } from "next";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { getCoreRowModel, useLegacyTable } from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";

import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Badge } from "@/components/shadcnui/badge";
import { Button } from "@/components/shadcnui/button";
import { Card, CardContent } from "@/components/shadcnui/card";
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
  promotionDecisionKindNames,
  promotionDecisionUpdateSchema,
  promotionRunSchema,
  type promotionDecisionUpdateType,
  type promotionRunType,
} from "@/lib/zodSchema";
import {
  applyPromotionRun,
  createPromotionRun,
  decidePromotionApply,
  getPromotionRunDetail,
  requestPromotionApply,
  updatePromotionDecision,
} from "@/server/academics/promotionActions";

export type PromotionRunRow = {
  approvalStatus: string;
  className: string;
  decisions: number;
  fromYearName: string;
  id: string;
  status: string;
  toYearName: string;
};

type Option = {
  id: string;
  name: string;
  order?: number;
  status?: string;
};

type SectionOption = {
  capacity: number;
  classId: string;
  id: string;
  name: string;
  yearId: string;
};

type StreamOption = {
  classId: string;
  id: string;
  name: string;
};

type RunDetail = Exclude<
  Awaited<ReturnType<typeof getPromotionRunDetail>>,
  { ok: false }
>["run"];

type Invite = {
  parentEmail: string | null;
  studentEmail: string | null;
  studentId: string;
  studentUsername: string | null;
};

const runHelper = legacyCreateColumnHelper<PromotionRunRow>();

const runColumnsBase = (
  onReview: (id: string, reviewing: boolean) => void,
  reviewingId: string | null,
) => [
  ...runHelper.columns([
    runHelper.accessor("className", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: "Class",
    }),
    runHelper.accessor("fromYearName", {
      cell: ({ getValue, row }) => (
        <span className="text-muted-foreground">
          {`${getValue()} to ${row.original.toYearName}`}
        </span>
      ),
      header: "Years",
    }),
    runHelper.accessor("status", {
      cell: ({ getValue }) => (
        <Badge
          className="w-fit whitespace-nowrap"
          variant="secondary">
          {getValue()}
        </Badge>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Status"
        />
      ),
    }),
    runHelper.accessor("approvalStatus", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Approval",
    }),
    runHelper.accessor("decisions", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Decisions",
    }),
  ]),
  {
    cell: ({ row }: { row: { original: PromotionRunRow } }) => (
      <Button
        disabled={reviewingId !== null}
        onClick={() => onReview(row.original.id, true)}
        size="sm"
        type="button"
        variant="outline">
        {reviewingId === row.original.id ? "Opening" : "Review"}
      </Button>
    ),
    header: "Review",
    id: "review",
  },
];

type PromotionRunsTableProps = {
  canApply: boolean;
  canCreate: boolean;
  canDecide: boolean;
  canRetry: boolean;
  classes: Option[];
  dir: string;
  page: number;
  rows: PromotionRunRow[];
  sections: SectionOption[];
  sort: string;
  streams: StreamOption[];
  total: number;
  totalPages: number;
  years: Option[];
};

export const PromotionRunsTable = ({
  canApply,
  canCreate,
  canDecide,
  canRetry,
  classes,
  dir,
  page,
  rows,
  sections,
  sort,
  streams,
  total,
  totalPages,
  years,
}: PromotionRunsTableProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<RunDetail | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const columns = useMemo(
    () =>
      runColumnsBase((id) => {
        void openReview(id);
      }, reviewingId),
    [reviewingId],
  );

  const table = useLegacyTable({
    autoResetPageIndex: false,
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
      if (first && (first.id !== "createdAt" || first.desc)) {
        params.set("sort", first.id);
        params.set("dir", first.desc ? "desc" : "asc");
      } else {
        params.delete("sort");
        params.delete("dir");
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

  const openReview = async (id: string) => {
    setReviewingId(id);
    setReviewError(null);
    try {
      const result = await withMinimumLoad(
        getPromotionRunDetail({ runId: id }),
      );
      if (!result.ok) {
        setReviewError(result.errors.root ?? "Could not open this run.");
        return;
      }
      setSelected(result.run);
    } catch {
      setReviewError("Could not open this run. Try again.");
    } finally {
      setReviewingId(null);
    }
  };

  const closeReview = () => {
    setSelected(null);
    setReviewError(null);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          Vice Principal stages runs. Principal approves. Apply writes next year
          enrollments only after approval.
        </p>
        <Button
          disabled={!canCreate}
          onClick={() => setCreateOpen(true)}
          title={
            canCreate ?
              "Stage a promotion run"
            : "Vice Principal or Principal only"
          }
          type="button">
          New promotion run
        </Button>
      </div>
      {reviewError ?
        <Alert variant="destructive">
          <AlertDescription>{reviewError}</AlertDescription>
        </Alert>
      : null}
      <div className="overflow-hidden rounded-xl border">
        <DataTable
          emptyMessage="No promotion runs match these filters."
          minWidthClass="min-w-[720px]"
          table={table}
        />
        <DataTablePagination
          onNext={() => goPage(Math.min(totalPages, page + 1))}
          onPrevious={() => goPage(Math.max(1, page - 1))}
          page={page}
          pageLabel={`Showing ${rows.length} of ${total} runs. Page ${page} of ${totalPages}.`}
          totalPages={totalPages}
        />
      </div>
      <CreateRunDialog
        classes={classes}
        onCreated={(runId) => {
          setCreateOpen(false);
          router.refresh();
          void openReview(runId);
        }}
        onOpenChange={setCreateOpen}
        open={createOpen}
        years={years}
      />
      {selected ?
        <PromotionRunDialog
          canApply={canApply}
          canDecide={canDecide}
          canRetry={canRetry}
          classes={classes}
          onClose={closeReview}
          run={selected}
          sections={sections}
          streams={streams}
        />
      : null}
    </div>
  );
};

const CreateRunDialog = ({
  classes,
  onCreated,
  onOpenChange,
  open,
  years,
}: {
  classes: Option[];
  onCreated: (runId: string) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  years: Option[];
}) => {
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<promotionRunType>({
    defaultValues: { classId: "", fromYearId: "", toYearId: "" },
    mode: "all",
    resolver: zodResolver(promotionRunSchema),
  });

  const sources = years.filter((row) => row.status === "CURRENT");
  const targets = years.filter((row) => row.status === "UPCOMING");

  const onSubmit = async (values: promotionRunType) => {
    const result = await withMinimumLoad(createPromotionRun(values));
    if (!result.ok) {
      if (result.errors.root) {
        setError("root", { message: result.errors.root });
      }
      for (const [field, message] of Object.entries(result.errors)) {
        if (field === "root" || !message) continue;
        setError(field as keyof promotionRunType, { message });
      }
      return;
    }
    reset();
    onCreated(result.run.id);
  };

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      open={open}>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Stage a promotion run</DialogTitle>
          <DialogDescription>
            One run per class. Targets suggest from pass plus 75 percent working
            day attendance. Nothing moves until approval and apply.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={handleSubmit(onSubmit)}>
          <FieldGroup>
            <Controller
              control={control}
              name="fromYearId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Source year</FieldLabel>
                  <NativeSelect
                    aria-invalid={fieldState.invalid}
                    id={field.name}
                    onBlur={field.onBlur}
                    onChange={field.onChange}
                    value={field.value}>
                    <NativeSelectOption value="">
                      Pick CURRENT year
                    </NativeSelectOption>
                    {sources.map((year) => (
                      <NativeSelectOption
                        key={year.id}
                        value={year.id}>
                        {year.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={control}
              name="toYearId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Target year</FieldLabel>
                  <NativeSelect
                    aria-invalid={fieldState.invalid}
                    id={field.name}
                    onBlur={field.onBlur}
                    onChange={field.onChange}
                    value={field.value}>
                    <NativeSelectOption value="">
                      Pick UPCOMING year
                    </NativeSelectOption>
                    {targets.map((year) => (
                      <NativeSelectOption
                        key={year.id}
                        value={year.id}>
                        {year.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              control={control}
              name="classId"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Class</FieldLabel>
                  <NativeSelect
                    aria-invalid={fieldState.invalid}
                    id={field.name}
                    onBlur={field.onBlur}
                    onChange={field.onChange}
                    value={field.value}>
                    <NativeSelectOption value="">
                      Pick a class
                    </NativeSelectOption>
                    {classes.map((schoolClass) => (
                      <NativeSelectOption
                        key={schoolClass.id}
                        value={schoolClass.id}>
                        {schoolClass.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          </FieldGroup>
          {errors.root ?
            <Alert variant="destructive">
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
          : null}
          <DialogFooter className="mt-5">
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline">
              Cancel
            </Button>
            <Button
              disabled={!isDirty || isSubmitting}
              type="submit">
              {isSubmitting ?
                <>
                  <Loader2Icon
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  Staging
                </>
              : "Stage run"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

type DecisionEditInitial = {
  decision: promotionDecisionUpdateType["decision"];
  reason: string;
  streamId: string;
  toClassId: string;
  toRoll: string;
  toSectionId: string;
};

const isDecisionField = (
  field: string,
): field is keyof promotionDecisionUpdateType =>
  (
    [
      "decision",
      "id",
      "reason",
      "streamId",
      "toClassId",
      "toRoll",
      "toSectionId",
    ] as const
  ).includes(field as keyof promotionDecisionUpdateType);

const DecisionEditForm = ({
  canSave,
  classes,
  decisionId,
  initial,
  onCancel,
  onSaved,
  sections,
  streams,
  toYearId,
}: {
  canSave: boolean;
  classes: Option[];
  decisionId: string;
  initial: DecisionEditInitial;
  onCancel: () => void;
  onSaved: () => void;
  sections: SectionOption[];
  streams: StreamOption[];
  toYearId: string;
}) => {
  const {
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isDirty, isSubmitted, isSubmitting },
  } = useForm<promotionDecisionUpdateType>({
    defaultValues: {
      decision: initial.decision,
      id: decisionId,
      reason: initial.reason === "" ? null : initial.reason,
      streamId: initial.streamId === "" ? null : initial.streamId,
      toClassId: initial.toClassId === "" ? null : initial.toClassId,
      toRoll: initial.toRoll === "" ? null : initial.toRoll,
      toSectionId: initial.toSectionId === "" ? null : initial.toSectionId,
    },
    mode: "all",
    resolver: zodResolver(promotionDecisionUpdateSchema),
  });

  const toClassId = watch("toClassId") ?? "";

  const targetSections = useMemo(
    () =>
      sections.filter(
        (row) =>
          row.yearId === toYearId &&
          ((typeof toClassId === "string" ? toClassId : "") === "" ||
            row.classId === toClassId),
      ),
    [sections, toYearId, toClassId],
  );

  const editClassOrder =
    classes.find((row) => row.id === (toClassId ?? ""))?.order ?? 0;
  const editSenior = editClassOrder >= 14;
  const editStreams = useMemo(
    () =>
      streams.filter(
        (row) => row.id && (!toClassId || row.classId === toClassId),
      ),
    [streams, toClassId],
  );

  const onSubmit = async (values: promotionDecisionUpdateType) => {
    const result = await withMinimumLoad(updatePromotionDecision(values));
    if (!result.ok) {
      if (result.errors.root) {
        setError("root", { message: result.errors.root });
      }
      for (const [field, message] of Object.entries(result.errors)) {
        if (field === "root" || !message) continue;
        if (isDecisionField(field)) {
          setError(field, { message });
        } else {
          setError("root", { message });
        }
      }
      return;
    }
    reset(values);
    onSaved();
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Controller
              control={control}
              name="decision"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                return (
                  <Field
                    className="sm:w-auto"
                    data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-decision">
                      Decision
                    </FieldLabel>
                    <NativeSelect
                      aria-invalid={showError}
                      id="promotion-decision"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        const next = event.target.value;
                        field.onChange(next);
                        if (next === "GRADUATED") {
                          setValue("toClassId", null, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          setValue("toSectionId", null, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          setValue("toRoll", null, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          setValue("streamId", null, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }
                      }}
                      value={field.value}>
                      {promotionDecisionKindNames.map((option) => (
                        <NativeSelectOption
                          key={option}
                          value={option}>
                          {option}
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
            <Controller
              control={control}
              name="toClassId"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                const graduated = watch("decision") === "GRADUATED";
                return (
                  <Field
                    className="sm:w-auto"
                    data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-toclass">
                      Target class
                    </FieldLabel>
                    <NativeSelect
                      aria-invalid={showError}
                      disabled={graduated}
                      id="promotion-toclass"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        field.onChange(
                          event.target.value === "" ? null : event.target.value,
                        );
                        setValue("streamId", null, { shouldDirty: true });
                        setValue("toSectionId", null, {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }}
                      value={field.value ?? ""}>
                      <NativeSelectOption value="">
                        Pick a class
                      </NativeSelectOption>
                      {classes.map((schoolClass) => (
                        <NativeSelectOption
                          key={schoolClass.id}
                          value={schoolClass.id}>
                          {schoolClass.name}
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
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Controller
              control={control}
              name="toSectionId"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                const graduated = watch("decision") === "GRADUATED";
                return (
                  <Field
                    className="sm:w-auto"
                    data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-tosection">
                      Target section
                    </FieldLabel>
                    <NativeSelect
                      aria-invalid={showError}
                      disabled={graduated}
                      id="promotion-tosection"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        field.onChange(
                          event.target.value === "" ? null : event.target.value,
                        );
                      }}
                      value={field.value ?? ""}>
                      <NativeSelectOption value="">
                        Pick a section
                      </NativeSelectOption>
                      {targetSections.map((section) => (
                        <NativeSelectOption
                          key={section.id}
                          value={section.id}>
                          {`${section.name} (cap ${section.capacity})`}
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
            <Controller
              control={control}
              name="toRoll"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                const graduated = watch("decision") === "GRADUATED";
                return (
                  <Field data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-toroll">
                      Target roll
                    </FieldLabel>
                    <Input
                      autoComplete="off"
                      aria-invalid={showError}
                      disabled={graduated}
                      id="promotion-toroll"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        field.onChange(event.target.value);
                      }}
                      value={field.value ?? ""}
                    />
                    {showError ?
                      <FieldError errors={[fieldState.error]} />
                    : null}
                  </Field>
                );
              }}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Controller
              control={control}
              name="streamId"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                const graduated = watch("decision") === "GRADUATED";
                return (
                  <Field
                    className="sm:w-auto"
                    data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-stream">
                      {editSenior ? "Stream" : "Stream (Class 11 and 12 only)"}
                    </FieldLabel>
                    <NativeSelect
                      aria-invalid={showError}
                      disabled={!editSenior || graduated}
                      id="promotion-stream"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        field.onChange(
                          event.target.value === "" ? null : event.target.value,
                        );
                      }}
                      value={field.value ?? ""}>
                      <NativeSelectOption value="">
                        {editSenior ? "Pick a stream" : "No stream"}
                      </NativeSelectOption>
                      {editStreams.map((stream) => (
                        <NativeSelectOption
                          key={stream.id}
                          value={stream.id}>
                          {stream.name}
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
            <Controller
              control={control}
              name="reason"
              render={({ field, fieldState }) => {
                const showError =
                  fieldState.invalid && (fieldState.isTouched || isSubmitted);
                return (
                  <Field data-invalid={showError}>
                    <FieldLabel htmlFor="promotion-reason">Reason</FieldLabel>
                    <Input
                      autoComplete="off"
                      aria-invalid={showError}
                      id="promotion-reason"
                      onBlur={field.onBlur}
                      onChange={(event) => {
                        field.onChange(event.target.value);
                      }}
                      placeholder="Required to hold back"
                      value={field.value ?? ""}
                    />
                    {showError ?
                      <FieldError errors={[fieldState.error]} />
                    : null}
                  </Field>
                );
              }}
            />
          </div>
          {errors.root ?
            <Alert variant="destructive">
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
          : null}
          <div className="flex justify-end gap-2">
            <Button
              onClick={onCancel}
              type="button"
              variant="outline">
              Cancel
            </Button>
            <Button
              disabled={!isDirty || isSubmitting || !canSave}
              type="submit">
              {isSubmitting ?
                <>
                  <Loader2Icon
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  Saving
                </>
              : "Save decision"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

const PromotionRunDialog = ({
  canApply,
  canDecide,
  canRetry,
  classes,
  onClose,
  run,
  sections,
  streams,
}: {
  canApply: boolean;
  canDecide: boolean;
  canRetry: boolean;
  classes: Option[];
  onClose: () => void;
  run: RunDetail;
  sections: SectionOption[];
  streams: StreamOption[];
}) => {
  const [detail, setDetail] = useState<RunDetail>(run);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [copied, setCopied] = useState(false);

  const refetch = async () => {
    const result = await withMinimumLoad(
      getPromotionRunDetail({ runId: detail.id }),
    );
    if (result.ok) {
      setDetail(result.run);
    } else {
      setError(result.errors.root ?? "Could not refresh this run.");
    }
  };

  const redacted = canRetry && !canApply;

  const startEdit = (decisionId: string) => {
    const row = detail.decisions.find((item) => item.id === decisionId);
    if (!row) return;
    setEditingId(decisionId);
    setError(null);
  };

  const finishEdit = async () => {
    setEditingId(null);
    await refetch();
  };

  const requestApply = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await withMinimumLoad(
        requestPromotionApply({ runId: detail.id }),
      );
      if (!result.ok) {
        setError(result.errors.root ?? result.errors.runId ?? "Try again.");
        return;
      }
      await refetch();
    } catch {
      setError("Could not request approval. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const decide = async (choice: "APPROVE" | "REJECT") => {
    if (!detail.approvalId) return;
    if (choice === "REJECT" && rejectReason.trim() === "") {
      setError("A reason is required to reject.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await withMinimumLoad(
        decidePromotionApply({
          decision: choice,
          id: detail.approvalId,
          reason: rejectReason.trim() === "" ? undefined : rejectReason.trim(),
        }),
      );
      if (!result.ok) {
        setError(result.errors.root ?? result.errors.decision ?? "Try again.");
        return;
      }
      setRejectReason("");
      await refetch();
    } catch {
      setError("Could not decide this request. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    setError(null);
    setInvites(null);
    try {
      const result = await withMinimumLoad(
        applyPromotionRun({ runId: detail.id }),
      );
      if (!result.ok) {
        setError(result.errors.root ?? result.errors.runId ?? "Try again.");
        return;
      }
      setInvites(result.invites);
      await refetch();
    } catch {
      setError("Could not apply this run. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const copyInvites = async () => {
    if (!invites) return;
    const text = invites
      .map(
        (invite) =>
          `${invite.studentId}: ${invite.studentUsername ?? invite.studentEmail ?? "pending"}${invite.parentEmail ? ` (parent ${invite.parentEmail})` : ""}`,
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Copy failed. Select the text by hand.");
    }
  };

  const editable =
    detail.status === "STAGED" ||
    detail.status === "FAILED" ||
    detail.status === "REJECTED";

  const editingRow =
    editingId === null ? null : (
      (detail.decisions.find((item) => item.id === editingId) ?? null)
    );

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {`${detail.className}: ${detail.fromYearName} to ${detail.toYearName}`}
          </DialogTitle>
          <DialogDescription>
            {`Status ${detail.status}. Approval ${detail.approvalStatus ?? "none"}. Nothing mutates enrollment until apply.`}
          </DialogDescription>
        </DialogHeader>
        {error ?
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        : null}
        <div className="overflow-hidden rounded-xl border">
          <DataTable
            emptyMessage="No decisions in this run."
            minWidthClass="min-w-[760px]"
            table={useLegacyTable({
              columns: legacyCreateColumnHelper<
                RunDetail["decisions"][number]
              >().columns([
                {
                  accessorKey: "studentName",
                  cell: ({ getValue, row }) =>
                    redacted ?
                      <span className="font-medium">
                        {row.original.studentId.slice(0, 8)}
                      </span>
                    : <span>
                        <span className="font-medium">
                          {getValue<string>()}
                        </span>
                        <span className="text-muted-foreground block text-xs">
                          {row.original.admissionNo}
                        </span>
                      </span>,
                  header: "Student",
                },
                {
                  accessorKey: "decision",
                  cell: ({ getValue }) => (
                    <Badge
                      className="w-fit whitespace-nowrap"
                      variant="secondary">
                      {getValue<string>()}
                    </Badge>
                  ),
                  header: "Decision",
                },
                {
                  accessorKey: "toClassName",
                  cell: ({ getValue, row }) => (
                    <span>
                      {getValue<string>() ?? "None"}
                      <span className="text-muted-foreground block text-xs">
                        {`${row.original.toSectionName ?? "No section"}, roll ${row.original.toRoll ?? "none"}`}
                      </span>
                    </span>
                  ),
                  header: "Target",
                },
                {
                  accessorKey: "attendanceRate",
                  cell: ({ getValue }) =>
                    redacted ?
                      <span className="text-muted-foreground">Hidden</span>
                    : <span>{`${((getValue<number>() ?? 0) / 100).toFixed(1)}%`}</span>,
                  header: "Attendance",
                },
                {
                  accessorKey: "passed",
                  cell: ({ getValue, row }) =>
                    redacted ?
                      <span className="text-muted-foreground">Hidden</span>
                    : <span className="text-muted-foreground">
                        {!row.original.passKnown ?
                          "Result pending"
                        : getValue<boolean>() ?
                          "Pass"
                        : "Below pass"}
                      </span>,
                  header: "Marks",
                },
                {
                  accessorKey: "reason",
                  cell: ({ getValue }) => (
                    <span className="text-muted-foreground">
                      {redacted ?
                        "Redacted"
                      : (getValue<string | null>() ?? "").slice(0, 60) || "None"
                      }
                    </span>
                  ),
                  header: "Reason",
                },
                {
                  cell:
                    redacted ?
                      () => null
                    : ({ row }) => (
                        <Button
                          disabled={!editable || busy}
                          onClick={() => startEdit(row.original.id)}
                          size="sm"
                          type="button"
                          variant="outline">
                          Edit
                        </Button>
                      ),
                  header: "Edit",
                  id: "edit",
                },
              ]),
              data: detail.decisions,
              getCoreRowModel: getCoreRowModel(),
              getRowId: (row) => row.id,
            })}
          />
        </div>
        {editingRow && !redacted ?
          <DecisionEditForm
            canSave={editable}
            classes={classes}
            decisionId={editingRow.id}
            initial={{
              decision:
                editingRow.decision as promotionDecisionUpdateType["decision"],
              reason: editingRow.reason ?? "",
              streamId: editingRow.streamId ?? "",
              toClassId: editingRow.toClassId ?? "",
              toRoll: editingRow.toRoll ?? "",
              toSectionId: editingRow.toSectionId ?? "",
            }}
            key={editingRow.id}
            onCancel={() => setEditingId(null)}
            onSaved={() => void finishEdit()}
            sections={sections}
            streams={streams}
            toYearId={detail.toYearId}
          />
        : null}
        {invites && invites.length > 0 && !redacted ?
          <Card>
            <CardContent className="flex flex-col gap-2">
              <span className="font-medium">Crossover logins, shown once</span>
              <span className="text-muted-foreground text-sm">
                Copy now. Usernames stay in the users list. No passwords or
                tokens are logged.
              </span>
              <ul className="text-sm">
                {invites.map((invite) => (
                  <li key={invite.studentId}>
                    {`${invite.studentUsername ?? invite.studentEmail ?? invite.studentId}${invite.parentEmail ? `, parent ${invite.parentEmail}` : ""}`}
                  </li>
                ))}
              </ul>
              <div>
                <Button
                  onClick={() => void copyInvites()}
                  size="sm"
                  type="button"
                  variant="outline">
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </CardContent>
          </Card>
        : null}
        {invites && invites.length > 0 && redacted ?
          <Card>
            <CardContent className="flex flex-col gap-2">
              <span className="font-medium">Applied with crossover logins</span>
              <span className="text-muted-foreground text-sm">
                {`${invites.length} logins provisioned. See the users list for identifiers.`}
              </span>
            </CardContent>
          </Card>
        : null}
        <DialogFooter className="mt-2 flex-col gap-2 sm:flex-row sm:justify-between">
          <div className="flex gap-2">
            {(
              (detail.status === "STAGED" ||
                detail.status === "FAILED" ||
                detail.status === "REJECTED") &&
              canApply
            ) ?
              <Button
                disabled={busy}
                onClick={() => void requestApply()}
                type="button"
                variant="outline">
                {busy ?
                  <>
                    <Loader2Icon
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    Requesting
                  </>
                : "Request approval"}
              </Button>
            : null}
            {detail.status === "SUBMITTED" && canDecide ?
              <>
                <Button
                  disabled={busy}
                  onClick={() => void decide("APPROVE")}
                  type="button">
                  {busy ?
                    <>
                      <Loader2Icon
                        aria-hidden="true"
                        className="animate-spin"
                      />
                      Approving
                    </>
                  : "Approve"}
                </Button>
                <Input
                  aria-label="Reject reason"
                  autoComplete="off"
                  onChange={(event) => setRejectReason(event.target.value)}
                  placeholder="Reject reason"
                  value={rejectReason}
                />
                <Button
                  disabled={busy}
                  onClick={() => void decide("REJECT")}
                  type="button"
                  variant="outline">
                  Reject
                </Button>
              </>
            : null}
            {(
              (detail.status === "APPROVED" ||
                (detail.status === "FAILED" && canRetry)) &&
              (canApply || canRetry)
            ) ?
              <Button
                disabled={busy}
                onClick={() => void apply()}
                type="button">
                {busy ?
                  <>
                    <Loader2Icon
                      aria-hidden="true"
                      className="animate-spin"
                    />
                    Applying
                  </>
                : "Apply run"}
              </Button>
            : null}
          </div>
          <Button
            onClick={onClose}
            type="button"
            variant="outline">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PromotionRunDialog;
