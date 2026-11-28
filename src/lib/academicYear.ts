export type AcademicYearLike = {
  endDate: Date | string;
  id: string;
  name: string;
  startDate: Date | string;
  status: string;
};

const toTime = (value: Date | string): number => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return Number.NaN;
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy.getTime();
};

export const resolveCurrentYear = <T extends AcademicYearLike>(
  years: T[],
  now: Date = new Date(),
): T | null => {
  if (years.length === 0) return null;
  const nowTime = toTime(now);
  if (!Number.isNaN(nowTime)) {
    const containing = years.filter((year) => {
      const start = toTime(year.startDate);
      const end = toTime(year.endDate);
      if (Number.isNaN(start) || Number.isNaN(end)) return false;
      return start <= nowTime && nowTime <= end;
    });
    if (containing.length > 0) {
      const current = containing.find((year) => year.status === "CURRENT");
      if (current) return current;
      return containing[0] ?? null;
    }
  }
  const flagged = years.find((year) => year.status === "CURRENT");
  if (flagged) return flagged;
  return years[0] ?? null;
};

export const isCurrentYearStale = <T extends AcademicYearLike>(
  years: T[],
  now: Date = new Date(),
): boolean => {
  const current = years.find((year) => year.status === "CURRENT");
  if (!current) return false;
  const nowTime = toTime(now);
  const start = toTime(current.startDate);
  const end = toTime(current.endDate);
  if (Number.isNaN(nowTime) || Number.isNaN(start) || Number.isNaN(end)) {
    return false;
  }
  return !(start <= nowTime && nowTime <= end);
};
