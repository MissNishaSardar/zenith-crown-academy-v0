import type { NextRequest } from "next/server";

import { serveStoredFile } from "@/server/files/serveFile";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

export const GET = async (_request: NextRequest, context: RouteContext) => {
  const { path } = await context.params;
  const relativePath = (path ?? []).join("/");
  return serveStoredFile(relativePath);
};
