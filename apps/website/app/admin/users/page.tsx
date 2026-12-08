import Link from "next/link";
import { ShieldCheck, UserRound } from "lucide-react";
import { requireAdmin } from "@/lib/website-auth";
import { database } from "@/lib/db";
import { AdminShell } from "@/components/admin-shell";
import "@/components/admin-pages.css";

export default async function Page() {
  const admin = await requireAdmin();
  const result = await database().query("SELECT id,username,active,created_at FROM k2_website.admins WHERE neon_user_id IS NOT NULL ORDER BY created_at DESC");
  return <AdminShell section="users" username={admin.username}><div><header className="ad-page-header"><div><h1>Users & Roles</h1><p>Website administration accounts and your sign-in settings.</p></div></header><section className="ad-panel ad-current-user"><span><UserRound size={28} /></span><div><small>YOUR ACCOUNT</small><h2>{admin.username}</h2><p><ShieldCheck size={14} />Website administrator</p></div><Link className="wa-button wa-ghost" href="/admin/password">Change password</Link></section><section className="ad-panel"><div className="ad-panel-title"><h2>Website access records</h2><span>{result.rows.length} accounts</span></div><div className="ad-table-scroll ad-user-table"><table className="ad-table"><thead><tr><th scope="col">Account</th><th scope="col">Access record</th><th scope="col">Added</th></tr></thead><tbody>{result.rows.map(row => <tr key={row.id}><td><strong>{row.username}</strong>{row.id === admin.id && <span className="ad-you">You</span>}</td><td><span className={`ad-status ${row.active ? "ad-status-admission_confirmed" : "ad-status-closed"}`}>{row.active ? "Enabled" : "Disabled"}</span></td><td>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(row.created_at))}</td></tr>)}</tbody></table></div></section><p className="ad-access-note">This view lists registered website administration accounts. Administrator permissions are verified at sign-in; editing website content does not grant account access.</p></div></AdminShell>;
}
