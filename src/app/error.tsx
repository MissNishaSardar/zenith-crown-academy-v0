"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlertIcon } from "lucide-react";

import AuthCard from "@/components/Auth/AuthCard";
import { Button, buttonVariants } from "@/components/shadcnui/button";
import {
  FALLBACK_LOGO_PATH,
  FALLBACK_SCHOOL_NAME,
} from "@/lib/school-branding-constants";
import { cn } from "@/lib/utils";

type ErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

const ErrorPage = ({ error, reset }: ErrorProps) => {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <AuthCard
      title="Something went wrong on our side"
      description="The page ran into an unexpected problem. Try again, or return home and continue from there."
      logoSrc={FALLBACK_LOGO_PATH}
      schoolName={FALLBACK_SCHOOL_NAME}>
      <div className="flex flex-col items-center gap-4">
        <span className="border-border bg-muted text-muted-foreground inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold tracking-widest uppercase">
          <TriangleAlertIcon className="size-3.5" />
          Error
        </span>
        <Button
          type="button"
          onClick={reset}
          className="h-[50px] w-full text-[15px] font-extrabold">
          Try again
        </Button>
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-[50px] w-full text-[15px] font-extrabold",
          )}>
          Return home
        </Link>
      </div>
    </AuthCard>
  );
};

export default ErrorPage;
