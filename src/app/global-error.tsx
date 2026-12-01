"use client";

import { useEffect } from "react";

type GlobalErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

const GlobalError = ({ error, reset }: GlobalErrorProps) => {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main className="grid min-h-svh place-items-center px-4 py-10">
          <div className="flex w-full max-w-[428px] flex-col items-center gap-4 text-center">
            <h1 className="text-2xl font-extrabold tracking-tight">
              Something went wrong
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              The page ran into an unexpected problem. Try again to continue.
            </p>
            <button
              type="button"
              onClick={reset}
              className="h-[50px] w-full text-[15px] font-extrabold">
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
};

export default GlobalError;
