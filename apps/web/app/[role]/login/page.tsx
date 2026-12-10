import { notFound, redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { actor, configured } from "@/lib/db";

export default async function Page({ params, searchParams }: {
  params: Promise<{ role: string }>;
  searchParams: Promise<{ reauth?: string }>;
}) {
  const { role } = await params;
  if (role !== "admin" && role !== "staff") notFound();
  const { reauth } = await searchParams;
  const user = reauth === "1" ? null : await actor(role);
  if (user) {
    if (user.mustChangePassword && (user.role === "staff" || user.role === "psychologist")) {
      redirect("/staff/set-password");
    }
    if (role === "staff" && user.role === "psychologist") {
      redirect("/staff/psychology/dashboard");
    }
    if (user.role === role || (role === "staff" && user.role === "admin")) {
      redirect("/" + role + "/dashboard");
    }
  }
  return <AuthForm mode={role} configured={configured()} />;
}
