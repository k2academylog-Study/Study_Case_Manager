"use client";
import { scmFetch, scmJson } from "@/lib/scm-browser";


import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  Mail,
  Plus,
  Search,
  Shield,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { Modal } from "./records";
import { Empty, Initials, Notice, PageHeading } from "./ui";

type CredentialsPopup = {
  name: string;
  email: string;
  temporaryPassword: string;
};

export function StaffSubNav({ base, active }: { base: string; active: "staff" | "permissions" | "psychologists" }) {
  return (
    <div className="section-tabs" role="navigation" aria-label="Staff management subsections">
      <Link className={active === "staff" ? "selected" : ""} href={base + "/staff"}>
        Teaching Staff
      </Link>
      <Link className={active === "permissions" ? "selected" : ""} href={base + "/staff-permissions"}>
        Staff Permissions
      </Link>
      <Link className={active === "psychologists" ? "selected" : ""} href={base + "/psychologists"}>
        Psychologist Management
      </Link>
    </div>
  );
}

export function PsychologistManagement({ data, base, demo }: { data: Data; base: string; demo: boolean }) {
  const router = useRouter();
  const [localPsychs, setLocalPsychs] = useState<Item[]>(() => list(data, "psychologist_profiles"));
  const [localScopes, setLocalScopes] = useState<Item[]>(() => list(data, "psychologist_scope_assignments"));
  const [localStudentAssigns, setLocalStudentAssigns] = useState<Item[]>(() =>
    list(data, "psychologist_student_assignments")
  );
  const [localStaff, setLocalStaff] = useState<Item[]>(() => list(data, "staff"));

  const psychRows = demo ? localPsychs : list(data, "psychologist_profiles");
  const scopeRows = demo ? localScopes : list(data, "psychologist_scope_assignments");
  const studentAssignRows = demo ? localStudentAssigns : list(data, "psychologist_student_assignments");
  const staffRows = demo ? localStaff : list(data, "staff");
  const profileRows = list(data, "profiles");

  const classes = useMemo(() => list(data, "classes"), [data]);
  const batches = useMemo(() => list(data, "batches"), [data]);
  const students = useMemo(() => list(data, "students").filter(s => s.active !== false), [data]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});
  const [busy, setBusy] = useState(false);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingPsych, setEditingPsych] = useState<Item | null>(null);
  const [credentials, setCredentials] = useState<CredentialsPopup | null>(null);
  const [copied, setCopied] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [qualification, setQualification] = useState("");
  const [designation, setDesignation] = useState("School Psychologist");
  const [joiningDate, setJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [accountStatus, setAccountStatus] = useState<"active" | "inactive">("active");
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>([]);
  const [assignedBatchIds, setAssignedBatchIds] = useState<string[]>([]);
  const [assignedStudentIds, setAssignedStudentIds] = useState<string[]>([]);
  const [studentPickerSearch, setStudentPickerSearch] = useState("");

  function staffFor(psych: Item) {
    return staffRows.find(s => s.id === psych.staff_id);
  }

  function scopesFor(psychId: string) {
    return scopeRows.filter(s => s.psychologist_id === psychId && s.is_active !== false);
  }

  function individualStudentsFor(psychId: string) {
    return studentAssignRows.filter(s => s.psychologist_id === psychId && s.is_active !== false);
  }

  function openCreate() {
    setModalMode("create");
    setEditingPsych(null);
    setName("");
    setEmail("");
    setPhone("");
    setQualification("");
    setDesignation("School Psychologist");
    setJoiningDate(new Date().toISOString().slice(0, 10));
    setAccountStatus("active");
    setAssignedClassIds([]);
    setAssignedBatchIds([]);
    setAssignedStudentIds([]);
    setStudentPickerSearch("");
    setNotice({});
  }

  function openEdit(psych: Item) {
    const stf = staffFor(psych);
    const scopes = scopesFor(psych.id);
    const studs = individualStudentsFor(psych.id);
    setModalMode("edit");
    setEditingPsych(psych);
    setName(String(stf?.name ?? ""));
    setEmail(String(stf?.email ?? ""));
    setPhone(String(stf?.phone ?? ""));
    setQualification(String(psych.qualification ?? stf?.qualifications ?? ""));
    setDesignation(String(psych.designation ?? "School Psychologist"));
    setJoiningDate(String(stf?.joining_date ?? new Date().toISOString().slice(0, 10)));
    setAccountStatus(psych.account_status === "inactive" ? "inactive" : "active");
    setAssignedClassIds(scopes.map(s => String(s.class_id ?? "")).filter(Boolean));
    setAssignedBatchIds(scopes.map(s => String(s.batch_id ?? "")).filter(Boolean));
    setAssignedStudentIds(studs.map(s => String(s.student_id ?? "")).filter(Boolean));
    setStudentPickerSearch("");
    setNotice({});
  }

  function toggleItem(setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) {
    setter(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  }

  async function saveForm(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setNotice({});
    if (!name.trim() || !email.trim() || !qualification.trim() || !designation.trim()) {
      setNotice({ error: "Enter full name, email address, qualification, and designation." });
      return;
    }

    if (demo) {
      const psychId = editingPsych ? editingPsych.id : crypto.randomUUID();
      const staffId = editingPsych ? String(editingPsych.staff_id) : crypto.randomUUID();
      const staffObj: Item = {
        id: staffId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        qualifications: qualification.trim(),
        joining_date: joiningDate || null,
        employment_status: accountStatus === "active" ? "employed" : "on_leave",
        active: accountStatus === "active",
      };
      const psychObj: Item = {
        id: psychId,
        staff_id: staffId,
        qualification: qualification.trim(),
        designation: designation.trim(),
        account_status: accountStatus,
        created_at: new Date().toISOString(),
      };
      setLocalStaff(prev => [...prev.filter(s => s.id !== staffId), staffObj]);
      setLocalPsychs(prev => [...prev.filter(p => p.id !== psychId), psychObj]);
      setLocalScopes(prev => [
        ...prev.filter(s => s.psychologist_id !== psychId),
        ...assignedClassIds.map(cid => ({ id: crypto.randomUUID(), psychologist_id: psychId, class_id: cid, is_active: true })),
        ...assignedBatchIds.map(bid => ({ id: crypto.randomUUID(), psychologist_id: psychId, batch_id: bid, is_active: true })),
      ]);
      setLocalStudentAssigns(prev => [
        ...prev.filter(s => s.psychologist_id !== psychId),
        ...assignedStudentIds.map(sid => ({ id: crypto.randomUUID(), psychologist_id: psychId, student_id: sid, is_active: true })),
      ]);
      setModalMode(null);
      if (!editingPsych) {
        setCredentials({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          temporaryPassword: "K2@Psych" + Math.floor(1000 + Math.random() * 9000) + "!",
        });
      }
      setNotice({ success: editingPsych ? "Psychologist profile and student assignments updated." : "Psychologist account created with psychologist portal permissions." });
      return;
    }

    setBusy(true);
    try {
      const payload = {
        operation: modalMode === "create" ? "create" : "update",
        psychologist_id: editingPsych?.id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        qualification: qualification.trim(),
        designation: designation.trim(),
        joining_date: joiningDate || null,
        account_status: accountStatus,
        assigned_class_ids: assignedClassIds,
        assigned_batch_ids: assignedBatchIds,
        assigned_student_ids: assignedStudentIds,
      };
      const res = await scmFetch("/api/admin/psychologists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await scmJson<{ error?: string; name?: string; email?: string; temporaryPassword?: string }>(res, "Could not save psychologist account.");
      if (!res.ok) throw new Error(json.error || "Could not save psychologist account.");
      setModalMode(null);
      if (json.temporaryPassword) {
        setCredentials({
          name: json.name ?? "",
          email: json.email ?? "",
          temporaryPassword: json.temporaryPassword,
        });
      }
      setNotice({ success: modalMode === "create" ? "Psychologist account created." : "Psychologist assignments updated." });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function toggleAccountStatus(psych: Item) {
    const nextStatus = psych.account_status === "active" ? "inactive" : "active";
    if (demo) {
      setLocalPsychs(prev => prev.map(p => (p.id === psych.id ? { ...p, account_status: nextStatus } : p)));
      setNotice({ success: `Psychologist account marked ${nextStatus}.` });
      return;
    }
    setBusy(true);
    setNotice({});
    try {
      const res = await scmFetch("/api/admin/psychologists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "toggle-status", psychologist_id: psych.id, account_status: nextStatus }),
      });
      const json = await scmJson<{ error?: string }>(res, "Could not update psychologist status.");
      if (!res.ok) throw new Error(json.error);
      setNotice({ success: `Psychologist account ${nextStatus === "active" ? "activated" : "deactivated"}.` });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function issueTemporaryPassword(psych: Item) {
    const stf = staffFor(psych);
    if (demo) {
      setCredentials({
        name: String(stf?.name ?? "Psychologist"),
        email: String(stf?.email ?? "psychologist@demo.edu"),
        temporaryPassword: "K2@Psych" + Math.floor(1000 + Math.random() * 9000) + "!",
      });
      return;
    }
    setBusy(true);
    setNotice({});
    try {
      const res = await scmFetch("/api/admin/psychologists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "generate-credentials", psychologist_id: psych.id }),
      });
      const json = await scmJson<{ error?: string; name?: string; email?: string; temporaryPassword?: string }>(res, "Could not issue temporary password.");
      if (!res.ok) throw new Error(json.error);
      setCredentials({
        name: json.name ?? "",
        email: json.email ?? "",
        temporaryPassword: json.temporaryPassword ?? "",
      });
      router.refresh();
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function sendRecoveryLink(psych: Item) {
    const stf = staffFor(psych);
    if (demo) {
      setNotice({ success: `In live Neon mode, a secure recovery email is sent to ${String(stf?.email ?? "")}.` });
      return;
    }
    setBusy(true);
    setNotice({});
    try {
      const res = await scmFetch("/api/admin/psychologists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "send-recovery", psychologist_id: psych.id }),
      });
      const json = await scmJson<{ error?: string; email?: string }>(res, "Could not send password recovery email.");
      if (!res.ok) throw new Error(json.error);
      setNotice({ success: `Password reset email triggered for ${json.email}.` });
    } catch (err) {
      setNotice({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const filtered = psychRows.filter(psych => {
    const stf = staffFor(psych);
    if (statusFilter !== "all" && psych.account_status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(stf?.name ?? "").toLowerCase().includes(q) ||
      String(stf?.email ?? "").toLowerCase().includes(q) ||
      String(psych.designation ?? "").toLowerCase().includes(q) ||
      String(psych.qualification ?? "").toLowerCase().includes(q)
    );
  });

  const matchingPickerStudents = students
    .filter(s => {
      const q = studentPickerSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        String(s.name ?? "").toLowerCase().includes(q) ||
        String(s.admission_number ?? "").toLowerCase().includes(q)
      );
    })
    .slice(0, 60);

  return (
    <div className="panel-stack">
      <PageHeading
        title="Psychologist Management"
        detail="Provision school psychologist accounts, assign students or classes, and manage activation status. Confidential psychological records remain private to the psychologist."
      >
        <button type="button" className="button button-primary" onClick={openCreate}>
          <Plus size={16} /> Add Psychologist
        </button>
      </PageHeading>

      <StaffSubNav base={base} active="psychologists" />

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderRadius: 10,
          background: "var(--cobalt-soft)",
          border: "1px solid var(--cobalt-line)",
          color: "var(--cobalt-dark)",
          fontSize: ".85rem",
        }}
      >
        <Shield size={18} style={{ flexShrink: 0 }} />
        <span>
          <strong>Confidentiality separation enforced:</strong> Creating or managing a psychologist account does not grant administrators access to private psychological assessments, notes, or unshared stress records.
        </span>
      </div>

      {notice.error && <Notice type="error">{notice.error}</Notice>}
      {notice.success && <Notice type="success">{notice.success}</Notice>}

      <div className="filter-bar" style={{ justifyContent: "space-between" }}>
        <label className="search-field" style={{ flex: "1 1 260px" }}>
          <Search size={16} />
          <input
            aria-label="Search psychologists"
            placeholder="Search by name, email, qualification, or designation…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter psychologist account status"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as "all" | "active" | "inactive")}
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <div className="panel record-list">
        {filtered.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Psychologist</th>
                  <th>Qualification &amp; Designation</th>
                  <th>Assigned Scope / Students</th>
                  <th>Account Activation Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(psych => {
                  const stf = staffFor(psych);
                  const prof = profileRows.find(p => p.staff_id === psych.staff_id);
                  const scopes = scopesFor(psych.id);
                  const indStuds = individualStudentsFor(psych.id);
                  const pendingPassword = Boolean(prof?.must_change_password);
                  const active = psych.account_status === "active";

                  return (
                    <tr key={psych.id}>
                      <td>
                        <div className="person-cell">
                          <Initials name={String(stf?.name ?? "Psychologist")} />
                          <div>
                            <strong style={{ display: "block" }}>{String(stf?.name ?? "Psychologist")}</strong>
                            <small style={{ color: "var(--muted)" }}>{String(stf?.email ?? "—")}</small>
                            {Boolean(stf?.phone) && (
                              <small style={{ display: "block", color: "var(--muted)" }}>{String(stf?.phone)}</small>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <strong style={{ display: "block", fontSize: ".88rem" }}>{String(psych.designation ?? "—")}</strong>
                        <small style={{ color: "var(--muted)" }}>{String(psych.qualification ?? stf?.qualifications ?? "—")}</small>
                        {Boolean(stf?.joining_date) && (
                          <small style={{ display: "block", color: "var(--muted)" }}>Joined: {String(stf?.joining_date)}</small>
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {scopes.filter(s => s.class_id).map(s => (
                            <span key={s.id} className="tag" style={{ background: "var(--cobalt-tint)", color: "var(--cobalt-dark)" }}>
                              {rowName(data, "classes", s.class_id)}
                            </span>
                          ))}
                          {scopes.filter(s => s.batch_id).map(s => (
                            <span key={s.id} className="tag" style={{ background: "#eff6ff", color: "#1d4ed8" }}>
                              {rowName(data, "batches", s.batch_id)}
                            </span>
                          ))}
                          {indStuds.length > 0 && (
                            <span className="tag" style={{ background: "#ecfdf5", color: "#047857" }}>
                              +{indStuds.length} individual {indStuds.length === 1 ? "student" : "students"}
                            </span>
                          )}
                          {scopes.length === 0 && indStuds.length === 0 && (
                            <span style={{ color: "var(--muted)", fontSize: ".82rem" }}>No students assigned</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              width: "fit-content",
                              padding: "2px 9px",
                              borderRadius: 999,
                              fontSize: ".75rem",
                              fontWeight: 700,
                              background: active ? "#ecfdf5" : "#fef2f2",
                              color: active ? "#047857" : "#dc2626",
                              border: `1px solid ${active ? "#a7f3d0" : "#fecaca"}`,
                            }}
                          >
                            {active ? <UserCheck size={12} /> : <UserX size={12} />}
                            {active ? "Active" : "Inactive"}
                          </span>
                          <small style={{ color: pendingPassword ? "#b45309" : "var(--muted)", fontWeight: 600 }}>
                            {pendingPassword ? "Pending first-login password change" : "Password configured"}
                          </small>
                        </div>
                      </td>
                      <td>
                        <div className="row-field" style={{ gap: 10 }}>
                          <button type="button" className="text-link" onClick={() => openEdit(psych)}>
                            <Users size={13} /> Assignments / Edit
                          </button>
                          <button
                            type="button"
                            className="text-link"
                            disabled={busy}
                            onClick={() => issueTemporaryPassword(psych)}
                          >
                            <KeyRound size={13} /> Temp password
                          </button>
                          <button
                            type="button"
                            className="text-link"
                            disabled={busy}
                            onClick={() => sendRecoveryLink(psych)}
                          >
                            <Mail size={13} /> Recovery link
                          </button>
                          <button
                            type="button"
                            className="text-link"
                            style={{ color: active ? "#dc2626" : "#059669" }}
                            disabled={busy}
                            onClick={() => toggleAccountStatus(psych)}
                          >
                            {active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ padding: 24, display: "grid", justifyItems: "center", gap: 12 }}>
            <Empty
              title="No psychologist accounts yet"
              text="Click Add Psychologist to create an institutional psychologist account and assign their student cohort."
            />
            <button type="button" className="button button-primary" onClick={openCreate}>
              <UserPlus size={16} /> Add Psychologist
            </button>
          </div>
        )}
      </div>

      {modalMode && (
        <Modal
          title={modalMode === "create" ? "Add Psychologist" : "Edit Psychologist & Assignments"}
          close={() => setModalMode(null)}
          style={{ width: "min(760px, 95vw)" }}
        >
          <form onSubmit={saveForm} className="record-form">
            <div className="form-grid">
              <label>
                <span>Full name *</span>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Dr. Kavitha Nair" required />
              </label>
              <label>
                <span>Email address *</span>
                <input
                  type="email"
                  value={email}
                  disabled={modalMode === "edit"}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="Psychologist email address"
                  required
                />
              </label>
              <label>
                <span>Phone number</span>
                <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98765 43210" />
              </label>
              <label>
                <span>Qualification *</span>
                <input
                  value={qualification}
                  onChange={e => setQualification(e.target.value)}
                  placeholder="e.g. M.Sc. Counselling Psychology"
                  required
                />
              </label>
              <label>
                <span>Designation *</span>
                <input
                  value={designation}
                  onChange={e => setDesignation(e.target.value)}
                  placeholder="e.g. School Psychologist"
                  required
                />
              </label>
              <label>
                <span>Joining date</span>
                <input type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} />
              </label>
              <label>
                <span>Account status</span>
                <select value={accountStatus} onChange={e => setAccountStatus(e.target.value as "active" | "inactive")}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
            </div>

            <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
              <div style={{ padding: 12, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)" }}>
                <strong style={{ display: "block", marginBottom: 6, fontSize: ".88rem" }}>Assigned classes</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {classes.map(cls => {
                    const checked = assignedClassIds.includes(cls.id);
                    return (
                      <label
                        key={cls.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "5px 10px",
                          borderRadius: 8,
                          background: checked ? "var(--cobalt-tint)" : "#fff",
                          border: `1px solid ${checked ? "var(--cobalt)" : "var(--line)"}`,
                          cursor: "pointer",
                          fontWeight: 500,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(setAssignedClassIds, cls.id)}
                        />
                        {String(cls.name)}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)" }}>
                <strong style={{ display: "block", marginBottom: 6, fontSize: ".88rem" }}>Assigned batches</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxHeight: 150, overflowY: "auto" }}>
                  {batches.map(batch => {
                    const checked = assignedBatchIds.includes(batch.id);
                    return (
                      <label
                        key={batch.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "5px 10px",
                          borderRadius: 8,
                          background: checked ? "#eff6ff" : "#fff",
                          border: `1px solid ${checked ? "#2563eb" : "var(--line)"}`,
                          cursor: "pointer",
                          fontWeight: 500,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(setAssignedBatchIds, batch.id)}
                        />
                        {rowName(data, "batches", batch.id)}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 8 }}>
                  <strong style={{ fontSize: ".88rem" }}>
                    Individual students ({assignedStudentIds.length} selected)
                  </strong>
                  <input
                    placeholder="Filter students by name or ID…"
                    value={studentPickerSearch}
                    onChange={e => setStudentPickerSearch(e.target.value)}
                    style={{ width: "100%", maxWidth: 260, padding: "6px 10px" }}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 210px), 1fr))", gap: 6, maxHeight: 170, overflowY: "auto" }}>
                  {matchingPickerStudents.map(st => {
                    const checked = assignedStudentIds.includes(st.id);
                    return (
                      <label
                        key={st.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "5px 8px",
                          borderRadius: 8,
                          background: checked ? "#ecfdf5" : "#fff",
                          border: `1px solid ${checked ? "#059669" : "var(--line)"}`,
                          fontSize: ".82rem",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(setAssignedStudentIds, st.id)}
                        />
                        <span>
                          {String(st.name)} <small style={{ color: "var(--muted)" }}>({String(st.admission_number)})</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {notice.error && <Notice type="error">{notice.error}</Notice>}

            <div className="form-actions" style={{ marginTop: 16 }}>
              <button type="button" className="button button-secondary" onClick={() => setModalMode(null)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Saving…" : modalMode === "create" ? "Create Psychologist Account" : "Save Assignments & Profile"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {credentials && (
        <Modal title="Psychologist onboarding credentials" close={() => setCredentials(null)}>
          <div className="panel-stack">
            <Notice type="success">Temporary onboarding password generated for {credentials.email}</Notice>
            <div style={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
              <div>
                <span style={{ fontSize: ".8rem", color: "var(--muted)", display: "block", fontWeight: 600 }}>Psychologist</span>
                <strong>{credentials.name}</strong>
              </div>
              <div>
                <span style={{ fontSize: ".8rem", color: "var(--muted)", display: "block", fontWeight: 600 }}>Staff Login Email</span>
                <strong>{credentials.email}</strong>
              </div>
              <div>
                <span style={{ fontSize: ".8rem", color: "var(--muted)", display: "block", fontWeight: 600 }}>Temporary Password (shown once)</span>
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 5 }}>
                  <input
                    type="text"
                    readOnly
                    value={credentials.temporaryPassword}
                    style={{ fontFamily: "monospace", fontWeight: 700, flex: 1 }}
                    onClick={e => (e.target as HTMLInputElement).select()}
                  />
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      navigator.clipboard?.writeText(credentials.temporaryPassword);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2500);
                    }}
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
              </div>
            </div>
            <div style={{ background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)", borderRadius: 8, padding: "10px 14px", fontSize: ".85rem", color: "var(--cobalt-dark)" }}>
              <strong>First-login enforcement:</strong> When the psychologist signs in at <strong>/staff/login</strong> with this temporary password, they will be forced to choose a permanent password before reaching <strong>/staff/psychology/dashboard</strong>.
            </div>
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => setCredentials(null)}>
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
