"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Bell, MessageSquareText, Search, Send, UsersRound } from "lucide-react";
import { list, rowName, type Data } from "@/lib/catalog";
import { staffMessage } from "@/lib/command";
import type { RunCommand } from "./records";
import { Empty, Notice, PageHeading } from "./ui";
import styles from "./staff-messages.module.css";

function PublishedTime({ value, timezone }: { value: unknown; timezone: string }) {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const dateOnly = value.length === 10;
  const display = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(dateOnly ? { timeZone: "UTC" } : { timeStyle: "short", timeZone: timezone }),
  }).format(date);
  return <time dateTime={value}>{display}</time>;
}

export function InAppStaffMessages({ data, base, run, initialStaffIds = [] }: {
  data: Data;
  base: string;
  run: RunCommand;
  initialStaffIds?: string[];
}) {
  const [audience, setAudience] = useState<"all_staff" | "selected_staff">("selected_staff");
  const [selected, setSelected] = useState(initialStaffIds);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ success?: string; error?: string }>({});
  const pending = useRef<{ signature: string; id: string } | null>(null);
  const recipients = list(data, "staff_message_recipients");
  const eligibleIds = new Set(recipients.map(staff => staff.id));
  const staffIds = audience === "selected_staff" ? selected.filter(id => eligibleIds.has(id)).sort() : [];
  const term = search.trim().toLowerCase();
  const matches = recipients.filter(staff => String(staff.name).toLowerCase().includes(term));
  const count = audience === "all_staff" ? recipients.length : staffIds.length;
  const ready = Array.isArray(data.staff_message_recipients);
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !ready || !count) return;
    const content = { audience, staffIds, title: title.trim(), body: body.trim() };
    const signature = JSON.stringify(content);
    if (pending.current?.signature !== signature) pending.current = { signature, id: crypto.randomUUID() };
    const parsed = staffMessage.safeParse({ ...content, requestId: pending.current.id });
    if (!parsed.success) {
      setNotice({ error: "Check the recipients, title, and message." });
      return;
    }
    setNotice({});
    setBusy(true);
    try {
      const sent = await run({ operation: "send-staff-message", message: parsed.data }) as { count?: number };
      if (!sent?.count) throw new Error("The send could not be confirmed. Try again to check the result.");
      setNotice({ success: `Message sent to ${sent.count} staff ${sent.count === 1 ? "member" : "members"}.` });
      setTitle("");
      setBody("");
      setSelected([]);
      setSearch("");
      setAudience("selected_staff");
      pending.current = null;
    } catch (error) {
      setNotice({ error: error instanceof Error ? error.message : "The message could not be sent." });
    } finally {
      setBusy(false);
    }
  }

  const history = list(data, "sent_staff_messages");
  return (
    <div className={styles.grid}>
      <section className="panel padded-panel" aria-label="Compose in-app staff message">
        <div className="panel-head">
          <div>
            <h2>Send a staff message</h2>
            <p>Your message appears in the recipients’ Notifications inbox.</p>
          </div>
          <span className="feature-icon cobalt"><MessageSquareText size={20} aria-hidden="true" /></span>
        </div>
        <form className="record-form" onSubmit={send}>
          <fieldset className={`stack-field ${styles.audience}`} disabled={busy || !ready}>
            <legend>Recipients</legend>
            <div className={styles.choices}>
              <label className={audience === "all_staff" ? styles.chosen : undefined}>
                <input type="radio" name="staff-message-audience" checked={audience === "all_staff"} onChange={() => setAudience("all_staff")} />
                <span>All staff<small>{recipients.length} active staff {recipients.length === 1 ? "account" : "accounts"}</small></span>
              </label>
              <label className={audience === "selected_staff" ? styles.chosen : undefined}>
                <input type="radio" name="staff-message-audience" checked={audience === "selected_staff"} onChange={() => setAudience("selected_staff")} />
                <span>Selected staff<small>Choose who receives this message</small></span>
              </label>
            </div>
            {ready && audience === "selected_staff" && recipients.length > 0 && (
              <div className={styles.picker}>
                <div className={styles.search}>
                  <Search size={16} aria-hidden="true" />
                  <input aria-label="Search staff recipients" placeholder="Search staff by name" value={search} onChange={event => setSearch(event.target.value)} />
                </div>
                <div className={styles.recipientList}>
                  {matches.map(staff => (
                    <label key={staff.id}>
                      <input
                        type="checkbox"
                        checked={staffIds.includes(staff.id)}
                        disabled={staffIds.length === 500 && !staffIds.includes(staff.id)}
                        onChange={event => setSelected(previous => event.target.checked
                          ? [...previous, staff.id] : previous.filter(id => id !== staff.id))}
                      />
                      {String(staff.name)}
                    </label>
                  ))}
                  {!matches.length && <p>No staff match your search.</p>}
                </div>
                {staffIds.length === 500 && <small>You can select up to 500 staff for one message.</small>}
              </div>
            )}
          </fieldset>
          <label className="stack-field">Title
            <input required maxLength={160} value={title} disabled={busy || !ready} onChange={event => setTitle(event.target.value)} />
          </label>
          <label className="stack-field">Message
            <textarea required rows={5} maxLength={4000} value={body} disabled={busy || !ready} onChange={event => setBody(event.target.value)} />
          </label>
          {!ready && <Notice type="error">In-app messaging is currently unavailable.</Notice>}
          {ready && !recipients.length && <Notice>There are no active staff accounts available to receive a message.</Notice>}
          {notice.error && <Notice type="error">{notice.error}</Notice>}
          {notice.success && <Notice type="success">{notice.success}</Notice>}
          <div className={styles.footer}>
            <span><UsersRound size={16} aria-hidden="true" />{count} {count === 1 ? "recipient" : "recipients"}</span>
            <button type="submit" className="button button-primary" disabled={busy || !ready || !count || !title.trim() || !body.trim()}>
              <Send size={16} aria-hidden="true" />{busy ? "Sending…" : "Send message"}
            </button>
          </div>
        </form>
      </section>
      <section className="panel padded-panel">
        <div className="panel-head">
          <h2>Recent in-app messages</h2>
          <Link className="text-link" href={base + "/notifications"}>Notifications</Link>
        </div>
        {history.length ? (
          <div className={styles.history}>
            {history.map(message => {
              const sentCount = Number(message.staff_message_recipient_count);
              const members = Array.isArray(message.notification_staff_recipients)
                ? message.notification_staff_recipients.map(recipient => rowName(data, "staff", recipient.staff_id)).filter(name => name !== "—")
                : [];
              return (
                <details key={message.id}>
                  <summary>
                    <span className={styles.historyTitle}>{String(message.title)}</span>
                    <span className={styles.meta}>
                      <span>{message.staff_message_audience === "all_staff" ? "All staff" : "Selected staff"} · {sentCount} {sentCount === 1 ? "recipient" : "recipients"}</span>
                      <PublishedTime value={message.published_at} timezone={timezone} />
                    </span>
                  </summary>
                  {message.staff_message_audience === "selected_staff" && members.length > 0 && <p className={styles.recipientNames}>To {members.join(", ")}</p>}
                  <p className={styles.body}>{String(message.body ?? "")}</p>
                </details>
              );
            })}
          </div>
        ) : <Empty title="No staff messages sent yet" text="Messages sent through this form will appear here." />}
      </section>
    </div>
  );
}

export function NotificationsInbox({ data }: { data: Data }) {
  const timezone = String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata");
  const notifications = list(data, "notifications").slice().sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
  return (
    <>
      <PageHeading title="Notifications" detail="Staff messages and institutional updates." />
      {notifications.length ? (
        <div className={styles.inbox}>
          {notifications.map(message => (
            <article className={`panel ${styles.notification}`} key={message.id}>
              <span className="feature-icon cobalt"><Bell size={19} aria-hidden="true" /></span>
              <div>
                <div className={styles.notificationHeader}>
                  <h2>{String(message.title)}</h2>
                  <PublishedTime value={message.published_at} timezone={timezone} />
                </div>
                {Boolean(message.staff_message_sender) && <p className={styles.sender}>From {String(message.staff_message_sender)}</p>}
                <p className={styles.body}>{String(message.body ?? "")}</p>
              </div>
            </article>
          ))}
        </div>
      ) : <div className="panel"><Empty title="No notifications yet" text="Messages and institutional updates will appear here." /></div>}
    </>
  );
}
