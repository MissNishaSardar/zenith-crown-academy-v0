import { ReactNode } from "react";

export type LayoutProps = Readonly<{
  children: ReactNode;
  params?: Promise<Record<string, string | string[]>>;
}>;
