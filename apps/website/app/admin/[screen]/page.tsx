import { notFound, redirect } from "next/navigation";
import { adminSession } from "@/lib/website-auth";
import { NeonAccountForm } from "@/components/neon-account";
export default async function Page({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (!["login", "password", "security", "verify"].includes(screen)) notFound();
  if (screen === "password") redirect("/auth/reset-password");
  const admin = await adminSession();
  if (admin) redirect("/admin/dashboard");
  if (screen !== "login") redirect("/admin/login");
  return <NeonAccountForm mode="sign-in" admin />;
}
