import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Backpack,
  Bell,
  BookOpen,
  Briefcase,
  Calculator,
  CalendarDays,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Crown,
  FileText,
  GitBranch,
  GraduationCap,
  HeartHandshake,
  Inbox,
  Info,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Presentation,
  Repeat,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";

import type { Route } from "next";
import {
  can,
  defaultRole,
  firstRoleName,
  parseRoleNames,
  roleLabels,
  roleUrlSlug,
  type Permission,
  type RoleName,
} from "@/lib/auth/permissions";

export type DashboardLink = {
  href: Route;
  icon: LucideIcon;
  label: string;
  requiredPermission?: Permission;
  requiredRoles?: RoleName[];
};

export type DashboardGroup = {
  children: DashboardLink[];
  href: Route;
  icon: LucideIcon;
  label: string;
};

export type AcademicsSubgroup = {
  label: string;
  links: DashboardLink[];
};

// Per link permissions so view only roles see readable lists plus gated queues.
// Read only lists (details, classes, sections, teaching, calendar) stay on
// academic:view with writes enforced in server actions. Curriculum stays on
// academic:view so vice principal and teachers can discover the request path,
// with per row canWrite and canRequest gating writes. Leave uses roles because
// only office staff and principal participate. Every other academics list
// requires its manage permission, so direct URLs redirect and the sidebar
// never shows an ineligible list.
export const ACADEMICS_BASE: Route = "/dashboard/academics";

export const ACADEMICS_OVERVIEW_HREF: Route = ACADEMICS_BASE;

export const ACADEMICS_LABEL = "Academics";

export const ACADEMICS_LEAVE_HREF: Route = `${ACADEMICS_BASE}/leave` as Route;

export const ACADEMICS_APPROVALS_HREF: Route =
  `${ACADEMICS_BASE}/approvals` as Route;

// TypedRoutes checking applies to every href below, so every slug must match
// a real route directory under app/(dashboard)/dashboard. A renamed folder
// fails at typecheck, not only at runtime (404).
export const dashboardRoute = (href: Route): Route => href;

