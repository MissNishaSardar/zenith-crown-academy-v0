import Link from "next/link";

import type { Route } from "next";
import { Card, CardContent } from "@/components/shadcnui/card";
import { Progress } from "@/components/shadcnui/progress";
import { dashboardRoute } from "@/lib/dashboard-nav";

export type RoleHomeCard = {
  count?: string | undefined;
  description?: string | undefined;
  href: string;
  progress?: { label: string; percent: number }[] | undefined;
  title: string;
};

const RoleHomeCards = ({
  cards,
  heading,
}: {
  cards: RoleHomeCard[];
  heading: string;
}) => {
  if (cards.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-foreground text-base font-semibold">{heading}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {cards.map((card) => (
          <Link
            key={`${card.href}-${card.title}`}
            href={dashboardRoute(card.href as Route)}
            className="focus-visible:ring-ring rounded-xl focus-visible:ring-2 focus-visible:outline-none">
            <Card className="hover:bg-accent/50 transition-colors">
              <CardContent className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-foreground text-sm font-semibold">
                    {card.title}
                  </span>
                  {card.count ?
                    <span className="text-muted-foreground text-xs">
                      {card.count}
                    </span>
                  : null}
                </span>
                {card.description ?
                  <span className="text-muted-foreground text-sm">
                    {card.description}
                  </span>
                : null}
                {card.progress ?
                  card.progress.map((bar) => (
                    <span
                      key={bar.label}
                      className="flex flex-col gap-1">
                      <span className="text-muted-foreground text-xs">
                        {bar.label} {bar.percent}%
                      </span>
                      <Progress
                        aria-label={`${bar.label} ${bar.percent} percent`}
                        value={Math.min(100, Math.max(0, bar.percent))}
                      />
                    </span>
                  ))
                : null}
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default RoleHomeCards;
