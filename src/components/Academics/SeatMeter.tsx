import { Progress } from "@/components/shadcnui/progress";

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
      <Progress
        aria-label={`${enrolled} of ${capacity} seats filled`}
        className={
          hot ?
            "flex-1 [&_[data-slot=progress-indicator]]:bg-amber-500"
          : "flex-1 [&_[data-slot=progress-indicator]]:bg-emerald-500"
        }
        value={percent}
      />
      <span className="text-muted-foreground text-sm whitespace-nowrap tabular-nums">
        {enrolled} of {capacity}
      </span>
    </span>
  );
};

export default SeatMeter;
