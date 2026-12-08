import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/neon-auth/server";
import { NeonAccountForm, PasswordResetForm } from "@/components/neon-account";
export const metadata = { title: "Your academy account", robots: { index: false, follow: false } };
export default async function AuthPage({ params }: { params: Promise<{ path: string }> }) {
  const { path } = await params;
  if (path === "reset-password" || path === "forgot-password") return <PasswordResetForm />;
  if (path !== "sign-up" && path !== "sign-in") notFound();
  const { data } = await auth.getSession();
  if (data?.user) redirect("/account");
  return <NeonAccountForm mode={path} />;
}
