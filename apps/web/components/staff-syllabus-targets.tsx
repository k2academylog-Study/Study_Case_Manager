import { list, rowName, type Data, type Item } from "@/lib/catalog";
import { academicDate, dateKey } from "@/lib/metrics";
import { trackerDateRange } from "@/lib/syllabus-tracker";
import { assignedSyllabusPlans, planItems } from "@/lib/syllabus-tracker-plans";

export function StaffSyllabusTargets({ data, assignments }: { data: Data; assignments: Item[] }) {
  const plans = assignedSyllabusPlans(data, assignments);
  const byAssignment = new Map(assignments.filter(a => a.active !== false).map(a => [a.id, a]));
  const percentages = list(data, "syllabus_targets").filter(t => byAssignment.has(String(t.staff_assignment_id)));
  if (!plans.length && !percentages.length) return null;

  const today = dateKey(new Date(), String(list(data, "institution_settings")[0]?.timezone ?? "Asia/Kolkata"));
  const topics = new Map(list(data, "topics").map(t => [t.id, t]));
  const subtopics = new Map(list(data, "subtopics").map(t => [t.id, t]));
  const targets = [
    ...plans.map(plan => {
      const period = plan.period === "week" ? "week" : "month";
      const range = trackerDateRange(period, String(plan.period_start));
      const items = planItems(plan).map(item => {
        const sub = item.kind === "subtopic" ? subtopics.get(item.id) : undefined;
        const topic = topics.get(String(sub?.topic_id ?? item.id));
        if (!topic || (item.kind === "subtopic" && !sub)) return "Curriculum item unavailable";
        return [rowName(data, "chapters", topic.chapter_id), topic.name, sub?.name].filter(Boolean).join(" › ");
      });
      return { id: plan.id, scope: plan, due: range.to, items,
        label: (period === "week" ? "Weekly" : "Monthly") + " · " + range.label };
    }),
    ...percentages.map(target => ({
      id: target.id, scope: byAssignment.get(String(target.staff_assignment_id))!,
      due: String(target.target_on), items: [target.target_completion + "% completion"],
      label: "Due " + academicDate(new Date(target.target_on + "T12:00:00Z"), "UTC", true),
    })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  const previous = targets.filter(t => t.due < today).reverse();
  function renderTarget({ id, scope, label, items }: typeof targets[number]) {
    return <article key={id} style={{ borderTop: "1px solid var(--line)", paddingBlock: 12, overflowWrap: "anywhere" }}>
      <strong>{rowName(data, "subjects", scope.subject_id)} · {rowName(data, "batches", scope.batch_id)}</strong>
      <div style={{ color: "var(--cobalt)", marginBlock: 5 }}>{label}</div>
      <ul style={{ listStyle: "disc", paddingInlineStart: 20 }}>
        {items.map((item, index) => <li key={index}>{item}</li>)}
      </ul>
    </article>;
  }
  return <section className="panel padded-panel" aria-label="Target Syllabus" style={{ marginBlock: 16 }}>
    <div className="panel-head"><h2>Target Syllabus</h2></div>
    {targets.filter(t => t.due >= today).map(renderTarget)}
    {previous.length > 0 && <details>
      <summary style={{ cursor: "pointer" }}>Previous targets ({previous.length})</summary>
      {previous.map(renderTarget)}
    </details>}
  </section>;
}
