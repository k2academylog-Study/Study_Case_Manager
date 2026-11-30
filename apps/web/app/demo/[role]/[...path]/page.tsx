import { notFound } from "next/navigation";
import { Workspace } from "@/components/workspace";
import { demoData, demoPerson } from "@/lib/demo";
import { validRoute } from "@/lib/routing";

export const metadata = { title: "Demo workspace" };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ role: string; path: string[] }>;
  searchParams: Promise<{ create?: string; student?: string; staff?: string; campaign?: string; report?: string; recipient?: string }>;
}) {
  const { role, path } = await params;
  const route = path.join("/");
  const isPsychRoute = role === "staff" && (route === "psychology" || route.startsWith("psychology/"));
  const actorRole = isPsychRoute ? "psychologist" : role === "admin" || role === "staff" ? role : undefined;

  if ((role !== "admin" && role !== "staff") || !validRoute(role, route, actorRole)) notFound();
  const data = demoData();
  const demoName =
    role === "admin"
      ? "Alex Morgan"
      : isPsychRoute
      ? "Dr. Kavitha Nair"
      : demoPerson(data);

  return (
    <Workspace
      key={role + "/" + route + "/" + actorRole}
      role={role}
      actorRole={actorRole}
      route={route}
      source={data}
      name={demoName}
      psychologistId={isPsychRoute ? "00000000-0000-4000-8000-000000003001" : null}
      institution="Northview Academy"
      demo
      query={await searchParams}
    />
  );
}
