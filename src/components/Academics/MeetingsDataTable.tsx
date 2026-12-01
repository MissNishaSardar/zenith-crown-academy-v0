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
import DatePickerField from "@/components/Layout/DatePickerField";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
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
import { meetingSchema, type meetingType } from "@/lib/zodSchema";
import {
  createMeeting,
  searchMeetingUsers,
  syncMeetingAttendance,
  updateMeeting,
} from "@/server/academics/meetingActions";

export type MeetingAttendeeRow = {
  present: boolean | null;
  userId: string;
  userName: string;
};

export type MeetingRow = {
  agenda: string;
  attendeeCount: number;
  attendees: MeetingAttendeeRow[];
  createdBy: string;
  id: string;
  location: string;
  minutes: string;
  minutesStatus: string;
  pendingCount: number;
  presentCount: number;
  scheduledAt: string;
  scheduledAtKey: string;
  title: string;
};

export type MeetingUserOption = {
  email: string;
  id: string;
  name: string;
  role: string;
};

type MeetingsDataTableProps = {
  canManage: boolean;
  currentUserId?: string;
  dir: string;
  mineOnly: boolean;
  page: number;
  rows: MeetingRow[];
  sort: string;
  total: number;
  totalPages: number;
  users: MeetingUserOption[];
};

const meetingHelper = legacyCreateColumnHelper<MeetingRow>();

const roleFilterOptions = [
  "all",
  "principal",
  "vice_principal",
  "administrator",
  "teacher",
  "office_staff",
  "accountant",
  "librarian",
  "student",
  "parent",
  "owner",
];

const statusLabel = (present: boolean | null): string =>
  present === true ? "Present"
  : present === false ? "Absent"
  : "Pending";

