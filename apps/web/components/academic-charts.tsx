"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { BookOpen, ClipboardCheck, ClipboardList, GraduationCap } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { list, rowName, type Data } from "@/lib/catalog";
import { attendance, average, byPeriod, marks, relativeDate, syllabusProgress, workCompletion, type Filters, type scope, type subjectBreakdown } from "@/lib/metrics";
import { AnimatedCard, AnimatedChart, AnimatedCounter, useClientReducedMotion } from "./motion";
import { Empty } from "./ui";
import styles from "./academic-charts.module.css";

const metrics = {
  Attendance: { label: "Attendance", tone: "cobalt", color: "var(--cobalt)", icon: ClipboardCheck },
  Assessment: { label: "Average score", tone: "blue", color: "var(--cobalt-dark)", icon: GraduationCap },
  Submissions: { label: "Submissions", tone: "navy", color: "var(--navy)", icon: ClipboardList },
  Syllabus: { label: "Syllabus completion", tone: "crimson", color: "var(--crimson-dark)", icon: BookOpen },
} as const;

const number = new Intl.NumberFormat("en-IN");
const names = new Intl.Collator("en", { numeric: true });
const rate = (value: number | null) => value == null ? "—" : `${value}%`;
const percentages = [0, 25, 50, 75, 100];
const chartTick = { fill: "#5b647a", fontSize: 11 };
const tooltip = { border: "1px solid var(--line)", borderRadius: 10, fontSize: ".8rem", boxShadow: "0 6px 20px #0b1f4c12" };

type Scoped = ReturnType<typeof scope>;
type TrendMetric = Exclude<keyof typeof metrics, "Syllabus">;
type Breakdown = { label: string; count: number; color: string };
type Comparison = { name: string } & Record<string, string | number | null>;
type Series = { key: string; label: string; color: string };

function ChartCard({ title, detail, controls, children }: {
  title: string;
  detail: string;
  controls?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`panel ${styles.card}`} aria-label={title}>
      <div className={styles.cardHeader}>
        <div>
          <h2>{title}</h2>
          <p>{detail}</p>
        </div>
        {controls}
      </div>
      {children}
    </section>
  );
}

