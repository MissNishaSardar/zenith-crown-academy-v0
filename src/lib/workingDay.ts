export const toISODateUTC = (value: Date): string =>
  value.toISOString().slice(0, 10);

export const addDaysUTC = (key: string, days: number): string => {
  const cursor = new Date(`${key}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return toISODateUTC(cursor);
};

export const weekdayUTC = (key: string): number =>
  new Date(`${key}T00:00:00Z`).getUTCDay();

export const todayKeyUTC = (now: Date = new Date()): string => {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export type WorkingDayType = "HOLIDAY" | "EXAM_BREAK" | "WORKING_SATURDAY";

export const isBlockedType = (type: string | null | undefined): boolean =>
  type === "HOLIDAY" || type === "EXAM_BREAK";

export const stepBackToWeekday = (key: string): string => {
  let cursor = key;
  if (weekdayUTC(cursor) === 6) {
    cursor = addDaysUTC(cursor, -1);
  } else if (weekdayUTC(cursor) === 0) {
    cursor = addDaysUTC(cursor, -2);
  }
  for (let step = 0; step < 14; step += 1) {
    const weekday = weekdayUTC(cursor);
    if (weekday === 0 || weekday === 6) {
      cursor = addDaysUTC(cursor, -1);
      continue;
    }
    break;
  }
  return cursor;
};
