export type ClassOverviewRow = {
  band: string;
  capacity: number;
  enrolled: number;
  fixCount: number;
  hasTeacher: boolean;
  id: string;
  name: string;
  order: number;
  sectionCount: number;
  subjectCount: number;
};

type SeatMeterProps = {
  capacity: number;
  enrolled: number;
};

const SeatMeter = ({ capacity, enrolled }: SeatMeterProps) => {
  const percent = Math.min(
    capacity > 0 ? Math.round((enrolled / capacity) * 100) : 0,
    100,
  );
  const hot = percent >= 95;
  return (
    <span className="flex min-w-36 items-center gap-2">
      <span
        aria-hidden="true"
        className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
        <span
          className={
            hot ?
              "block h-full rounded-full bg-amber-500"
            : "block h-full rounded-full bg-emerald-500"
          }
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="text-muted-foreground text-sm whitespace-nowrap tabular-nums">
        {enrolled} of {capacity}
      </span>
    </span>
  );
};

export default SeatMeter;
