import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/neon-auth/server";
import { NeonSignOut } from "@/components/neon-account";
export const metadata = { title: "Your account", robots: { index: false, follow: false } };
export default async function AccountPage() {
  const { data } = await auth.getSession();
  if (!data?.user) redirect("/auth/sign-in");
  return <section className="container section account-profile"><p className="eyebrow">YOUR K2 ACCOUNT</p><h1>Welcome, {data.user.name}.</h1><p>You are signed in to your academy account.</p><dl><div><dt>Name</dt><dd>{data.user.name}</dd></div><div><dt>Email address</dt><dd>{data.user.email}</dd></div><div><dt>Email status</dt><dd>{data.user.emailVerified ? "Verified" : "Not yet verified"}</dd></div></dl><div className="actions"><Link href="/programmes" className="button white">Explore programmes</Link><NeonSignOut /></div></section>;
}
