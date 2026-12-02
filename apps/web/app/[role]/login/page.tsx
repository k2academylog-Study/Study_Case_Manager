import { notFound, redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { actor, configured } from "@/lib/supabase";

export default async function Page({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (role !== "admin" && role !== "staff") notFound();
  const user = await actor(role);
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
