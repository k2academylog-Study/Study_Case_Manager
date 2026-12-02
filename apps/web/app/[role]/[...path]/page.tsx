import { notFound, redirect } from "next/navigation";
import { Workspace } from "@/components/workspace";
import { loadData } from "@/lib/data";
import { list } from "@/lib/catalog";
import { actor } from "@/lib/supabase";
import { validRoute } from "@/lib/routing";
import { aiServiceBaseUrl } from "@/lib/ai-service";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ role: string; path: string[] }>;
  searchParams: Promise<{ create?: string; student?: string; staff?: string; report?: string; recipient?: string }>;
}) {
  const { role, path } = await params;
  const route = path.join("/");
  if (role !== "admin" && role !== "staff") notFound();

  const user = await actor(role);
  if (!user) redirect("/" + role + "/login");

  // Enforce first-login password change on the server side across all protected routes
  if ((user.role === "staff" || user.role === "psychologist") && user.mustChangePassword) {
    redirect("/staff/set-password");
  }

  // Strictly block unauthorised role cross-access via direct URLs
  if (user.role === "psychologist") {
    if (role !== "staff" || !validRoute("staff", route, "psychologist")) {
      redirect("/staff/psychology/dashboard");
    }
  } else if (user.role === "staff") {
    if (role !== "staff" || !validRoute("staff", route, "staff")) {
      redirect("/staff/dashboard");
    }
  } else if (user.role === "admin") {
    // Admin CANNOT access psychologist portal routes under any circumstances
    if (route === "psychology" || route.startsWith("psychology/")) {
      redirect("/admin/dashboard");
    }
    if (!validRoute(role, route, "admin")) notFound();
  } else {
    redirect("/" + role + "/login");
  }

  const data = await loadData(route, { portal: role });
  const institution = String(
    list(data, "institution_settings")[0]?.institution_name ??
      list(data, "institutions")[0]?.name ??
      "Institution workspace"
  );

  return (
    <Workspace
      key={role + "/" + route + "/" + user.role}
      role={role}
      actorRole={user.role}
      route={route}
      source={data}
      name={user.display_name}
      staffId={user.staff_id}
      psychologistId={user.psychologistId}
      institution={institution}
      online={Boolean(aiServiceBaseUrl() && process.env.INTERNAL_API_SECRET)}
      query={await searchParams}
    />
  );
}
