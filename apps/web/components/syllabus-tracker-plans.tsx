"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { academicDate } from "@/lib/metrics";
import {
  buildPlanComparisons, curriculumForPlan, getSyllabusPlanScopes, planItemKey, planItems, planScopeKey,
  type PlanItem, type PlanPeriod, type PlanScope,
} from "@/lib/syllabus-tracker-plans";
import type { SyllabusTrackerFilters, SyllabusTrackerResult } from "@/lib/syllabus-tracker";
import { Modal, type RunCommand } from "./records";
import { Empty, Notice, Status } from "./ui";

function scopeLabel(data: Data, scope: PlanScope) {
  const batch = list(data, "batches").find(item => item.id === scope.batchId);
  return [rowName(data, "subjects", scope.subjectId), rowName(data, "classes", batch?.class_id), batch?.name,
    batch?.academic_year_id ? rowName(data, "academic_years", batch.academic_year_id) : null].filter(Boolean).join(" · ");
}

type PlansProps = {
  data: Data;
  period: PlanPeriod | null;
  range: SyllabusTrackerResult["range"];
  run: RunCommand;
};

export function SyllabusTrackerPlans({ data, period, range, classId, batchId, subjectId, run }:
  PlansProps & Pick<SyllabusTrackerFilters, "classId" | "batchId" | "subjectId">) {
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const scopes = useMemo(() => getSyllabusPlanScopes(data, { classId, batchId, subjectId }),
    [data, classId, batchId, subjectId]);
  const comparisons = useMemo(() => period ? buildPlanComparisons(data, scopes, period, range) : [],
    [data, scopes, period, range]);

  return <>
    <section className="panel padded-panel" aria-labelledby="target-syllabus-heading">
      <div className="panel-head">
        <div>
          <h2 id="target-syllabus-heading">Target Syllabus</h2>
          <p>{period ? range.label : "Select Week wise or Month wise to plan the syllabus."}</p>
        </div>
        {period && <button type="button" className="button button-primary" disabled={!scopes.length}
          onClick={() => setEditing("")}>
          <Plus size={16} /> Set target
        </button>}
      </div>
      {notice && <Notice type="success" onDismiss={() => setNotice("")}>{notice}</Notice>}
      {period && (comparisons.length ? (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Subject and batch</th><th>Planned topics and subtopics</th><th>Actions</th></tr></thead>
            <tbody>{comparisons.map(({ scope, plan, items }) => (
              <tr key={plan.id}>
                <td>{scopeLabel(data, scope)}</td>
                <td><ul>{items.map(item => <li key={item.key}>{item.label}</li>)}</ul></td>
                <td><button type="button" className="text-link" onClick={() => setEditing(planScopeKey(scope.batchId, scope.subjectId))}>Edit target</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <Empty title="No targets for this period" text={scopes.length
        ? "Set a target to choose topics and subtopics for a subject and batch."
        : "Choose a class and batch with a curriculum for the subject."} />)}
    </section>

    {period && <section className="panel padded-panel" aria-labelledby="actual-syllabus-heading">
      <div className="panel-head">
        <div>
          <h2 id="actual-syllabus-heading">Actual Syllabus</h2>
          <p>Coverage across teachers for each subject and batch through {academicDate(new Date(range.to + "T12:00:00Z"), "UTC")}.</p>
        </div>
      </div>
      {comparisons.length ? <div className="table-scroll">
        <table>
          <thead><tr><th>Subject and batch</th><th>Target syllabus item</th><th>Actual status</th></tr></thead>
          {comparisons.map(({ scope, plan, items, completed }) => (
            <tbody key={plan.id}>{items.map((item, index) => (
              <tr key={item.key}>
                {index === 0 && <th scope="rowgroup" rowSpan={items.length}>
                  {scopeLabel(data, scope)}
                  <div><small>{completed} of {items.length} targets completed</small></div>
                </th>}
                <td>{item.label}</td>
                <td><Status value={item.status} /></td>
              </tr>
            ))}</tbody>
          ))}
        </table>
      </div> : <Empty title="No targets to compare" text="Set a target to see how it compares with the teaching records." />}
    </section>}

    {period && editing !== null && (
      <PlanEditor data={data} scopes={scopes} initialScopeKey={editing} period={period} range={range} run={run}
        close={() => setEditing(null)} onSaved={removed => {
          setEditing(null);
          setNotice(removed ? "Syllabus target removed." : "Syllabus target saved.");
        }} />
    )}
  </>;
}

function PlanEditor({ data, scopes, initialScopeKey, period, range, run, close, onSaved }:
  Omit<PlansProps, "period"> & {
    period: PlanPeriod; scopes: PlanScope[]; initialScopeKey: string; close: () => void; onSaved: (removed: boolean) => void;
  }) {
  const options = useMemo(() => scopes.map(scope => ({
    scope, key: planScopeKey(scope.batchId, scope.subjectId), label: scopeLabel(data, scope),
  })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })), [data, scopes]);
  const [scopeKey, setScopeKey] = useState(initialScopeKey || (options.length === 1 ? options[0].key : ""));
  const scope = options.find(item => item.key === scopeKey)?.scope;
  const existing = list(data, "syllabus_tracker_plans").find(plan =>
    plan.batch_id === scope?.batchId && plan.subject_id === scope?.subjectId && plan.period === period && plan.period_start === range.from
  );
  const [busy, setBusy] = useState(false);
  return <Modal title={period === "week" ? "Weekly syllabus target" : "Monthly syllabus target"} close={() => { if (!busy) close(); }}>
    <p>{range.label}</p>
    <label className="stack-field">Subject and batch
      <select value={scopeKey} onChange={event => setScopeKey(event.target.value)} disabled={busy}>
        <option value="">Select subject and batch</option>
        {options.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </label>
    {scope && <PlanSelection key={scopeKey} data={data} scope={scope} existing={existing}
      period={period} periodStart={range.from} run={run} onSaved={onSaved} busy={busy} setBusy={setBusy} />}
  </Modal>;
}

function PlanSelection({ data, scope, existing, period, periodStart, run, onSaved, busy, setBusy }: {
  data: Data; scope: PlanScope; existing?: Item; period: PlanPeriod;
  periodStart: string; run: RunCommand; onSaved: (removed: boolean) => void;
  busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const curriculum = useMemo(() => curriculumForPlan(data, scope), [data, scope]);
  const available = useMemo(() => new Set(curriculum.flatMap(({ topics }) => topics.flatMap(({ topic, subtopics }) => [
    planItemKey({ kind: "topic", id: topic.id }),
    ...subtopics.map(subtopic => planItemKey({ kind: "subtopic", id: subtopic.id })),
  ]))), [curriculum]);
  const saved = planItems(existing);
  const [selected, setSelected] = useState(() => new Map(saved.filter(item => available.has(planItemKey(item)))
    .map(item => [planItemKey(item), item])));
  const [error, setError] = useState("");
  const removing = selected.size === 0 && Boolean(existing);

  function toggle(item: PlanItem, checked: boolean, childIds: string[] = []) {
    setSelected(previous => {
      const next = new Map(previous);
      const key = planItemKey(item);
      if (checked) {
        next.set(key, item);
        for (const id of childIds) next.delete(planItemKey({ kind: "subtopic", id }));
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!selected.size && !existing)) return;
    setBusy(true);
    setError("");
    try {
      await run({
        operation: "syllabus-tracker-plan", batchId: scope.batchId, subjectId: scope.subjectId,
        period, periodStart, items: [...selected.values()],
      });
      onSaved(removing);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} style={{ marginTop: 14 }}>
    {error && <Notice type="error">{error}</Notice>}
    {saved.some(item => !available.has(planItemKey(item))) &&
      <Notice>Some saved items are unavailable in this curriculum. Saving will remove those items from the target.</Notice>}
    {curriculum.length ? <div className="syllabus-tree">
      {curriculum.map(({ chapter, topics }, index) => <details key={chapter.id} open={index === 0}>
        <summary><strong>{String(chapter.name)}</strong></summary>
        <div>{topics.map(({ topic, subtopics }) => {
          const target: PlanItem = { kind: "topic", id: topic.id };
          const whole = selected.has(planItemKey(target));
          return <div key={topic.id} style={{ marginBlock: 8 }}>
            <label className="checkbox-field">
              <input type="checkbox" checked={whole} disabled={busy}
                onChange={event => toggle(target, event.target.checked, subtopics.map(item => item.id))} />
              <strong>{String(topic.name)}</strong>{subtopics.length > 0 && <small>Whole topic</small>}
            </label>
            {subtopics.length > 0 && <div style={{ paddingInlineStart: 24 }}>
              {subtopics.map(subtopic => {
                const child: PlanItem = { kind: "subtopic", id: subtopic.id };
                return <label className="checkbox-field" key={subtopic.id}>
                  <input type="checkbox" checked={whole || selected.has(planItemKey(child))} disabled={busy || whole}
                    onChange={event => toggle(child, event.target.checked)} />
                  {String(subtopic.name)}
                </label>;
              })}
            </div>}
          </div>;
        })}</div>
      </details>)}
    </div> : <Empty title="No curriculum topics for this subject" text="Add topics for this class, subject, and academic year before setting a target." />}
    <div className="form-actions" style={{ alignItems: "center", marginTop: 12 }}>
      <span>{selected.size} selected</span>
      <button type="submit" className="button button-primary" disabled={busy || (!selected.size && !existing)}>
        {busy ? "Saving…" : removing ? "Remove target" : "Save target"}
      </button>
    </div>
  </form>;
}
