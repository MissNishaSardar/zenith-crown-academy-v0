"use client";

import { Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/shadcnui/button";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import { Card, CardContent } from "@/components/shadcnui/card";
import { Field, FieldLabel } from "@/components/shadcnui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/shadcnui/native-select";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import {
  cloneYearStructure,
  getClonePreview,
} from "@/server/academics/cloneYearActions";

type YearOption = {
  id: string;
  name: string;
  status: string;
};

type CloneYearCardProps = {
  canClone: boolean;
  years: YearOption[];
};

type Preview = {
  canClone: boolean;
  missingTeachers: number;
  reason: string | null;
  sourceDays: number;
  sourceSections: number;
  targetDays: number;
  targetSections: number;
};

const CloneYearCard = ({ canClone, years }: CloneYearCardProps) => {
  const router = useRouter();
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const sources = years.filter(
    (row) => row.status === "CURRENT" || row.status === "CLOSED",
  );
  const targets = years.filter((row) => row.status === "UPCOMING");

  const pairReady = sourceId !== "" && targetId !== "" && sourceId !== targetId;

  const fetchPreview = (nextSource: string, nextTarget: string) => {
    if (!nextSource || !nextTarget || nextSource === nextTarget) {
      setPreview(null);
      setPreviewBusy(false);
      return;
    }
    setPreviewBusy(true);
    getClonePreview({ sourceYearId: nextSource, targetYearId: nextTarget })
      .then((result) => {
        if (result.ok) {
          setPreview(result.preview);
          setError(null);
        } else {
          setPreview(null);
          setError(
            result.errors.targetYearId ??
              result.errors.sourceYearId ??
              result.errors.root ??
              "Could not preview this clone.",
          );
        }
      })
      .catch(() => {
        setPreview(null);
        setError("Could not preview this clone. Try again.");
      })
      .finally(() => {
        setPreviewBusy(false);
      });
  };

  const onSourceChange = (value: string) => {
    setSourceId(value);
    setSummary(null);
    fetchPreview(value, targetId);
  };

  const onTargetChange = (value: string) => {
    setTargetId(value);
    setSummary(null);
    fetchPreview(sourceId, value);
  };

  const runClone = async () => {
    if (!sourceId || !targetId) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const result = await withMinimumLoad(
        cloneYearStructure({ sourceYearId: sourceId, targetYearId: targetId }),
      );
      if (!result.ok) {
        setError(
          result.errors.root ??
            result.errors.sourceYearId ??
            result.errors.targetYearId ??
            "Could not clone this year.",
        );
        return;
      }
      setSummary(
        `Cloned ${result.summary.sections} sections and ${result.summary.workingDays} calendar days. Skipped ${result.summary.skippedSections} sections and ${result.summary.skippedDays} days.`,
      );
      setSourceId("");
      setTargetId("");
      setPreview(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  if (sources.length === 0 || targets.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardContent className="sm:flex-row sm:items-end sm:gap-4">
        <Field className="flex-1">
          <FieldLabel htmlFor="years-clone-source">Clone from</FieldLabel>
          <NativeSelect
            id="years-clone-source"
            value={sourceId}
            onChange={(event) => onSourceChange(event.target.value)}>
            <NativeSelectOption value="">Pick source year</NativeSelectOption>
            {sources.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {`${row.name} (${row.status})`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="flex-1">
          <FieldLabel htmlFor="years-clone-target">Clone into</FieldLabel>
          <NativeSelect
            id="years-clone-target"
            value={targetId}
            onChange={(event) => onTargetChange(event.target.value)}>
            <NativeSelectOption value="">Pick UPCOMING year</NativeSelectOption>
            {targets.map((row) => (
              <NativeSelectOption
                key={row.id}
                value={row.id}>
                {row.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <span className="flex flex-col gap-1">
          <Button
            disabled={
              !canClone || !pairReady || busy || preview?.canClone === false
            }
            onClick={runClone}
            type="button"
            title={
              !canClone ? "Principal only"
              : !sourceId || !targetId ?
                "Pick a source and target year to clone"
              : undefined
            }>
            {busy ?
              <>
                <Loader2Icon
                  aria-hidden="true"
                  className="animate-spin"
                />
                Cloning
              </>
            : "Clone structure"}
          </Button>
          {!canClone ?
            <span className="text-muted-foreground text-xs">
              Principal only.
            </span>
          : null}
        </span>
      </CardContent>
      <p className="text-muted-foreground px-4 pb-4 text-xs">
        Copies sections with class teachers where still valid plus calendar days
        shifted to the target year. Streams and subjects are global and need no
        copy. Promotion runs stay blocked until the target year has sections.
      </p>
      {previewBusy ?
        <p className="text-muted-foreground px-4 pb-4 text-sm">
          Checking source and target years.
        </p>
      : preview ?
        <p className="text-muted-foreground px-4 pb-4 text-sm">
          {preview.canClone ?
            `Ready: ${preview.sourceSections} sections and ${preview.sourceDays} days to copy.`
          : (preview.reason ?? "This clone is blocked.")}
          {preview.missingTeachers > 0 ?
            ` ${preview.missingTeachers} section teacher rows need reassign.`
          : ""}
        </p>
      : null}
      {error ?
        <div className="px-4 pb-4">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      : null}
      {summary ?
        <p
          role="status"
          className="px-4 pb-4 text-sm">
          {summary}
        </p>
      : null}
    </Card>
  );
};

export default CloneYearCard;
