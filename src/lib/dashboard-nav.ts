import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Backpack,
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
  href: string;
  icon: LucideIcon;
  label: string;
  requiredPermission?: Permission;
  requiredRoles?: RoleName[];
};

export type DashboardGroup = {
  children: DashboardLink[];
  href: string;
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
export const ACADEMICS_BASE = "/dashboard/academics";

export const ACADEMICS_OVERVIEW_HREF = ACADEMICS_BASE;

export const ACADEMICS_LABEL = "Academics";

export const ACADEMICS_LEAVE_HREF = `${ACADEMICS_BASE}/leave`;

export const ACADEMICS_APPROVALS_HREF = `${ACADEMICS_BASE}/approvals`;

// String cast bypasses typedRoutes checking, so every slug above must match
// a real route directory under app/(dashboard)/dashboard. A renamed folder
// fails at runtime (404), not at typecheck.
export const dashboardRoute = (href: string): Route => href as Route;

const academicsLinks: DashboardLink[] = [
  {
    href: `${ACADEMICS_BASE}`,
    icon: Info,
    label: "Academic details",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/years`,
    icon: CalendarDays,
    label: "Academic years",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/classes`,
    icon: Layers,
    label: "Classes",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/sections`,
    icon: LayoutGrid,
    label: "Sections",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/subjects`,
    icon: BookOpen,
    label: "Subjects",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/streams`,
    icon: GitBranch,
    label: "Streams",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/calendar`,
    icon: CalendarDays,
    label: "Calendar",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/admissions`,
    icon: UserPlus,
    label: "Admissions",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/enrollments`,
    icon: ClipboardList,
    label: "Enrollments",
    requiredPermission: "academic:manage-curriculum",
  },
  {
    href: `${ACADEMICS_BASE}/teaching`,
    icon: Presentation,
    label: "Teaching",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/attendance`,
    icon: CalendarCheck,
    label: "Attendance",
    requiredPermission: "academic:manage-attendance",
  },
  {
    href: `${ACADEMICS_BASE}/timetable`,
    icon: Clock,
    label: "Timetable",
    requiredPermission: "academic:manage-timetable",
  },
  {
    href: `${ACADEMICS_BASE}/substitutions`,
    icon: Repeat,
    label: "Substitutions",
    requiredPermission: "academic:manage-timetable",
  },
  {
    href: `${ACADEMICS_BASE}/discipline`,
    icon: ShieldAlert,
    label: "Discipline",
    requiredPermission: "academic:manage-discipline",
  },
  {
    href: `${ACADEMICS_BASE}/assignments`,
    icon: FileText,
    label: "Assignments",
    requiredPermission: "academic:manage-assignments",
  },
  {
    href: `${ACADEMICS_BASE}/curriculum`,
    icon: Library,
    label: "Curriculum",
    requiredPermission: "academic:view",
  },
  {
    href: `${ACADEMICS_BASE}/exams`,
    icon: ClipboardCheck,
    label: "Exams",
    requiredPermission: "academic:manage-exams",
  },
  {
    href: `${ACADEMICS_BASE}/marks`,
    icon: GraduationCap,
    label: "Marks",
    requiredPermission: "academic:manage-exams",
  },
  {
    href: `${ACADEMICS_BASE}/leave`,
    icon: Inbox,
    label: "Leave",
    requiredRoles: ["office_staff", "principal"],
  },
  {
    href: `${ACADEMICS_BASE}/approvals`,
    icon: ClipboardCheck,
    label: "Approvals",
    requiredPermission: "academic:manage-curriculum",
  },
];

const subgroupDefs: { hrefs: string[]; label: string }[] = [
  {
    hrefs: [
      `${ACADEMICS_BASE}`,
      `${ACADEMICS_BASE}/years`,
      `${ACADEMICS_BASE}/classes`,
      `${ACADEMICS_BASE}/sections`,
      `${ACADEMICS_BASE}/subjects`,
      `${ACADEMICS_BASE}/streams`,
      `${ACADEMICS_BASE}/calendar`,
    ],
    label: "Setup",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/admissions`,
      `${ACADEMICS_BASE}/enrollments`,
      `${ACADEMICS_BASE}/attendance`,
      `${ACADEMICS_BASE}/discipline`,
    ],
    label: "Students",
  },
  {
    hrefs: [
      `${ACADEMICS_BASE}/teaching`,
      `${ACADEMICS_BASE}/timetable`,
      `${ACADEMICS_BASE}/substitutions`,
      `${ACADEMICS_BASE}/assignments`,
      `${ACADEMICS_BASE}/curriculum`,
    ],
    label: "Teaching",
  },
  {
    hrefs: [`${ACADEMICS_BASE}/exams`, `${ACADEMICS_BASE}/marks`],
    label: "Assessment",
  },
  {
    hrefs: [`${ACADEMICS_BASE}/leave`, `${ACADEMICS_BASE}/approvals`],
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
      href: `/dashboard/${roleUrlSlug(role)}`,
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

export const isAcademicsHref = (href: string): boolean =>
  href === ACADEMICS_BASE || href.startsWith(`${ACADEMICS_BASE}/`);

export const isAcademicsPath = (pathname: string | null): boolean =>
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