const CreateMeetingDialog = ({ users }: { users: MeetingUserOption[] }) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<MeetingUserOption[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [results, setResults] = useState<MeetingUserOption[]>(
    users.slice(0, 30),
  );
  const [searching, setSearching] = useState(false);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<meetingType>({
    defaultValues: {
      agenda: "",
      attendeeIds: [],
      inviteNote: "",
      location: "",
      scheduledAt: "",
      title: "",
    },
    mode: "all",
    resolver: zodResolver(meetingSchema),
  });

  const openCreateDialog = () => {
    reset({
      agenda: "",
      attendeeIds: [],
      inviteNote: "",
      location: "",
      scheduledAt: "",
      title: "",
    });
    setSelected([]);
    setQuery("");
    setRole("all");
    setResults(users.slice(0, 30));
    setOpen(true);
  };

  const runCreateSearch = async (nextQuery: string, nextRole: string) => {
    setSearching(true);
    const result = await searchMeetingUsers({
      query: nextQuery,
      role: nextRole,
    });
    if (result.ok) setResults(result.users);
    setSearching(false);
  };

  const handleCreateQuery = (value: string) => {
    setQuery(value);
    void runCreateSearch(value, role);
  };

  const handleCreateRole = (value: string) => {
    setRole(value);
    void runCreateSearch(query, value);
  };

  const toggleSelect = (user: MeetingUserOption) => {
    setSelected((prev) =>
      prev.some((row) => row.id === user.id) ?
        prev.filter((row) => row.id !== user.id)
      : [...prev, user].slice(0, 200),
    );
  };

  const onSubmit = async (values: meetingType) => {
    const result = await withMinimumLoad(
      createMeeting({ ...values, attendeeIds: selected.map((row) => row.id) }),
    );
    if (!result.ok) {
      if (result.errors.root) setError("root", { message: result.errors.root });
      if (result.errors.title)
        setError("title", { message: result.errors.title });
      if (result.errors.scheduledAt)
        setError("scheduledAt", { message: result.errors.scheduledAt });
      if (result.errors.location)
        setError("location", { message: result.errors.location });
      if (result.errors.agenda)
        setError("agenda", { message: result.errors.agenda });
      return;
    }
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}>
      <Button
        onClick={openCreateDialog}
        type="button">
        New meeting
      </Button>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New meeting</DialogTitle>
          <DialogDescription>
            Only principal, vice principal and administrator can create
            meetings. New picks start as Pending.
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
                    placeholder="Staff meeting"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="scheduledAt"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Date</FieldLabel>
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
              name="location"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Location</FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Room 12"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="agenda"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Agenda</FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Admissions and timetable"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="inviteNote"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>
                    Invite note (optional)
                  </FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Bring reports"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          </FieldGroup>
          <div className="mt-5 rounded-xl border px-3.5 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field className="flex-1">
                <FieldLabel htmlFor="new-meeting-search">
                  Find members
                </FieldLabel>
                <Input
                  id="new-meeting-search"
                  value={query}
                  onChange={(event) => handleCreateQuery(event.target.value)}
                  placeholder="Type name or email"
                  autoComplete="off"
                />
              </Field>
              <Field className="w-full sm:w-44">
                <FieldLabel htmlFor="new-meeting-role">Role</FieldLabel>
                <NativeSelect
                  id="new-meeting-role"
                  value={role}
                  onChange={(event) => handleCreateRole(event.target.value)}>
                  {roleFilterOptions.map((option) => (
                    <NativeSelectOption
                      key={option}
                      value={option}>
                      {option === "all" ?
                        "All roles"
                      : option.replace(/_/g, " ")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <p className="text-muted-foreground mt-2 text-xs">
              {searching ? "Searching" : `${results.length} found`} .{" "}
              {selected.length} selected. New picks start as Pending and get a
              targeted MEETING notice.
            </p>
            {selected.length === 0 ?
              <p className="text-muted-foreground bg-muted mt-2 rounded-lg px-3 py-2 text-xs">
                No one selected yet. You can save as a draft, but no notice will
                go out until you add members in Attendance.
              </p>
            : null}
            <ul className="mt-3 flex max-h-56 flex-col gap-1.5 overflow-y-auto">
              {results.map((user) => {
                const isSelected = selected.some((row) => row.id === user.id);
                return (
                  <li
                    key={user.id}
                    className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {user.name}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {user.email} . {user.role.replace(/_/g, " ")}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? "default" : "outline"}
                      onClick={() => toggleSelect(user)}>
                      {isSelected ? "Selected" : "Select"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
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
              disabled={(!isDirty && selected.length === 0) || isSubmitting}>
              {isSubmitting ?
                <>
                  <Loader2Icon
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  Saving
                </>
              : "Save meeting"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const EditMeetingDialog = ({ meeting }: { meeting: MeetingRow }) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<meetingType>({
    defaultValues: {
      agenda: meeting.agenda,
      id: meeting.id,
      location: meeting.location,
      minutes: meeting.minutes,
      scheduledAt: meeting.scheduledAtKey,
      title: meeting.title,
    },
    mode: "all",
    resolver: zodResolver(meetingSchema),
  });

  useEffect(() => {
    if (open) {
      reset({
        agenda: meeting.agenda,
        id: meeting.id,
        location: meeting.location,
        minutes: meeting.minutes,
        scheduledAt: meeting.scheduledAtKey,
        title: meeting.title,
      });
    }
  }, [open, meeting, reset]);

  const onSubmit = async (values: meetingType) => {
    const result = await withMinimumLoad(updateMeeting(values));
    if (!result.ok) {
      if (result.errors.root) setError("root", { message: result.errors.root });
      if (result.errors.minutes)
        setError("minutes", { message: result.errors.minutes });
      if (result.errors.title)
        setError("title", { message: result.errors.title });
      if (result.errors.scheduledAt)
        setError("scheduledAt", { message: result.errors.scheduledAt });
      return;
    }
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}>
      <Button
        onClick={() => setOpen(true)}
        size="sm"
        type="button"
        variant="outline">
        Edit
      </Button>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit {meeting.title}</DialogTitle>
          <DialogDescription>
            Minutes stay open until every invitee is marked Present or Absent.
            Current is {meeting.presentCount} present of {meeting.attendeeCount}{" "}
            with {meeting.pendingCount} pending. People are managed in
            Attendance, not here.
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
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="scheduledAt"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Date</FieldLabel>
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
              name="location"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Location</FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="agenda"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Agenda</FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="minutes"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Minutes</FieldLabel>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    id={field.name}
                    type="text"
                    autoComplete="off"
                    placeholder="Leave empty until attendance is complete"
                    aria-invalid={fieldState.invalid}
                  />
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
              : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const AttendeesDialog = ({ meeting }: { meeting: MeetingRow }) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [marks, setMarks] = useState<
    Map<string, { present: boolean | null; userName: string }>
  >(new Map());
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [results, setResults] = useState<MeetingUserOption[]>([]);
  const [searching, setSearching] = useState(false);

  const initialKey = meeting.attendees
    .map(
      (row) =>
        `${row.userId}:${
          row.present === null ? "pending"
          : row.present ? "present"
          : "absent"
        }`,
    )
    .sort()
    .join("|");

  const openAttendanceDialog = () => {
    const next = new Map<
      string,
      { present: boolean | null; userName: string }
    >();
    for (const row of meeting.attendees)
      next.set(row.userId, { present: row.present, userName: row.userName });
    setMarks(next);
    setSaveError(null);
    setConfirmClose(false);
    setQuery("");
    setRole("all");
    setResults([]);
    setOpen(true);
  };

  const runAttendanceSearch = async (
    nextQuery: string,
    nextRole: string,
    currentMarks: Map<string, { present: boolean | null; userName: string }>,
  ) => {
    if (nextQuery.trim() === "") {
      return;
    }
    setSearching(true);
    const result = await searchMeetingUsers({
      query: nextQuery,
      role: nextRole,
    });
    if (result.ok) {
      setResults(result.users.filter((user) => !currentMarks.has(user.id)));
    }
    setSearching(false);
  };

  const currentKey = [...marks.entries()]
    .map(
      ([userId, value]) =>
        `${userId}:${
          value.present === null ? "pending"
          : value.present ? "present"
          : "absent"
        }`,
    )
    .sort()
    .join("|");
  const hasChanged = currentKey !== initialKey;

  const setStatus = (userId: string, present: boolean | null) => {
    setMarks((prev) => {
      const next = new Map(prev);
      const existing = next.get(userId);
      if (existing) next.set(userId, { ...existing, present });
      return next;
    });
  };

  const removeRow = (userId: string) => {
    setMarks((prev) => {
      const next = new Map(prev);
      next.delete(userId);
      return next;
    });
  };

  const addUser = (user: MeetingUserOption) => {
    setMarks((prev) => {
      const next = new Map(prev);
      next.set(user.id, { present: null, userName: user.name });
      return next;
    });
    setQuery("");
  };

  const handleClose = () => {
    if (hasChanged && !saving) {
      setConfirmClose(true);
      return;
    }
    setOpen(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    const payload = {
      marks: [...marks.entries()].map(([userId, value]) => ({
        present: value.present,
        userId,
      })),
      meetingId: meeting.id,
    };
    const result = await withMinimumLoad(syncMeetingAttendance(payload));
    setSaving(false);
    if (!result.ok) {
      setSaveError(
        result.errors.marks ??
          result.errors.meetingId ??
          result.errors.root ??
          "Could not save attendance.",
      );
      return;
    }
    setOpen(false);
    router.refresh();
  };

  const pendingCount = [...marks.values()].filter(
    (row) => row.present === null,
  ).length;
  const presentCount = [...marks.values()].filter(
    (row) => row.present === true,
  ).length;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            handleClose();
            return;
          }
          setOpen(next);
        }}>
        <Button
          onClick={openAttendanceDialog}
          size="sm"
          type="button"
          variant="outline">
          Attendance
        </Button>
        <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Attendance for {meeting.title}</DialogTitle>
            <DialogDescription>
              {presentCount} present of {marks.size} invited with {pendingCount}{" "}
              pending. Minutes close only after every invitee is Present or
              Absent.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-2 rounded-md border px-3.5 py-3 text-sm">
            {marks.size === 0 ?
              <li className="text-muted-foreground">
                No invitees yet. Search below to add the first members.
              </li>
            : null}
            {[...marks.entries()].map(([userId, value]) => (
              <li
                key={userId}
                className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {value.userName}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    {statusLabel(value.present)}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={value.present === null ? "default" : "outline"}
                    onClick={() => setStatus(userId, null)}>
                    Pending
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={value.present === true ? "default" : "outline"}
                    onClick={() => setStatus(userId, true)}>
                    Present
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={value.present === false ? "default" : "outline"}
                    onClick={() => setStatus(userId, false)}>
                    Absent
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => removeRow(userId)}>
                    Remove
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl border px-3.5 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field className="flex-1">
                <FieldLabel htmlFor={`${meeting.id}-add-search`}>
                  Add more members
                </FieldLabel>
                <Input
                  id={`${meeting.id}-add-search`}
                  value={query}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuery(value);
                    setResults([]);
                    void runAttendanceSearch(value, role, marks);
                  }}
                  placeholder="Type name or email"
                  autoComplete="off"
                />
              </Field>
              <Field className="w-full sm:w-44">
                <FieldLabel htmlFor={`${meeting.id}-add-role`}>Role</FieldLabel>
                <NativeSelect
                  id={`${meeting.id}-add-role`}
                  value={role}
                  onChange={(event) => {
                    const value = event.target.value;
                    setRole(value);
                    void runAttendanceSearch(query, value, marks);
                  }}>
                  {roleFilterOptions.map((option) => (
                    <NativeSelectOption
                      key={option}
                      value={option}>
                      {option === "all" ?
                        "All roles"
                      : option.replace(/_/g, " ")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <p className="text-muted-foreground mt-2 text-xs">
              {query.trim() === "" ?
                "Type to search."
              : searching ?
                "Searching"
              : `${results.length} found`}{" "}
              . New adds start as Pending and get notified.
            </p>
            {results.length > 0 ?
              <ul className="mt-2 flex max-h-44 flex-col gap-1.5 overflow-y-auto">
                {results.map((user) => (
                  <li
                    key={user.id}
                    className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {user.name}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {user.email} . {user.role.replace(/_/g, " ")}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addUser(user)}>
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            : null}
          </div>
          {saveError ?
            <Alert variant="destructive">
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          : null}
          <DialogFooter className="mt-5">
            <Button
              onClick={handleClose}
              type="button"
              variant="outline">
              Close
            </Button>
            <Button
              type="button"
              disabled={!hasChanged || saving}
              onClick={handleSave}>
              {saving ?
                <>
                  <Loader2Icon
                    aria-hidden="true"
                    className="animate-spin"
                  />
                  Saving
                </>
              : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={confirmClose}
        onOpenChange={setConfirmClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard unsaved attendance</DialogTitle>
            <DialogDescription>
              You have unsaved Present, Absent, or Remove changes. Save them or
              discard.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirmClose(false);
                setOpen(false);
              }}>
              Discard
            </Button>
            <Button
              type="button"
              onClick={async () => {
                setConfirmClose(false);
                await handleSave();
              }}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

const MeetingsDataTable = ({
  canManage,
  currentUserId,
  dir,
  mineOnly,
  page,
  rows,
  sort,
  total,
  totalPages,
  users,
}: MeetingsDataTableProps) => {
  const router = useRouter();
  const pathname = usePathname();

  const columns = meetingHelper.columns([
    meetingHelper.accessor("title", {
      cell: ({ getValue }) => <span className="font-medium">{getValue()}</span>,
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Title"
        />
      ),
    }),
    meetingHelper.accessor("scheduledAt", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: ({ column }) => (
        <DataTableSortButton
          column={column}
          label="Date"
        />
      ),
    }),
    meetingHelper.accessor("location", {
      cell: ({ getValue }) => <span>{getValue() || "No location"}</span>,
      header: "Location",
    }),
    meetingHelper.accessor("attendeeCount", {
      cell: ({ row }) => (
        <span>
          {row.original.presentCount} of {row.original.attendeeCount} present
          {row.original.pendingCount > 0 ?
            ` (${row.original.pendingCount} pending)`
          : ""}
        </span>
      ),
      header: "Attendance",
    }),
    meetingHelper.accessor("minutesStatus", {
      cell: ({ getValue }) => <span>{getValue()}</span>,
      header: "Minutes",
    }),
    meetingHelper.accessor("createdBy", {
      cell: ({ getValue }) => (
        <span className="text-muted-foreground">{getValue()}</span>
      ),
      header: "Created by",
    }),
    meetingHelper.display({
      cell: ({ row }) => {
        if (canManage) {
          return (
            <span className="flex flex-col gap-2">
              <EditMeetingDialog meeting={row.original} />
              <AttendeesDialog meeting={row.original} />
            </span>
          );
        }
        const own = row.original.attendees.find(
          (attendee) => attendee.userId === currentUserId,
        );
        return (
          <span className="text-muted-foreground text-xs">
            {own ?
              `Invited . ${statusLabel(own.present)}`
            : "Ask a principal for changes."}
          </span>
        );
      },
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

  const toggleMine = () => {
    const params = new URLSearchParams(window.location.search);
    if (mineOnly) {
      params.delete("mine");
    } else {
      params.set("mine", "1");
    }
    params.set("page", "1");
    router.replace(`${pathname}?${params.toString()}` as Route);
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canManage ?
          <Button
            type="button"
            variant="outline"
            onClick={toggleMine}>
            {mineOnly ? "Show all" : "My invitations"}
          </Button>
        : null}
        {canManage ?
          <CreateMeetingDialog users={users} />
        : null}
      </div>
      <div className="overflow-hidden rounded-xl border">
        <div className="px-4 py-3">
          <h2 className="text-foreground text-base font-semibold">Meetings</h2>
          <p className="text-muted-foreground text-sm">
            Showing {rows.length} of {total} meetings. Minutes close only after
            full attendance is marked.
          </p>
        </div>
        <DataTable
          emptyMessage="No meetings yet. Principals can create the first meeting."
          minWidthClass="min-w-[860px]"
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

export default MeetingsDataTable;
