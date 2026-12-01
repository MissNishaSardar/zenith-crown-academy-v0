import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { dashboardRoute } from "@/lib/dashboard-nav";

export const metadata: Metadata = {
  title: "Super admin",
};

const SuperAdminRedirect = () => {
  redirect(dashboardRoute("/dashboard/administrator"));
};

export default SuperAdminRedirect;
