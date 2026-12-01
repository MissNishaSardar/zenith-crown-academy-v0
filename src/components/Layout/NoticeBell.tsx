"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/shadcnui/badge";
import { Button } from "@/components/shadcnui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/shadcnui/popover";
import { withMinimumLoad } from "@/lib/auth/withMinimumLoad";
import { dashboardRoute } from "@/lib/dashboard-nav";
import {
  getHeaderNotices,
  markNoticeRead,
  type HeaderNoticeItem,
} from "@/server/academics/noticeActions";

export const NOTICE_REFRESH_EVENT = "zca-notices-change";

type NoticeBellProps = {
  initialNotices?: HeaderNoticeItem[];
  initialUnreadCount?: number;
};

const NoticeBell = ({
  initialNotices = [],
  initialUnreadCount = 0,
}: NoticeBellProps) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [notices, setNotices] = useState<HeaderNoticeItem[]>(initialNotices);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getHeaderNotices();
      setUnreadCount(data.unreadCount);
      setNotices(data.notices);
    } catch {
      setLoadError("Could not load notices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onChange = () => {
      void load();
    };
    window.addEventListener(NOTICE_REFRESH_EVENT, onChange);
    return () => window.removeEventListener(NOTICE_REFRESH_EVENT, onChange);
  }, [load]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setLoading(true);
      void load();
    }
  };

  const onMark = async (noticeId: string) => {
    if (markingId) return;
    setMarkingId(noticeId);
    setFailedId(null);
    const result = await withMinimumLoad(markNoticeRead({ noticeId }));
    setMarkingId(null);
    if (!result.ok) {
      setFailedId(noticeId);
      return;
    }
    setNotices((current) => current.filter((row) => row.id !== noticeId));
    setUnreadCount((current) => Math.max(0, current - 1));
    router.refresh();
  };

  const label = unreadCount > 0 ? `Notices, ${unreadCount} unread` : "Notices";

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            aria-label={label}
            className="relative"
            size="icon"
            title={label}
            type="button"
            variant="ghost"
          />
        }>
        <Bell aria-hidden="true" />
        {unreadCount > 0 ?
          <Badge
            aria-hidden="true"
            className="absolute -top-1 -right-1 h-4 min-w-4 px-1 text-[10px]">
            {unreadCount > 99 ? "99+" : unreadCount}
          </Badge>
        : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 p-0 sm:w-96">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-semibold">Notices</span>
            <span className="text-muted-foreground text-xs">
              {loading ?
                "Loading notices."
              : unreadCount > 0 ?
                `${unreadCount} unread`
              : "All caught up."}
            </span>
          </div>
          <Link
            href={dashboardRoute("/dashboard/academics/notices")}
            onClick={() => setOpen(false)}
            className="text-primary text-xs font-medium underline-offset-4 hover:underline">
            View all
          </Link>
        </div>
        <div className="max-h-80 overflow-y-auto px-2 py-2">
          {loading ?
            <p className="text-muted-foreground px-2 py-6 text-center text-sm">
              Loading notices.
            </p>
          : loadError ?
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
              <p
                role="alert"
                className="text-destructive text-sm">
                {loadError}
              </p>
              <Button
                size="sm"
                type="button"
                variant="outline"
                onClick={() => {
                  setLoading(true);
                  void load();
                }}>
                Retry
              </Button>
            </div>
          : notices.length === 0 ?
            <p className="text-muted-foreground px-2 py-6 text-center text-sm">
              No unread notices.
            </p>
          : <ul className="flex flex-col gap-1">
              {notices.map((row) => {
                const marking = markingId === row.id;
                return (
                  <li
                    key={row.id}
                    className="hover:bg-accent rounded-md px-2 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">
                          {row.title}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {row.type.replace(/_/g, " ")}
                        </span>
                        <span className="text-muted-foreground line-clamp-2 text-xs leading-relaxed">
                          {row.body}
                        </span>
                      </div>
                      <Button
                        disabled={marking}
                        onClick={() => void onMark(row.id)}
                        size="sm"
                        type="button"
                        variant="outline"
                        className="shrink-0">
                        {marking ? "Saving" : "Mark read"}
                      </Button>
                    </div>
                    {failedId === row.id ?
                      <p
                        role="alert"
                        className="text-destructive mt-1 text-xs">
                        Could not save.
                      </p>
                    : null}
                  </li>
                );
              })}
            </ul>
          }
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default NoticeBell;