function ComparisonChart({ rows, series }: { rows: Comparison[]; series: Series[] }) {
  const reduced = useClientReducedMotion();
  const height = Math.max(214, rows.length * (series.length > 1 ? 34 : 28) + 30);

  return (
    <>
      {series.length > 1 && (
        <ul className={styles.seriesLegend}>
          {series.map(({ key, label, color }) => (
            <li key={key}><i style={{ background: color }} aria-hidden="true" />{label}</li>
          ))}
        </ul>
      )}
      <div className={styles.comparisonScroll}>
        <ResponsiveContainer width="100%" height={height} minWidth={0}>
          <BarChart layout="vertical" data={rows} margin={{ top: 6, right: 17, bottom: 0, left: 0 }} barGap={4}>
            <CartesianGrid horizontal={false} stroke="var(--line)" strokeDasharray="3 4" />
            <XAxis type="number" domain={[0, 100]} ticks={percentages} tickFormatter={value => `${value}%`} tick={chartTick} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={125} tickMargin={8} interval={0} tick={chartTick} tickFormatter={value => String(value).length > 20 ? `${String(value).slice(0, 19)}…` : value} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltip} cursor={{ fill: "var(--cobalt-soft)" }} formatter={value => typeof value === "number" ? rate(value) : "—"} />
            {series.map(({ key, label, color }) => (
              <Bar key={key} dataKey={key} name={label} fill={color} radius={[0, 5, 5, 0]} maxBarSize={15} isAnimationActive={!reduced} animationDuration={380} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className={styles.dataTable}>
        <summary>View data table</summary>
        <div className="table-scroll">
          <table>
            <thead><tr><th scope="col">Group</th>{series.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id ?? row.name}>
                  <th scope="row">{row.name}</th>
                  {series.map(({ key }) => <td key={key}>{typeof row[key] === "number" ? rate(row[key]) : "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function Distribution({ slices, value, denominator }: { slices: Breakdown[]; value: number | null; denominator: string }) {
  const reduced = useClientReducedMotion();
  const visible = slices.filter(slice => slice.count > 0);
  if (!visible.length) return <Empty title="No records for these filters" text="Choose a different scope or date range." />;

  return (
    <div className={styles.distribution}>
      <div className={styles.donut}>
        <ResponsiveContainer width="100%" height={188} minWidth={0}>
          <PieChart>
            <Pie
              data={visible}
              nameKey="label"
              dataKey="count"
              innerRadius={57}
              outerRadius={81}
              startAngle={90}
              endAngle={-270}
              paddingAngle={3}
              cornerRadius={5}
              stroke="none"
              isAnimationActive={!reduced}
              animationDuration={420}
            >
              {visible.map(slice => <Cell key={slice.label} fill={slice.color} />)}
            </Pie>
            <Tooltip contentStyle={tooltip} formatter={value => typeof value === "number" ? number.format(value) : "—"} />
          </PieChart>
        </ResponsiveContainer>
        <div className={styles.donutValue}>
          <strong><AnimatedCounter value={value} suffix="%" /></strong>
          <small>{denominator}</small>
        </div>
      </div>
      <ul className={styles.countLegend}>
        {slices.map(slice => (
          <li key={slice.label}>
            <i style={{ background: slice.color }} aria-hidden="true" />
            <span>{slice.label}</span>
            <strong>{number.format(slice.count)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function cohortComparison(data: Data, scoped: Scoped, grouping: "class" | "batch"): Comparison[] {
  const batches = new Map(scoped.batches.map(batch => [batch.id, batch]));
  const batchByAssignment = new Map(scoped.assignments.map(assignment => [assignment.id, batches.get(String(assignment.batch_id))]));
  const cohortByAssessment = new Map(scoped.assessments.map(assessment => {
    const batch = batchByAssignment.get(String(assessment.staff_assignment_id));
    return [assessment.id, grouping === "class" ? batch?.class_id : batch?.id];
  }));
  const scoresByCohort = Map.groupBy(scoped.scores, score => cohortByAssessment.get(String(score.assessment_id)));
  const groups = grouping === "class" ? list(data, "classes") : scoped.batches;
  const batchNameCounts = Map.groupBy(scoped.batches, batch => `${batch.class_id}:${batch.name}`);

  return groups.flatMap(row => {
    const score = average(marks(data, scoresByCohort.get(row.id) ?? []));
    if (score == null) return [];
    if (grouping === "class") return [{ id: row.id, name: String(row.name), score }];
    const duplicate = (batchNameCounts.get(`${row.class_id}:${row.name}`)?.length ?? 0) > 1;
    const name = `${rowName(data, "classes", row.class_id)} · ${row.name}${duplicate ? ` · ${rowName(data, "academic_years", row.academic_year_id)}` : ""}`;
    return [{ id: row.id, name, score }];
  }).sort((a, b) => names.compare(a.name, b.name));
}

export function AcademicCharts({ base, data, filters, scoped, subjects, today }: {
  base: string;
  data: Data;
  filters: Filters;
  scoped: Scoped;
  subjects: ReturnType<typeof subjectBreakdown>;
  today: string;
}) {
  const reduced = useClientReducedMotion();
  const [metric, setMetric] = useState<TrendMetric>("Attendance");
  const [distribution, setDistribution] = useState<"attendance" | "assignments">("attendance");
  const [grouping, setGrouping] = useState<"class" | "batch">("class");
  const { attend, scores, submissions, syllabus } = useMemo(() => ({
    attend: attendance(scoped.records, list(data, "institution_settings")[0]),
    scores: marks(data, scoped.scores),
    submissions: workCompletion(data, scoped, today),
    syllabus: syllabusProgress(data, scoped.progress, scoped.assignments),
  }), [data, scoped, today]);
  const buckets = useMemo(() => {
    const weeks = byPeriod(data, filters, today);
    return weeks.filter((_, index) => !filters.from ||
      relativeDate(filters.to ?? today, -7 * (weeks.length - index - 1)) >= filters.from);
  }, [data, filters, today]);
  const cohorts = useMemo(() => cohortComparison(data, scoped, grouping), [data, scoped, grouping]);
  const batchCount = filters.staffId || filters.subjectId
    ? new Set(scoped.assignments.map(assignment => assignment.batch_id)).size
    : scoped.batches.length;
  const distributionData = distribution === "attendance"
    ? [
        { label: "Attended", count: attend.attended, color: "#168875" },
        { label: "Missed", count: attend.missed, color: "var(--crimson)" },
      ]
    : [
        { label: "Handed in", count: submissions.handedIn, color: "#168875" },
        { label: "Overdue", count: submissions.overdue, color: "#db8935" },
        { label: "Pending", count: submissions.expected - submissions.handedIn - submissions.overdue, color: "#64748b" },
      ];
  const stats = [
    { key: "Attendance", value: attend.rate, detail: `${number.format(attend.attended)} of ${number.format(attend.eligible)} counted as attended`, href: base + "/attendance" },
    { key: "Assessment", value: average(scores), detail: `${number.format(scores.length)} finalized scores`, href: "#staff-assessments" },
    { key: "Submissions", value: submissions.rate, detail: `${number.format(submissions.handedIn)} of ${number.format(submissions.expected)} expected`, href: base + "/class-sessions" },
    { key: "Syllabus", value: syllabus, detail: "Current weighted topic completion", href: base + "/syllabus" },
  ] as const;

  return (
    <div className={styles.analytics}>
      <div className={styles.scope}>
        <Link href={base + "/students"}><strong><AnimatedCounter value={scoped.students.filter(student => student.active !== false).length} /></strong> active students</Link>
        <Link href={base + "/batches"}><strong><AnimatedCounter value={batchCount} /></strong> batches</Link>
        <Link href={base + "/staff"}><strong><AnimatedCounter value={new Set(scoped.assignments.map(assignment => assignment.staff_id)).size} /></strong> assigned teachers</Link>
      </div>
      <div className={styles.stats}>
        {stats.map(({ key, value, detail, href }, index) => {
          const { icon: Icon, label, tone } = metrics[key];
          return (
            <AnimatedCard index={index} key={key}>
              <Link className={`panel ${styles.stat}`} href={href}>
                <div><span className={`small-icon ${tone}`}><Icon size={17} aria-hidden="true" /></span><span>{label}</span></div>
                <strong><AnimatedCounter value={value} suffix="%" /></strong>
                <small>{detail}</small>
              </Link>
            </AnimatedCard>
          );
        })}
      </div>
      <div className={styles.overview}>
        <ChartCard title="Weekly trends" detail="The latest seven weeks in the selected period">
          <div className={styles.segmented} role="group" aria-label="Weekly trend metric">
            {(["Attendance", "Assessment", "Submissions"] as const).map(option => (
              <button key={option} type="button" aria-pressed={metric === option} onClick={() => setMetric(option)}>
                {metric === option && (
                  <motion.span
                    layoutId="weekly-trend-pill"
                    className={styles.segmentedPill}
                    transition={{ duration: reduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                  />
                )}
                <span>{option}</span>
              </button>
            ))}
          </div>
          {buckets.some(week => week[metric] != null) ? (
            <AnimatedChart chartKey={metric}>
              <ResponsiveContainer width="100%" height={218} minWidth={0}>
                <BarChart data={buckets} margin={{ top: 10, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
                  <XAxis dataKey="date" axisLine={false} tickLine={false} tick={chartTick} tickMargin={9} />
                  <YAxis width={42} domain={[0, 100]} ticks={percentages} tickFormatter={value => `${value}%`} tick={chartTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltip} cursor={{ fill: "var(--cobalt-soft)" }} labelFormatter={label => `Week ending ${label}`} formatter={value => typeof value === "number" ? rate(value) : "—"} />
                  <Bar name={metrics[metric].label} dataKey={metric} fill={metrics[metric].color} radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={!reduced} animationDuration={380} />
                </BarChart>
              </ResponsiveContainer>
            </AnimatedChart>
          ) : <Empty title="No weekly data for these filters" text="Pick another metric or date range." />}
        </ChartCard>
        <ChartCard
          title="Records breakdown"
          detail={distribution === "attendance" ? "Eligible attendance marks" : "Expected assignment submissions"}
          controls={
            <select aria-label="Records breakdown metric" value={distribution} onChange={event => setDistribution(event.target.value as typeof distribution)}>
              <option value="attendance">Attendance</option>
              <option value="assignments">Assignments</option>
            </select>
          }
        >
          <Distribution slices={distributionData} value={distribution === "attendance" ? attend.rate : submissions.rate} denominator={distribution === "attendance" ? "attended" : "handed in"} />
        </ChartCard>
      </div>
      <div className={styles.comparisons}>
        <ChartCard title="Subject performance" detail="Finalized scores and current syllabus coverage">
          {subjects.length ? <ComparisonChart rows={subjects} series={[
            { key: "Average score", label: "Average score", color: "var(--cobalt)" },
            { key: "Syllabus", label: "Syllabus completion", color: "var(--crimson-dark)" },
          ]} /> : <Empty title="No subject data for these filters" />}
        </ChartCard>
        <ChartCard
          title="Performance by cohort"
          detail="Average finalized assessment score"
          controls={
            <select aria-label="Performance grouping" value={grouping} onChange={event => setGrouping(event.target.value as typeof grouping)}>
              <option value="class">By class</option>
              <option value="batch">By batch</option>
            </select>
          }
        >
          {cohorts.length ? <ComparisonChart rows={cohorts} series={[{ key: "score", label: "Average score", color: "var(--cobalt-dark)" }]} /> : <Empty title="No finalized assessment results" />}
        </ChartCard>
      </div>
    </div>
  );
}
