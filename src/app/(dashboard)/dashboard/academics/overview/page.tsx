import { redirect } from "next/navigation";

import { ACADEMICS_BASE } from "@/lib/dashboard-nav";

const AcademicsOverviewRedirect = () => redirect(ACADEMICS_BASE);

export default AcademicsOverviewRedirect;
