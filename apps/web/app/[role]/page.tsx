import { notFound, redirect } from "next/navigation";
import { actor } from "@/lib/supabase";

export default async function Page({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (role !== "admin" && role !== "staff") notFound();
  const user = await actor(role);
  if (role === "staff" && user?.role === "psychologist") {
    if (user.mustChangePassword) redirect("/staff/set-password");
    redirect("/staff/psychology/dashboard");
  }
  redirect("/" + role + "/dashboard");
}
