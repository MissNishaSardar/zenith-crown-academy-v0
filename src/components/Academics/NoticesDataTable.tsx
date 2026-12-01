"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import type { Route } from "next";
import { getCoreRowModel, useLegacyTable } from "@tanstack/react-table/legacy";
import { legacyCreateColumnHelper } from "@tanstack/react-table/legacy";
import DataTable, {
  DataTablePagination,
  DataTableSortButton,
} from "@/components/DataTable/DataTable";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Badge } from "@/components/shadcnui/badge";
import { Button } from "@/components/shadcnui/button";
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
import { NOTICE_REFRESH_EVENT } from "@/components/Layout/NoticeBell";
import {
  noticeTypeNames,
  noticeSchema,
  type noticeType,
} from "@/lib/zodSchema";
import { createNotice, markNoticeRead } from "@/server/academics/noticeActions";

export type NoticeRow = {
  body: string;
  className: string;
  created: string;
  createdBy: string;
  id: string;
  isUnread: boolean;
  title: string;
  type: string;
  yearName: string;
};

export type NoticeOption = {
  id: string;
  name: string;
};

type NoticesDataTableProps = {
  canPublish: boolean;
  classes: NoticeOption[];
  dir: string;
  hasFilter: boolean;
  page: number;
  rows: NoticeRow[];
  sort: string;
  total: number;
  totalPages: number;
  unreadCount: number;
  years: NoticeOption[];
};

const noticeHelper = legacyCreateColumnHelper<NoticeRow>();

const CreateNoticeDialog = ({
  classes,
  years,
}: {
  classes: NoticeOption[];
  years: NoticeOption[];
}) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<noticeType>({
    defaultValues: {
      body: "",
      classId: "",
      title: "",
      type: "GENERAL",
      yearId: "",
    },
    mode: "all",
    resolver: zodResolver(noticeSchema),
  });

  useEffect(() => {
    if (open) {
      reset({
        body: "",
        classId: "",
        title: "",
        type: "GENERAL",
        yearId: "",
      });
    }
  }, [open, reset]);

  const onSubmit = async (values: noticeType) => {
    const payload: noticeType = {
      body: values.body,
      classId: values.classId?.trim() ? values.classId.trim() : null,
      title: values.title,
      type: values.type,
      yearId: values.yearId?.trim() ? values.yearId.trim() : null,
    };
    const result = await withMinimumLoad(createNotice(payload));
    if (!result.ok) {
      if (result.errors.root) {
        setError("root", { message: result.errors.root });
      }
      if (result.errors.title) {
        setError("title", { message: result.errors.title });
      }
      if (result.errors.body) {
        setError("body", { message: result.errors.body });
      }
      if (result.errors.type) {
        setError("type", { message: result.errors.type });
      }
      if (result.errors.yearId) {
        setError("yearId", { message: result.errors.yearId });
      }
      if (result.errors.classId) {
        setError("classId", { message: result.errors.classId });
      }
      return;
    }
    setOpen(false);
    router.refresh();
    window.dispatchEvent(new Event(NOTICE_REFRESH_EVENT));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}>
      <Button
        onClick={() => setOpen(true)}
        type="button">
        New notice
      </Button>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New notice</DialogTitle>
          <DialogDescription>
            Only principal, vice principal and administrator can publish
            notices. Leave year and class empty for a school wide notice.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate>
          <FieldGroup>
            <Controller
              name="title"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Title</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Annual day on Friday"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="body"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Body</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Report at 9 am in the main hall"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="type"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Type</FieldLabel>
                  <NativeSelect
                    id={field.name}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={fieldState.invalid}>
                    {noticeTypeNames.map((option) => (
                      <NativeSelectOption
                        key={option}
                        value={option}>
                        {option.replace(/_/g, " ")}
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
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={fieldState.invalid}>
                    <NativeSelectOption value="">All years</NativeSelectOption>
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
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    aria-invalid={fieldState.invalid}>
                    <NativeSelectOption value="">
                      All classes
                    </NativeSelectOption>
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
          </FieldGroup>
          {errors.root ?
            <Alert variant="destructive">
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
              : "Publish notice"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const MarkReadButton = ({ noticeId }: { noticeId: string }) => {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const onMark = async () => {
    setPending(true);
    setFailed(false);
    const result = await withMinimumLoad(markNoticeRead({ noticeId }));
    setPending(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    router.refresh();
    window.dispatchEvent(new Event(NOTICE_REFRESH_EVENT));
  };

  return (
    <span className="flex flex-col gap-1">
      <Button
        onClick={onMark}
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
        : "Mark read"}
      </Button>
      {failed ?
        <span className="text-destructive text-xs">Could not save.</span>
      : null}
    </span>
  );
};

const NoticesDataTable = ({
  canPublish,
  classes,
  dir,
  hasFilter,
  page,
  rows,
  sort,
  total,
  totalPages,
  unreadCount,
  years,
}: NoticesDataTableProps) => {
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

  const columns = noticeHelper.columns([
    noticeHelper.accessor("title", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Title"
        />
      ),
    }),
    noticeHelper.accessor("type", {
      cell: ({ getValue }) => (
        <span>{String(getValue()).replace(/_/g, " ")}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Type"
        />
      ),
    }),
    noticeHelper.accessor("yearName", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Year",
    }),
    noticeHelper.accessor("className", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Class",
    }),
    noticeHelper.accessor("created", {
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
    noticeHelper.accessor("isUnread", {
      cell: ({ getValue }) =>
        getValue() ?
          <Badge>Unread</Badge>
        : <Badge variant="secondary">Read</Badge>,
      header: "Status",
    }),
    noticeHelper.display({
      cell: ({ row }) =>
        row.original.isUnread ?
          <MarkReadButton noticeId={row.original.id} />
        : <span className="text-muted-foreground text-xs">Done</span>,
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
      {canPublish ?
        <div className="flex justify-end">
          <CreateNoticeDialog
            classes={classes}
            years={years}
          />
        </div>
      : null}
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">Notices</h2>
          <p className="text-muted-foreground text-sm">
            Showing {rows.length} of {total} notices with {unreadCount} unread.
            Select a row to read the full body.
          </p>
        </div>
        <DataTable
          emptyMessage={
            hasFilter ?
              "No notices match these filters."
            : "No notices yet. Principals can publish the first notice."
          }
          isRowExpanded={(rowId) => expanded.includes(rowId)}
          minWidthClass="min-w-[860px]"
          onRowToggle={toggleRow}
          renderExpandedRow={(row) => (
            <span className="text-sm leading-relaxed">
              <span className="font-medium">Body: </span>
              {row.original.body}
              <span className="text-muted-foreground">
                {" "}
                From {row.original.createdBy}
              </span>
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

export default NoticesDataTable;
