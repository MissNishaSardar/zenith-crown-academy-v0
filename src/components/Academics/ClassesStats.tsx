"use client";

import { Card, CardContent } from "@/components/shadcnui/card";

export type ClassesStatsData = {
  capacity: number;
  enrolled: number;
  needsSetupCount: number;
  totalClasses: number;
  totalSections: number;
};

type ClassesStatsProps = {
  active: boolean;
  onToggleSetup: () => void;
  stats: ClassesStatsData;
};

const statValueClass =
  "text-foreground text-2xl font-bold tracking-tight whitespace-nowrap";

const ClassesStats = ({ active, onToggleSetup, stats }: ClassesStatsProps) => (
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    <Card>
      <CardContent>
        <span className={statValueClass}>{stats.totalClasses}</span>
        <span className="text-muted-foreground text-sm">Classes</span>
      </CardContent>
    </Card>
    <Card>
      <CardContent>
        <span className={statValueClass}>{stats.totalSections}</span>
        <span className="text-muted-foreground text-sm">Sections</span>
      </CardContent>
    </Card>
    <Card>
      <CardContent>
        <span className={statValueClass}>
          {stats.enrolled} of {stats.capacity}
        </span>
        <span className="text-muted-foreground text-sm">Seats filled</span>
      </CardContent>
    </Card>
    <Card
      aria-label="Filter to classes that need setup"
      aria-pressed={active}
      className={
        active ? "cursor-pointer ring-2 ring-amber-500/60" : "cursor-pointer"
      }
      onClick={onToggleSetup}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onToggleSetup();
        }
      }}
      role="button"
      tabIndex={0}>
      <CardContent>
        <span
          className={`${statValueClass} text-amber-600 dark:text-amber-400`}>
          {stats.needsSetupCount}
        </span>
        <span className="text-muted-foreground text-sm">
          Classes need setup, select to filter
        </span>
      </CardContent>
    </Card>
  </div>
);

export default ClassesStats;
