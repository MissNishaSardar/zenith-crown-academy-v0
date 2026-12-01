import type { Metadata } from "next";

import { BreadcrumbTrail } from "@/components/Layout/Breadcrumbs";
import PageHeader from "@/components/Layout/PageHeader";
import ImportWorkspace from "@/components/Academics/ImportWorkspace";
import { getAcademicsTrail } from "@/lib/dashboard-nav";
import { can } from "@/lib/auth/permissions";
import prisma from "@/lib/dbClient/prisma";
import { getFreshRoleContext, requirePermission } from "@/server/guards";

export const metadata: Metadata = {
  title: "Import",
};

const ImportPage = async () => {
  const session = await requirePermission("academic:view");
  const { active } = await getFreshRoleContext(session.user.id);
  const canRun =
    active !== null &&
    (active === "office_staff" ||
      can(active, "academic:manage-curriculum") ||
      can(active, "system:manage"));
  const canReview = active === "principal";
  const batches = await prisma.importBatch.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      createdAt: true,
      errorCount: true,
      filename: true,
      id: true,
      kind: true,
      rowCount: true,
      status: true,
      successCount: true,
    },
    take: 10,
  });
  const rows = batches.map((row) => ({
    created: row.createdAt.toISOString().slice(0, 10),
    errorCount: row.errorCount,
    filename: row.filename,
    id: row.id,
    kind: row.kind,
    rowCount: row.rowCount,
    status: row.status,
    successCount: row.successCount,
  }));

  return (
    <div className="flex flex-1 flex-col gap-6">
      <BreadcrumbTrail items={getAcademicsTrail("Import")} />
      <PageHeader
        subtitle="Guardian, student, staff, then enrollment order with dry run and principal approval"
        title="Import"
      />
      <ImportWorkspace
        canReview={canReview}
        canRun={canRun}
        rows={rows}
      />
    </div>
  );
};

export default ImportPage;