const academicsLinks: DashboardLink[] = [
  {
    href: ACADEMICS_BASE,
    icon: Info,
    label: "Academic details",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/years` as Route,
    icon: CalendarDays,
    label: "Academic years",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/classes` as Route,
    icon: Layers,
    label: "Classes",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/sections` as Route,
    icon: LayoutGrid,
    label: "Sections",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/subjects` as Route,
    icon: BookOpen,
    label: "Subjects",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/streams` as Route,
    icon: GitBranch,
    label: "Streams",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/calendar` as Route,
    icon: CalendarDays,
    label: "Calendar",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/admissions` as Route,
    icon: UserPlus,
    label: "Admissions",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/enrollments` as Route,
    icon: ClipboardList,
    label: "Enrollments",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/transfer-certificates` as Route,
    icon: ScrollText,
    label: "Transfer certificates",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/teaching` as Route,
    icon: Presentation,
    label: "Teaching",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/attendance` as Route,
    icon: CalendarCheck,
    label: "Attendance",
    requiredPermission: "academic:manage-attendance",
  },
  {
    href: `${ACADEMICS_BASE}/timetable` as Route,
    icon: Clock,
    label: "Timetable",
    requiredPermission: "academic:manage-timetable",
  },
  {
    href: `${ACADEMICS_BASE}/substitutions` as Route,
    icon: Repeat,
    label: "Substitutions",
    requiredPermission: "academic:manage-timetable",
  },
  {
    href: `${ACADEMICS_BASE}/discipline` as Route,
    icon: ShieldAlert,
    label: "Discipline",
    requiredPermission: "academic:manage-discipline",
  },
  {
    href: `${ACADEMICS_BASE}/assignments` as Route,
    icon: FileText,
    label: "Assignments",
    requiredPermission: "academic:manage-assignments",
  },
  {
    href: `${ACADEMICS_BASE}/curriculum` as Route,
    icon: Library,
    label: "Curriculum",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/exams` as Route,
    icon: ClipboardCheck,
    label: "Exams",
    requiredPermission: "academic:manage-exams",
  },
  {
    href: `${ACADEMICS_BASE}/marks` as Route,
    icon: GraduationCap,
    label: "Marks",
    requiredPermission: "academic:manage-exams",
  },
  {
    href: `${ACADEMICS_BASE}/promotions` as Route,
    icon: TrendingUp,
    label: "Promotions",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/reports` as Route,
    icon: FileText,
    label: "Reports",
    requiredPermission: "academic:view-reports",
  },
  {
    href: `${ACADEMICS_BASE}/meetings` as Route,
    icon: Users,
    label: "Meetings",
  },
  {
    href: `${ACADEMICS_BASE}/notices` as Route,
    icon: Bell,
    label: "Notices",
  },
  {
    href: `${ACADEMICS_BASE}/leave` as Route,
    icon: Inbox,
    label: "Leave",
    requiredRoles: ["office_staff", "principal"],
  },
  {
    href: `${ACADEMICS_BASE}/approvals` as Route,
    icon: ClipboardCheck,
    label: "Approvals",
    requiredPermission: "academic:manage-curriculum",
  },
];

const subgroupDefs: { hrefs: Route[]; label: string }[] = [
  {
    hrefs: [
      ACADEMICS_BASE,
      `${ACADEMICS_BASE}/years` as Route,
      `${ACADEMICS_BASE}/classes` as Route,
      `${ACADEMICS_BASE}/sections` as Route,
      `${ACADEMICS_BASE}/subjects` as Route,
      `${ACADEMICS_BASE}/streams` as Route,
      `${ACADEMICS_BASE}/calendar` as Route,
    ],
    label: "Setup",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/admissions` as Route,
      `${ACADEMICS_BASE}/enrollments` as Route,
      `${ACADEMICS_BASE}/transfer-certificates` as Route,
      `${ACADEMICS_BASE}/attendance` as Route,
      `${ACADEMICS_BASE}/discipline` as Route,
    ],
    label: "Students",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/teaching` as Route,
      `${ACADEMICS_BASE}/timetable` as Route,
      `${ACADEMICS_BASE}/substitutions` as Route,
      `${ACADEMICS_BASE}/assignments` as Route,
      `${ACADEMICS_BASE}/curriculum` as Route,
    ],
    label: "Teaching",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/exams` as Route,
      `${ACADEMICS_BASE}/marks` as Route,
      `${ACADEMICS_BASE}/promotions` as Route,
      `${ACADEMICS_BASE}/reports` as Route,
    ],
    label: "Assessment",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/meetings` as Route,
      `${ACADEMICS_BASE}/notices` as Route,
      `${ACADEMICS_BASE}/leave` as Route,
      `${ACADEMICS_BASE}/approvals` as Route,
    ],
    label: "Admin",
  },
];

const roleIcons: Record<RoleName, LucideIcon> = {
  owner: Crown,
  administrator: ShieldCheck,
  principal: GraduationCap,
  vice_principal: Users,
  teacher: BookOpen,
  student: Backpack,
  parent: HeartHandshake,
  accountant: Calculator,
  office_staff: Briefcase,
  librarian: Library,
};

export const getDashboardLinks = (
  storedRole: string | null | undefined,
): DashboardLink[] => {
  const held = parseRoleNames(storedRole);
  const roles = held.length > 0 ? held : [defaultRole];
  const allLinks: DashboardLink[] = [
    {
      href: "/dashboard",
      icon: LayoutDashboard,
      label: "Dashboard",
    },
    ...roles.map((role) => ({
      href: dashboardRoute(`/dashboard/${roleUrlSlug(role)}` as Route),
      icon: roleIcons[role],
      label:
        role === "administrator" ? "Overview" : `${roleLabels[role]} workspace`,
    })),
    {
      href: "/dashboard/administrator/users",
      icon: Users,
      label: "Users",
      requiredPermission: "system:manage",
    },
    {
      href: "/dashboard/administrator/audit",
      icon: ScrollText,
      label: "Audit log",
      requiredPermission: "system:manage",
    },
    {
      href: "/dashboard/administrator/sessions",
      icon: KeyRound,
      label: "Sessions",
      requiredPermission: "system:manage",
    },
    {
      href: "/dashboard/administrator/system",
      icon: Activity,
      label: "System health",
      requiredPermission: "system:view",
    },
    {
      href: "/dashboard/administrator/settings",
      icon: Settings,
      label: "Settings",
      requiredPermission: "system:manage",
    },
    ...academicsLinks,
  ];
  return allLinks.filter(
    (link) =>
      (!link.requiredPermission || can(storedRole, link.requiredPermission)) &&
      (!link.requiredRoles ||
        link.requiredRoles.some((role) => held.includes(role))),
  );
};

export const getAcademicsLinks = (
  storedRole: string | null | undefined,
): DashboardLink[] => {
  const held = parseRoleNames(storedRole);
  return academicsLinks.filter(
    (link) =>
      (!link.requiredPermission || can(storedRole, link.requiredPermission)) &&
      (!link.requiredRoles ||
        link.requiredRoles.some((role) => held.includes(role))),
  );
};

export const groupAcademicsLinks = (
  links: DashboardLink[],
): AcademicsSubgroup[] => {
  const byHref = new Map(links.map((link) => [link.href, link]));
  const covered = new Set<string>();
  const groups = subgroupDefs
    .map((def) => ({
      label: def.label,
      links: def.hrefs
        .map((href) => byHref.get(href))
        .filter((link): link is DashboardLink => Boolean(link)),
    }))
    .filter((group) => group.links.length > 0);
  for (const group of groups) {
    for (const link of group.links) {
      covered.add(link.href);
    }
  }
  const other = links.filter((link) => !covered.has(link.href));
  if (other.length > 0) {
    groups.push({ label: "Other", links: other });
  }
  return groups;
};

export const getAcademicsSubgroups = (
  storedRole: string | null | undefined,
): AcademicsSubgroup[] => groupAcademicsLinks(getAcademicsLinks(storedRole));

export const getAcademicsGroup = (
  storedRole: string | null | undefined,
): DashboardGroup => ({
  children: getAcademicsLinks(storedRole),
  href: ACADEMICS_OVERVIEW_HREF,
  icon: BookOpen,
  label: ACADEMICS_LABEL,
});

export const isAcademicsHref = (href: Route | string): boolean =>
  href === ACADEMICS_BASE || href.startsWith(`${ACADEMICS_BASE}/`);

export const isAcademicsPath = (pathname: Route | string | null): boolean =>
  pathname === ACADEMICS_BASE ||
  (pathname?.startsWith(`${ACADEMICS_BASE}/`) ?? false);

export const getAcademicsTrail = (
  currentLabel: string,
): { href?: Route; label: string }[] => [
  { href: dashboardRoute("/dashboard"), label: "Dashboard" },
  { href: dashboardRoute(ACADEMICS_OVERVIEW_HREF), label: ACADEMICS_LABEL },
  { label: currentLabel },
];

export const getAcademicsLandingTrail = (): {
  href?: Route;
  label: string;
}[] => [
  { href: dashboardRoute("/dashboard"), label: "Dashboard" },
  { label: ACADEMICS_LABEL },
];

export const resolveActiveRole = (
  storedRole: string | null | undefined,
  pathname: string | null,
  activeRole?: string | null | undefined,
): RoleName => {
  const held = parseRoleNames(storedRole);
  if (activeRole && held.includes(activeRole as RoleName)) {
    return activeRole as RoleName;
  }
  const fallback = firstRoleName(storedRole);
  if (!pathname) {
    return fallback;
  }
  const segment = pathname.split("/")[2];
  const match = (Object.keys(roleIcons) as RoleName[]).find(
    (role) => roleUrlSlug(role) === segment,
  );
  if (!match) {
    return fallback;
  }
  return held.includes(match) ? match : fallback;
};
