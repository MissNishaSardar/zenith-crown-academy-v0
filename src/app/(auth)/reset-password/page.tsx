import type { Metadata } from "next";
import Link from "next/link";

import AuthCard from "@/components/Auth/AuthCard";
import ResetPasswordForm from "@/components/Auth/ResetPasswordForm";
import { Alert, AlertDescription } from "@/components/shadcnui/alert";
import {
  displayLogoPath,
  displaySchoolName,
  getSchoolBranding,
} from "@/lib/school-branding";

export const metadata: Metadata = {
  title: "Reset password",
};

type ResetPasswordPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const ResetPasswordPage = async ({ searchParams }: ResetPasswordPageProps) => {
  const params = await searchParams;
  const branding = await getSchoolBranding();
  const logoSrc = displayLogoPath(branding);
  const schoolName = displaySchoolName(branding);
  const tokenParam = params.token;
  const token =
    typeof tokenParam === "string" ? tokenParam
    : Array.isArray(tokenParam) ? tokenParam[0]
    : undefined;

  if (!token) {
    return (
      <AuthCard
        title="Reset password"
        logoSrc={logoSrc}
        schoolName={schoolName}
        description="This link is missing or expired.">
        <Alert variant="destructive">
          <AlertDescription>
            This reset link is invalid or expired. Request a new link from the
            forgot password page.
          </AlertDescription>
        </Alert>
        <Link
          href="/forgot-password"
          className="bg-primary text-primary-foreground hover:bg-primary/90 mt-5 flex h-[50px] w-full items-center justify-center rounded-md text-[15px] font-extrabold">
          Request new link
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset password"
      logoSrc={logoSrc}
      schoolName={schoolName}
      description="Choose a new password for your account. The old password stops working on the next sign in.">
      <ResetPasswordForm token={token} />
    </AuthCard>
  );
};

export default ResetPasswordPage;
