import { list, rowName, type Data, type Item } from "./catalog";
import { attendance, average, byPeriod, dateKey, inRange, marks, percent, scope, syllabusProgress, type Filters } from "./metrics";

export const reportTypes:Record<string,string>={student:"Individual student",staff:"Individual staff",class:"Class",batch:"Batch",subject:"Subject",attendance:"Attendance",assessment:"Assessments",assignment:"Assignments",syllabus:"Syllabus progress",analysis:"AI student performance",communication:"Communication delivery"};
export type ReportFilters=Filters&{type:string;personId?:string;templateId?:string};
export type Section={title:string;headers:string[];rows:string[][]};
export type PieSlice={name:string;value:number;color:string};
export type Report={
  institution:string;
  title:string;
  person?:string;
  period:string;
  generated:string;
  academicYear:string;
  signature?:string;
  logo?:string;
  metrics:[string,string][];
  sections:Section[];
  trend:{date:string;Attendance:number|null;Assessment:number|null;Submissions:number|null}[];
  subjectScores?:{subject:string;score:number}[];
  attendanceBreakdown?:PieSlice[];
  submissionBreakdown?:PieSlice[];
  subjectAttendanceChart?:{subject:string;attendance:number;present:number;absent:number;late:number}[];
  staffSessionBreakdown?:PieSlice[];
  staffTopicBreakdown?:PieSlice[];
  staffSyllabusCompare?:{label:string;target:number;actual:number;gap:number}[];
};
const text=(value:unknown)=>value==null?"—":String(value).replaceAll("_"," ");
const pct=(value:number|null)=>value===null?"—":value.toFixed(1)+"%";
const showDate=(value:unknown)=>text(value).slice(0,10);

function parseAssignmentDetails(item: Item) {
  let kind = "Written assignment";
  let batchId = "";
  let subjectId = "";
  let subtopicIds: string[] = [];
  let details = "";
  if (item.instructions) {
    try {
      const parsed = JSON.parse(String(item.instructions));
      if (parsed && typeof parsed === "object") {
        if (parsed.kind) kind = text(parsed.kind);
        if (parsed.batch_id) batchId = String(parsed.batch_id);
        if (parsed.subject_id) subjectId = String(parsed.subject_id);
        if (Array.isArray(parsed.subtopic_ids)) subtopicIds = parsed.subtopic_ids.map(String);
        if (parsed.details) details = String(parsed.details);
      }
    } catch {
      details = String(item.instructions);
    }
  }
  const titleLower = String(item.title ?? "").toLowerCase();
  const descLower = String(item.description ?? "").toLowerCase();
  if (titleLower.includes("quiz") || descLower.includes("quiz")) kind = "Quiz";
  else if (titleLower.includes("seminar") || descLower.includes("seminar")) kind = "Seminar";
  else if (titleLower.includes("project") || descLower.includes("project")) kind = "Project";
  else if (titleLower.includes("homework") || descLower.includes("homework")) kind = "Homework";
  return { kind, batchId, subjectId, subtopicIds, details };
}

export function makeReport(data:Data,filters:ReportFilters):Report {
  const {type,personId}=filters;
  const template=list(data,"report_templates").find(row=>row.id===filters.templateId&&row.report_type===type);
  const settings=list(data,"institution_settings")[0];
  const today=dateKey(new Date(),String(settings?.timezone??"Asia/Kolkata"));
  const student=type==="student"?list(data,"students").find(r=>r.id===personId):undefined;
  const teacher=type==="staff"?list(data,"staff").find(r=>r.id===personId):undefined;
  const scopedFilters=teacher?{...filters,staffId:teacher.id}:filters;
  const scoped=scope(data,scopedFilters);
  const allAssignmentsMap=new Map(list(data,"staff_assignments").map(a=>[a.id,a]));
  const studentEnrollments=student?list(data,"student_enrollments").filter(r=>r.student_id===student.id):[];
  const isStudentEnrolledOn=(batchId:unknown,day:unknown)=>{
    if(!student)return true;
    if(studentEnrollments.length===0)return batchId===student.batch_id;
    const d=String(day??"");
    return studentEnrollments.some(e=>e.batch_id===batchId&&(!d||(String(e.starts_on)<=d&&(!e.ends_on||String(e.ends_on)>=d))));
  };
  const studentBatchIds=student?new Set([String(student.batch_id),...studentEnrollments.map(e=>String(e.batch_id))]):new Set<string>();

  const attendanceRows=scoped.records.filter(row=>!student||row.student_id===student.id);
  const attendanceSessionIds=new Set(attendanceRows.map(r=>String(r.session_id)));
  const conductedSessions=student
    ? scoped.sessions.filter(s=>{
        if(attendanceSessionIds.has(s.id))return true;
        const asgn=allAssignmentsMap.get(String(s.staff_assignment_id));
        return isStudentEnrolledOn(asgn?.batch_id,s.date);
      })
    : scoped.sessions;
  const scoreRows=scoped.scores.filter(row=>!student||row.student_id===student.id);
  const submissionRows=scoped.submissions.filter(row=>!student||row.student_id===student.id);
  const attendanceTotals=attendance(attendanceRows,settings);
  const sessions=new Map(scoped.sessions.map(row=>[row.id,row]));
  const lookupAssessment=new Map(scoped.assessments.map(row=>[row.id,row]));
  const lookupAssignment=new Map(list(data,"assignments").map(row=>[row.id,row]));
  const subject=(item?:Item)=>rowName(data,"subjects",allAssignmentsMap.get(String(item?.staff_assignment_id))?.subject_id);
  const missed=attendanceRows.filter(row=>row.status==="absent" || (row.status==="late"&&settings?.late_present===false) || (row.status==="excused"&&settings?.exclude_excused===false));
  const topicsMap=new Map(list(data,"topics").map(t=>[t.id,t]));
  const subtopicsMap=new Map(list(data,"subtopics").map(st=>[st.id,st]));
  const chaptersMap=new Map(list(data,"chapters").map(ch=>[ch.id,ch]));
  const sessionTopicsList=list(data,"session_topics");
  const sessionSubtopicsList=list(data,"session_subtopics");
  const coverage=[...sessionTopicsList.map(row=>({...row,session_id:row.session_id,revision:row.revision,name:rowName(data,"topics",row.topic_id)})),...sessionSubtopicsList.map(row=>({...row,session_id:row.session_id,revision:row.revision,name:rowName(data,"subtopics",row.subtopic_id)}))];
  const batch=list(data,"batches").find(r=>r.id===(student?.batch_id??filters.batchId));
  const academicYear=batch?rowName(data,"academic_years",batch.academic_year_id):list(data,"academic_years").find(r=>inRange(filters.to??today,String(r.starts_on),String(r.ends_on)))?.name??"All academic years";
  const included=(...types:string[])=>types.includes(type)||["class","batch","subject"].includes(type);
  const sections:Section[]=[];
  const add=(title:string,headers:string[], rows:string[][])=>sections.push({title,headers,rows});

  const studentTeachingAssignments=student?scoped.assignments.filter(a=>studentBatchIds.has(String(a.batch_id))):scoped.assignments;
  const studentTeachingIds=new Set(studentTeachingAssignments.map(a=>a.id));
  const studentProgress=student?scoped.progress.filter(p=>studentTeachingIds.has(String(p.staff_assignment_id))):scoped.progress;

  let metrics:[string,string][]=[
    ["Attendance",pct(attendanceTotals.rate)],["Eligible attendance entries",String(attendanceTotals.eligible)],["Average assessment",pct(average(marks(data,scoreRows)))],["Syllabus progress",pct(syllabusProgress(data,studentProgress,studentTeachingAssignments))],
  ];
  let subjectScores:{subject:string;score:number}[]|undefined;
  let attendanceBreakdown:PieSlice[]|undefined;
  let submissionBreakdown:PieSlice[]|undefined;
  let subjectAttendanceChart:{subject:string;attendance:number;present:number;absent:number;late:number}[]|undefined;
  let staffSessionBreakdown:PieSlice[]|undefined;
  let staffTopicBreakdown:PieSlice[]|undefined;
  let staffSyllabusCompare:{label:string;target:number;actual:number;gap:number}[]|undefined;

  // Student-specific assignments & late submissions across assigned_on, due_on, or submission timestamp in period
  const studentWorkItems=student?(() => {
    const allSubs=list(data,"assignment_submissions").filter(s=>s.student_id===student.id);
    const subByAssignment=new Map(allSubs.map(s=>[String(s.assignment_id),s]));
    const assignmentTopicsByWork=Map.groupBy(list(data,"assignment_topics"),r=>String(r.assignment_id));
    return list(data,"assignments").flatMap(w=>{
      const meta=parseAssignmentDetails(w);
      const staffAsgn=allAssignmentsMap.get(String(w.staff_assignment_id));
      const targetBatchId=meta.batchId||staffAsgn?.batch_id;
      const targetSubjectId=meta.subjectId||staffAsgn?.subject_id;
      if(filters.subjectId && String(targetSubjectId)!==filters.subjectId)return [];
      if(filters.staffId && String(staffAsgn?.staff_id)!==filters.staffId)return [];
      if(filters.batchId && String(targetBatchId)!==filters.batchId)return [];
      if(!studentBatchIds.has(String(targetBatchId)) && !subByAssignment.has(w.id))return [];
      const sub=subByAssignment.get(w.id);
      const inPeriod=(!filters.from&&!filters.to)
        || inRange(w.assigned_on,filters.from,filters.to)
        || inRange(w.due_on,filters.from,filters.to)
        || (sub && inRange(String(sub.updated_at??sub.created_at??""),filters.from,filters.to));
      if(!inPeriod)return [];
      const isLate=sub?.status==="late" || Boolean(sub && String(sub.feedback??"").toLowerCase().includes("late"));
      const topicNames=(assignmentTopicsByWork.get(w.id)??[]).map(t=>rowName(data,"topics",t.topic_id)).filter(n=>n!=="—");
      const subtopicNames=meta.subtopicIds.map(sid=>rowName(data,"subtopics",sid)).filter(n=>n!=="—");
      const topicSummary=[...topicNames,...subtopicNames].join(", ") || "—";
      const subjectName=rowName(data,"subjects",targetSubjectId);
      return [{work:w,meta,sub,isLate,topicSummary,subjectName}];
    }).sort((a,b)=>String(b.work.due_on??b.work.assigned_on).localeCompare(String(a.work.due_on??a.work.assigned_on)));
  })():[];

  const extraSessionLateSubmissions=student?(() => {
    const lateItems=studentWorkItems.filter(item=>item.isLate);
    const lateAssignmentDates=new Set(lateItems.flatMap(item=>[showDate(item.work.due_on),showDate(item.sub?.updated_at??item.sub?.created_at)]));
    const lateAssignmentTitles=lateItems.map(item=>String(item.work.title??"").trim().toLowerCase()).filter(Boolean);
    return attendanceRows.filter(r=>{
      if(!r.assignment_submitted)return false;
      const rem=String(r.remarks??"").toLowerCase();
      if(!rem.includes("late submission")&&!rem.includes("submitted late"))return false;
      if(lateAssignmentTitles.some(t=>rem.includes(t)))return false;
      const sessDate=showDate(sessions.get(String(r.session_id))?.date);
      return !lateAssignmentDates.has(sessDate);
    });
  })():[];

  if(student){
    const conductedCount=Math.max(conductedSessions.length,attendanceRows.length);
    const presentCount=attendanceRows.filter(r=>r.status==="present").length;
    const absentCount=attendanceRows.filter(r=>r.status==="absent").length;
    const lateClassCount=attendanceRows.filter(r=>r.status==="late").length;
    const excusedCount=attendanceRows.filter(r=>r.status==="excused").length;
    const attentiveCount=attendanceRows.filter(r=>r.attentive===true).length;
    const lateSubmissionsCount=studentWorkItems.filter(item=>item.isLate).length+extraSessionLateSubmissions.length;
    const submittedCount=studentWorkItems.filter(item=>item.sub&&["submitted","late","under_review","evaluated"].includes(String(item.sub.status))).length;

    const finalizedScores=scoreRows.filter(r=>r.status==="evaluated"&&r.draft!==true).sort((a,b)=>String(lookupAssessment.get(String(a.assessment_id))?.assessment_on).localeCompare(String(lookupAssessment.get(String(b.assessment_id))?.assessment_on)));
    const latest=marks(data,finalizedScores.slice(-2));
    const scoreValues=marks(data,finalizedScores);
    const passedCount=finalizedScores.filter(row=>Number(row.marks)>=Number(lookupAssessment.get(String(row.assessment_id))?.pass_marks)).length;

    // Subject-wise scores chart data for this student (includes both test scores and graded assignment marks)
    const subjectPctMap = new Map<string, number[]>();
    for (const r of finalizedScores) {
      const a = lookupAssessment.get(String(r.assessment_id));
      const max = Number(a?.max_marks);
      if (r.marks != null && max > 0) {
        const subName = subject(a);
        (subjectPctMap.get(subName) ?? subjectPctMap.set(subName, []).get(subName)!).push((Number(r.marks) * 100) / max);
      }
    }
    for (const item of studentWorkItems) {
      const max = Number(item.work.max_marks);
      if (item.sub?.marks != null && max > 0) {
        const subName = item.subjectName || "General";
        (subjectPctMap.get(subName) ?? subjectPctMap.set(subName, []).get(subName)!).push((Number(item.sub.marks) * 100) / max);
      }
    }
    subjectScores = [...subjectPctMap].flatMap(([subName, vals]) => {
      const avg = average(vals);
      return avg !== null ? [{ subject: subName, score: avg }] : [];
    });

    attendanceBreakdown=[
      {name:"Present",value:presentCount,color:"#10b981"},
      {name:"Late",value:lateClassCount,color:"#f59e0b"},
      {name:"Absent",value:absentCount,color:"#ef4444"},
      ...(excusedCount>0?[{name:"Excused",value:excusedCount,color:"#64748b"}]:[]),
    ].filter(item=>item.value>0);

    const onTimeSubmitted=studentWorkItems.filter(item=>item.sub&&["submitted","under_review","evaluated"].includes(String(item.sub.status))&&!item.isLate).length;
    const pendingOrMissedWork=Math.max(0,studentWorkItems.length-submittedCount);
    submissionBreakdown=[
      {name:"Submitted on time",value:onTimeSubmitted,color:"#1d4ed8"},
      {name:"Late submission",value:lateSubmissionsCount,color:"#f59e0b"},
      {name:"Not submitted / Pending",value:pendingOrMissedWork,color:"#ef4444"},
    ].filter(item=>item.value>0);

    add("Student details",["Student","Admission no.","Class & batch","Stream","Status"],[[String(student.name),text(student.admission_number),rowName(data,"batches",student.batch_id),text(student.stream),text(student.academic_status)]]);

    metrics=[
      ["Classes conducted",String(conductedCount)],
      ["Present",String(presentCount)],
      ["Absent",String(absentCount)],
      ["Late (Classes)",String(lateClassCount)],
      ["Attendance rate",pct(attendanceTotals.rate)],
      ["Attentive sessions",attendanceRows.length?`${attentiveCount} / ${attendanceRows.length}`:"—"],
      ["Assignments submitted",`${submittedCount} / ${studentWorkItems.length}`],
      ["Late submissions",String(lateSubmissionsCount)],
      ["Average score",pct(average(scoreValues))],
      ["Highest / Lowest",scoreValues.length?`${pct(Math.max(...scoreValues))} / ${pct(Math.min(...scoreValues))}`:"—"],
      ["Pass rate",pct(percent(passedCount,finalizedScores.length))],
      ["Missed teaching hours",(missed.reduce((sum,row)=>sum+Number(sessions.get(String(row.session_id))?.duration_minutes??0),0)/60).toFixed(1)],
      ["Syllabus progress",pct(syllabusProgress(data,studentProgress,studentTeachingAssignments))],
      ...(excusedCount>0?[["Excused absences",String(excusedCount)] as [string,string]]:[]),
      ["Latest score change",latest.length===2?(latest[1]-latest[0]).toFixed(1)+" pp":"—"],
    ];

    // Missed chapters, topics & subtopics (sessions where student was NOT present: absent or excused, or late if late not counted present)
    const notPresentRows=attendanceRows.filter(row=>row.status==="absent"||row.status==="excused"||(row.status==="late"&&settings?.late_present===false));
    const missedTopicRows:string[][]=[];
    for(const row of notPresentRows){
      const session=sessions.get(String(row.session_id));
      const sessSubs=sessionSubtopicsList.filter(s=>s.session_id===row.session_id);
      const sessTops=sessionTopicsList.filter(t=>t.session_id===row.session_id);
      const coveredTopicIds=new Set<string>();
      for(const ss of sessSubs){
        const st=subtopicsMap.get(String(ss.subtopic_id));
        const t=st?topicsMap.get(String(st.topic_id)):undefined;
        const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
        if(t)coveredTopicIds.add(t.id);
        missedTopicRows.push([showDate(session?.date),subject(session),ch?String(ch.name):"—",t?String(t.name):"—",st?String(st.name):"—",text(row.status)+(ss.revision?" (Revision)":"")]);
      }
      for(const st of sessTops){
        const t=topicsMap.get(String(st.topic_id));
        if(t&&coveredTopicIds.has(t.id))continue;
        const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
        missedTopicRows.push([showDate(session?.date),subject(session),ch?String(ch.name):"—",t?String(t.name):"—","—",text(row.status)+(st.revision?" (Revision)":"")]);
      }
      if(!sessSubs.length&&!sessTops.length){
        missedTopicRows.push([showDate(session?.date),subject(session),"—",session?.notes?String(session.notes):"Topic not recorded","—",text(row.status)]);
      }
    }
    missedTopicRows.sort((a,b)=>b[0].localeCompare(a[0]));
    add("Missed chapters, topics & subtopics (Absent)",["Date","Subject","Chapter","Topic","Subtopic","Status"],missedTopicRows);

    // Subject-wise attendance breakdown
    const attendanceBySubject=Map.groupBy(attendanceRows,r=>subject(sessions.get(String(r.session_id))));
    const conductedBySubject=Map.groupBy(conductedSessions,s=>subject(s));
    const subjectNames=new Set([...conductedBySubject.keys(),...attendanceBySubject.keys()]);
    const subjectAttendanceEntries=[...subjectNames].map(name=>{
      const rows=attendanceBySubject.get(name)??[];
      const cond=(conductedBySubject.get(name)??[]).length||rows.length;
      const present=rows.filter(r=>r.status==="present").length;
      const absent=rows.filter(r=>r.status==="absent").length;
      const late=rows.filter(r=>r.status==="late").length;
      const a=attendance(rows,settings);
      return {name,cond,present,absent,late,rate:a.rate};
    });
    subjectAttendanceChart=subjectAttendanceEntries.filter(e=>e.rate!==null).map(e=>({subject:e.name,attendance:e.rate??0,present:e.present,absent:e.absent,late:e.late}));
    add("Subject attendance",["Subject","Conducted","Present","Absent","Late","Attendance"],subjectAttendanceEntries.map(e=>[e.name,String(e.cond),String(e.present),String(e.absent),String(e.late),pct(e.rate)]));

    // Class-by-class session & attendance log
    const attBySession=new Map(attendanceRows.map(r=>[String(r.session_id),r]));
    const sessionLogRows=conductedSessions.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(s=>{
      const rec=attBySession.get(s.id);
      const sessSubs=sessionSubtopicsList.filter(ss=>ss.session_id===s.id);
      const sessTops=sessionTopicsList.filter(st=>st.session_id===s.id);
      const topicLabels=sessSubs.length
        ? sessSubs.map(ss=>{
            const st=subtopicsMap.get(String(ss.subtopic_id));
            const t=st?topicsMap.get(String(st.topic_id)):undefined;
            const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
            return [ch?.name,t?.name,st?.name].filter(Boolean).join(" › ");
          })
        : sessTops.map(st=>{
            const t=topicsMap.get(String(st.topic_id));
            const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
            return [ch?.name,t?.name].filter(Boolean).join(" › ");
          });
      const statusText=rec?text(rec.status):"Not marked";
      const attentiveText=rec?(rec.attentive?"Yes":"No"):"—";
      return [showDate(s.date),subject(s),String(s.duration_minutes??"—")+" min",statusText,attentiveText,topicLabels.join("; ")||"—",text(rec?.remarks??s.notes)];
    });
    add("Class & attendance log",["Date","Subject","Duration","Status","Attentive","Chapter / Topic / Subtopic","Remarks"],sessionLogRows);

    const studentObservationRows=list(data,"student_observations")
      .filter(row=>{
        if(row.student_id!==student.id)return false;
        if(row.session_id)return sessions.has(String(row.session_id));
        const obsDate=String(row.observed_on??row.created_at??"").slice(0,10);
        return inRange(obsDate,filters.from,filters.to);
      })
      .sort((a,b)=>{
        const da=String(a.observed_on??sessions.get(String(a.session_id))?.date??a.created_at??"");
        const db=String(b.observed_on??sessions.get(String(b.session_id))?.date??b.created_at??"");
        return db.localeCompare(da);
      });
    add("Teacher observations",["Date","Subject","Attentiveness","Participation","Understanding","Notes / Remarks"],studentObservationRows.map(row=>{
      const linkedSession=row.session_id?sessions.get(String(row.session_id)):undefined;
      const obsSubject=row.subject_id?rowName(data,"subjects",row.subject_id):linkedSession?subject(linkedSession):"General";
      const flags=[row.needs_support?"Needs support":"",row.follow_up?"Follow-up":""].filter(Boolean);
      const noteText=[text(row.remarks),flags.length?`[${flags.join(", ")}]`:""].filter(s=>s&&s!=="—").join(" ");
      return [
        showDate(row.observed_on??linkedSession?.date??row.created_at),
        obsSubject,
        text(row.attentiveness),
        text(row.participation),
        text(row.understanding),
        noteText||"—",
      ];
    }));
    add("Enrollment history",["Batch","From","To"],studentEnrollments.map(r=>[rowName(data,"batches",r.batch_id),text(r.starts_on),text(r.ends_on)]));
    const interventions=list(data,"academic_interventions").filter(r=>r.student_id===student.id);
    if(interventions.length)add("Interventions",["Issue","Action","Target","Status","Outcome"],interventions.map(r=>[text(r.issue),text(r.action),text(r.target_on),text(r.status),text(r.outcome)]));
    const findings=list(data,"ai_analysis_results").flatMap(row=>{
      const result=row.result as {findings?:{student_id?:string;summary?:string;recommendations?:string[]}[]}|undefined;
      return (result?.findings??[]).filter(item=>item.student_id===student.id).map(item=>[showDate(row.created_at),text(item.summary),(item.recommendations??[]).join("\n")]);
    });
    if(findings.length)add("AI findings",["Generated","Summary","Recommendations"],findings);
  }
  if(teacher){
    const targetRows=list(data,"syllabus_targets");
    const asOfDate=filters.to??today;
    const scheduled=scoped.scheduled.filter(r=>r.status!=="cancelled");
    const cancelledCount=scoped.scheduled.length-scheduled.length;
    const rescheduledCount=scoped.scheduled.filter(r=>r.status==="rescheduled").length;
    const unrecorded=scheduled.filter(s=>showDate(s.starts_at)<=today&&!scoped.sessions.some(r=>r.timetable_id===s.id));
    const lessonsShortfall=Math.max(0,scheduled.length-scoped.sessions.length);
    const plannedHours=scheduled.reduce((sum,r)=>sum+(+new Date(String(r.ends_at))- +new Date(String(r.starts_at))),0)/3600000;
    const actualHours=scoped.sessions.reduce((sum,r)=>sum+Number(r.duration_minutes),0)/60;
    const hoursDiff=Math.round((actualHours-plannedHours)*10)/10;

    // Per-assignment target vs actual syllabus coverage & topic breakdown
    const assignmentTargetStats=scoped.assignments.map(asgn=>{
      const batchObj=list(data,"batches").find(b=>b.id===asgn.batch_id);
      const subName=rowName(data,"subjects",asgn.subject_id);
      const batchName=rowName(data,"batches",asgn.batch_id);
      const latestTarget=targetRows
        .filter(r=>r.staff_assignment_id===asgn.id&&String(r.target_on)<=asOfDate)
        .sort((a,b)=>String(b.target_on).localeCompare(String(a.target_on)))[0];
      const targetPct=latestTarget?Number(latestTarget.target_completion):null;
      const asgnProg=scoped.progress.filter(p=>p.staff_assignment_id===asgn.id);
      const actualPct=syllabusProgress(data,asgnProg,[asgn]);
      const gap=targetPct!==null&&actualPct!==null?Math.round((actualPct-targetPct)*10)/10:null;

      // Expected topics for this assignment's syllabus
      const expectedTopicIds=new Set<string>();
      for(const syl of list(data,"syllabi").filter(s=>s.class_id===batchObj?.class_id&&s.academic_year_id===batchObj?.academic_year_id&&s.subject_id===asgn.subject_id)){
        for(const ch of list(data,"chapters").filter(c=>c.syllabus_id===syl.id)){
          for(const tp of list(data,"topics").filter(t=>t.chapter_id===ch.id))expectedTopicIds.add(tp.id);
        }
      }
      for(const p of asgnProg)expectedTopicIds.add(String(p.topic_id));
      const completedTopicCount=asgnProg.filter(p=>!p.subtopic_id&&(p.status==="completed"||Number(p.completion)>=100)).length;
      const behindTopicCount=asgnProg.filter(p=>p.target_on&&String(p.target_on)<today&&Number(p.completion)<100).length;
      return {asgn,subName,batchName,targetPct,actualPct,gap,expectedTotal:expectedTopicIds.size,completedTopicCount,behindTopicCount};
    });

    const overallTarget=average(assignmentTargetStats.flatMap(s=>s.targetPct!==null?[s.targetPct]:[]));
    const overallActual=syllabusProgress(data,scoped.progress,scoped.assignments);
    const overallGap=overallTarget!==null&&overallActual!==null?Math.round((overallActual-overallTarget)*10)/10:null;

    staffSyllabusCompare=assignmentTargetStats.filter(s=>s.targetPct!==null||s.actualPct!==null).map(s=>({
      label:`${s.subName} (${s.batchName})`,
      target:s.targetPct??0,
      actual:s.actualPct??0,
      gap:s.gap??0,
    }));

    const completedProgress=scoped.progress.filter(row=>row.status==="completed"||Number(row.completion)>=100);
    const completedWithTargets=scoped.progress.filter(row=>row.status==="completed"&&row.completed_on&&row.target_on);
    const delayedProgress=scoped.progress.filter(row=>row.status==="delayed"||(row.target_on&&String(row.target_on)<today&&Number(row.completion)<100));
    const delayedSet=new Set(delayedProgress.map(r=>r.id));
    const revisionProgress=scoped.progress.filter(row=>row.status==="revision_required"&&!delayedSet.has(row.id));
    const inProgList=scoped.progress.filter(row=>row.status==="in_progress"&&Number(row.completion)<100&&!delayedSet.has(row.id));
    const notStartedList=scoped.progress.filter(row=>row.status==="not_started"&&!delayedSet.has(row.id));

    staffSessionBreakdown=[
      {name:"Completed",value:scoped.sessions.length,color:"#10b981"},
      {name:"Pending record",value:unrecorded.length,color:"#f59e0b"},
      {name:"Rescheduled",value:rescheduledCount,color:"#1d4ed8"},
      {name:"Cancelled",value:cancelledCount,color:"#ef4444"},
    ].filter(x=>x.value>0);

    staffTopicBreakdown=[
      {name:"Completed",value:completedProgress.length,color:"#10b981"},
      {name:"In progress",value:inProgList.length,color:"#1d4ed8"},
      {name:"Behind target",value:delayedProgress.length,color:"#ef4444"},
      {name:"Revision required",value:revisionProgress.length,color:"#f59e0b"},
      {name:"Not started",value:notStartedList.length,color:"#94a3b8"},
    ].filter(x=>x.value>0);

    const finalizedTeacherScores=scoreRows.filter(row=>row.draft!==true&&row.status==="evaluated"&&row.marks!=null);
    const teacherScoreAvg=average(marks(data,finalizedTeacherScores));
    const observationsCount=list(data,"student_observations").filter(o=>sessions.has(String(o.session_id))||(o.staff_id===teacher.id&&inRange(String(o.observed_on??o.created_at??"").slice(0,10),filters.from,filters.to))).length;
    const attentiveCount=scoped.records.filter(r=>r.attentive===true).length;
    const attentivePct=percent(attentiveCount,scoped.records.length);

    add("Staff details",["Staff member","Email","Subjects handled","Qualifications","Experience","Status"],[[
      String(teacher.name),
      text(teacher.email),
      text(teacher.handled_subjects),
      text(teacher.qualifications),
      teacher.experience_years!=null?`${teacher.experience_years} yrs`:"—",
      text(teacher.employment_status),
    ]]);

    metrics=[
      ["Scheduled sessions",String(scheduled.length)],
      ["Completed sessions",String(scoped.sessions.length)],
      ["Lessons less (uncompleted)",String(lessonsShortfall)],
      ["Pending session records",String(unrecorded.length)],
      ["Planned teaching hours",plannedHours.toFixed(1)],
      ["Actual teaching hours",actualHours.toFixed(1)],
      ["Hours variance",`${hoursDiff>=0?"+":""}${hoursDiff.toFixed(1)} hrs`],
      ["Target syllabus",pct(overallTarget)],
      ["Syllabus progress",pct(overallActual)],
      ["Syllabus gap",overallGap===null?"—":`${overallGap>=0?"+":""}${overallGap.toFixed(1)}%`],
      ["Topics completed",String(completedProgress.length)],
      ["Topics behind target",String(delayedProgress.length)],
      ["Tracked topics pending",String(scoped.progress.filter(row=>Number(row.completion)<100).length)],
      ["Met topic deadlines",String(completedWithTargets.filter(row=>String(row.completed_on)<=String(row.target_on)).length)],
      ["Completed after target",String(completedWithTargets.filter(row=>String(row.completed_on)>String(row.target_on)).length)],
      ["Student attendance (classes)",pct(attendanceTotals.rate)],
      ["Student attentiveness",pct(attentivePct)],
      ["Student score avg",pct(teacherScoreAvg)],
      ["Assignments",String(scoped.work.length)],
      ["Assessments",String(scoped.assessments.length)],
      ["Observations logged",String(observationsCount)],
      ["Cancelled / Rescheduled",`${cancelledCount} / ${rescheduledCount}`],
    ];

    add(
      "Syllabus target vs actual",
      ["Class & batch","Subject","Target %","Actual covered %","Gap / Variance","Topics completed","Behind target"],
      assignmentTargetStats.map(s=>[
        s.batchName,
        s.subName,
        pct(s.targetPct),
        pct(s.actualPct),
        s.gap===null?"—":(s.gap<0?`${s.gap.toFixed(1)}% behind`:s.gap>0?`+${s.gap.toFixed(1)}% ahead`:"On target"),
        `${s.completedTopicCount} / ${s.expectedTotal}`,
        String(s.behindTopicCount),
      ])
    );

    add("Teaching assignments",["Class and batch","Subject","Active"],scoped.assignments.map(r=>[rowName(data,"batches",r.batch_id),rowName(data,"subjects",r.subject_id),r.active?"Yes":"No"]));

    // Enriched teaching sessions with actual covered chapters, topics & subtopics + attendance
    const attBySession=Map.groupBy(scoped.records,r=>String(r.session_id));
    add(
      "Teaching sessions",
      ["Date","Subject","Class & batch","Minutes","Chapters / Topics / Subtopics covered","Class attendance","Notes"],
      scoped.sessions.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(row=>{
        const asgn=allAssignmentsMap.get(String(row.staff_assignment_id));
        const sessSubs=sessionSubtopicsList.filter(ss=>ss.session_id===row.id);
        const sessTops=sessionTopicsList.filter(st=>st.session_id===row.id);
        const coveredText=sessSubs.length
          ? sessSubs.map(ss=>{
              const st=subtopicsMap.get(String(ss.subtopic_id));
              const t=st?topicsMap.get(String(st.topic_id)):undefined;
              const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
              return [ch?.name,t?.name,st?.name].filter(Boolean).join(" › ");
            }).join("; ")
          : sessTops.map(st=>{
              const t=topicsMap.get(String(st.topic_id));
              const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
              return [ch?.name,t?.name].filter(Boolean).join(" › ");
            }).join("; ");
        const recs=attBySession.get(row.id)??[];
        const presentInSess=recs.filter(r=>r.status==="present"||r.status==="late").length;
        return [
          showDate(row.date),
          subject(row),
          rowName(data,"batches",asgn?.batch_id),
          text(row.duration_minutes),
          coveredText||"—",
          recs.length?`${presentInSess} / ${recs.length}`:"—",
          text(row.notes),
        ];
      })
    );

    const completedTimetableIds=new Set(scoped.sessions.map(s=>String(s.timetable_id)).filter(Boolean));
    if(scoped.scheduled.length){
      add(
        "Timetable schedule & pending sessions",
        ["Date","Title","Subject & batch","Status"],
        scoped.scheduled.slice().sort((a,b)=>String(b.starts_at).localeCompare(String(a.starts_at))).map(s=>{
          const isCompleted=completedTimetableIds.has(s.id);
          const isPending=s.status!=="cancelled"&&!isCompleted&&showDate(s.starts_at)<=today;
          const statusLabel=s.status==="cancelled"?"Cancelled":isCompleted?"Completed":isPending?"Pending record":text(s.status);
          return [showDate(s.starts_at),text(s.title),rowName(data,"staff_assignments",s.staff_assignment_id),statusLabel];
        })
      );
    }

    if(scoped.work.length){
      const subsByWork=Map.groupBy(scoped.submissions,s=>String(s.assignment_id));
      add(
        "Assignments given by teacher",
        ["Assigned / Due","Subject","Class & batch","Assignment","Type","Submitted","Late submissions"],
        scoped.work.slice().sort((a,b)=>String(b.due_on??b.assigned_on).localeCompare(String(a.due_on??a.assigned_on))).map(w=>{
          const meta=parseAssignmentDetails(w);
          const asgn=allAssignmentsMap.get(String(w.staff_assignment_id));
          const subs=subsByWork.get(w.id)??[];
          const handedIn=subs.filter(s=>["submitted","late","under_review","evaluated"].includes(String(s.status))).length;
          const lateCount=subs.filter(s=>s.status==="late").length;
          return [`${showDate(w.assigned_on)} → ${showDate(w.due_on)}`,rowName(data,"subjects",meta.subjectId||asgn?.subject_id),rowName(data,"batches",meta.batchId||asgn?.batch_id),text(w.title),meta.kind,`${handedIn} / ${subs.length}`,String(lateCount)];
        })
      );
    }

    const teacherAssessments = scoped.assessments.slice().sort((a,b)=>String(b.assessment_on).localeCompare(String(a.assessment_on)));
    if(teacherAssessments.length){
      const scoresByAssm=Map.groupBy(scoreRows,r=>String(r.assessment_id));
      add("Assessments given by teacher",["Date","Assessment type","Title","Subject","Class and batch","Max / Pass marks","Avg score / Evaluated"],teacherAssessments.map(a=>{
        const asgn = scoped.assignments.find(r=>r.id===a.staff_assignment_id);
        const aScores=(scoresByAssm.get(a.id)??[]).filter(r=>r.draft!==true&&r.status==="evaluated");
        const aAvg=average(marks(data,aScores));
        return [showDate(a.assessment_on),text(a.assessment_type),text(a.title),rowName(data,"subjects",asgn?.subject_id),rowName(data,"batches",asgn?.batch_id),`${a.max_marks??"—"} / ${a.pass_marks??"—"}`,aScores.length?`${pct(aAvg)} (${aScores.length} eval)`:"Awaiting marks"];
      }));
    }
  }
  if(!student&&included("attendance")){
    add("Subject attendance",["Subject","Eligible","Attended","Missed","Attendance"],[...Map.groupBy(attendanceRows,r=>subject(sessions.get(String(r.session_id))))].map(([name,rows])=>{const a=attendance(rows,settings);return [name,String(a.eligible),String(a.attended),String(a.missed),pct(a.rate)];}));
    add("Topic attendance",["Date","Subject","Topic","Attendance","Session type"],attendanceRows.flatMap(r=>coverage.filter(topic=>topic.session_id===r.session_id).map(topic=>[showDate(sessions.get(String(r.session_id))?.date),subject(sessions.get(String(r.session_id))),topic.name,text(r.status),topic.revision?"Revision":"Teaching"])));
  }
  if(included("student","staff","assessment")){
    const finalized=scoreRows.filter(row=>row.draft!==true && row.status==="evaluated" && row.marks!=null);
    const values=marks(data,finalized);
    const passed=finalized.filter(row=>Number(row.marks)>=Number(lookupAssessment.get(String(row.assessment_id))?.pass_marks)).length;
    if(!teacher&&!student)metrics=[...metrics,["Highest normalized score",values.length?pct(Math.max(...values)):"?"],["Lowest normalized score",values.length?pct(Math.min(...values)):"?"],["Pass rate",pct(percent(passed,finalized.length))]];
    const finalizedIds=new Set(finalized.map(row=>row.id));
    const defined=new Map(list(data,"assessment_questions").map(row=>[row.id,row]));
    const questionResults=list(data,"assessment_question_scores").flatMap(row=>{
      const question=defined.get(String(row.question_id));
      return question?.topic_id&&finalizedIds.has(String(row.score_id))?[{topic:question.topic_id,marks:Number(row.marks),max:Number(question.max_marks)}]:[];
    });
    const byTopic=Map.groupBy(questionResults,row=>row.topic);
    if(byTopic.size)add("Performance on mapped topics",["Topic","Responses","Marks earned","Marks possible","Average"],[...byTopic].map(([id,rows])=>{
      const earned=rows.reduce((total,row)=>total+row.marks,0),maximum=rows.reduce((total,row)=>total+row.max,0);
      return [rowName(data,"topics",id),String(rows.length),String(earned),String(maximum),pct(percent(earned,maximum))];
    }));
    add("Assessment results",student?["Date","Subject","Assessment","Type","Marks","Result","Feedback"]:["Date","Subject","Assessment","Student","Marks","Result"],scoreRows.filter(row=>row.draft!==true).sort((a,b)=>String(lookupAssessment.get(String(b.assessment_id))?.assessment_on).localeCompare(String(lookupAssessment.get(String(a.assessment_id))?.assessment_on))).map(r=>{
      const a=lookupAssessment.get(String(r.assessment_id));
      const max=Number(a?.max_marks??0);
      const scoreCell=r.marks==null?"—":`${r.marks} / ${a?.max_marks}${max>0?" ("+Math.round(Number(r.marks)*1000/max)/10+"%)":""}`;
      const resultCell=r.marks==null?text(r.status):Number(r.marks)>=Number(a?.pass_marks)?"Pass":"Below pass mark";
      return student
        ? [showDate(a?.assessment_on),subject(a),text(a?.title),text(a?.assessment_type),scoreCell,resultCell,text(r.feedback)]
        : [showDate(a?.assessment_on),subject(a),text(a?.title),rowName(data,"students",r.student_id),r.marks==null?"—":r.marks+" / "+a?.max_marks,resultCell];
    }));
  }
  if(student){
    const assignmentRows=studentWorkItems.map(({work:w,meta,sub,isLate,topicSummary,subjectName})=>{
      const statusText=sub?(isLate?"Late submission":text(sub.status)):(String(w.due_on)<today?"Overdue / Not submitted":"Pending");
      const marksFeedback=[sub?.marks!=null?`${sub.marks}${w.max_marks?" / "+w.max_marks:""}`:"",sub?.feedback?String(sub.feedback):""].filter(Boolean).join(" · ")||"—";
      return [`${showDate(w.assigned_on)} → ${showDate(w.due_on)}`,subjectName,text(w.title),meta.kind,topicSummary,statusText,marksFeedback];
    });
    // Append any late submissions recorded directly in attendance sessions not linked to an assignments row
    for(const r of extraSessionLateSubmissions){
      const s=sessions.get(String(r.session_id));
      assignmentRows.push([showDate(s?.date),subject(s),"Class session assignment","Classwork","—","Late submission",text(r.remarks)]);
    }
    add("Assignment tracking",["Assigned / Due","Subject","Assignment","Type","Topics","Status","Marks / Feedback"],assignmentRows);
  }else if(included("assignment")){
    add("Assignment tracking",["Assignment","Due date","Student","Status","Marks"],submissionRows.map(r=>{
      const work=lookupAssignment.get(String(r.assignment_id));
      return [text(work?.title),showDate(work?.due_on),rowName(data,"students",r.student_id),text(r.status),text(r.marks)];
    }));
  }
  if(included("staff","syllabus"))add("Teaching progress",["Chapter","Topic / Subtopic","Teaching assignment","Target","Actual completion","Progress","Status"],scoped.progress.map(r=>{
    const t=topicsMap.get(String(r.topic_id));
    const ch=t?chaptersMap.get(String(t.chapter_id)):undefined;
    const itemName=r.subtopic_id?`${t?String(t.name)+" › ":""}${rowName(data,"subtopics",r.subtopic_id)}`:rowName(data,"topics",r.topic_id);
    return [ch?String(ch.name):"—",itemName,rowName(data,"staff_assignments",r.staff_assignment_id),showDate(r.target_on),showDate(r.completed_on),text(r.completion)+"%",text(r.status)];
  }));
  if(type==="analysis")add("Saved analyses",["Generated","Scope","Findings"],list(data,"ai_analysis_results").filter(row=>inRange(row.created_at,filters.from,filters.to)).flatMap(row=>{
    const result=row.result as {findings?:{student_id?:string;summary?:string;recommendations?:string[]}[]}|undefined;
    return (result?.findings??[]).map(item=>[showDate(row.created_at),rowName(data,"students",item.student_id),[item.summary,...(item.recommendations??[])].join("\n")]);
  }));
  if(type==="communication")add("Campaigns",["Campaign","Created","Status","Scheduled"],list(data,"communication_campaigns").filter(row=>inRange(row.created_at,filters.from,filters.to)).map(row=>[text(row.title),showDate(row.created_at),text(row.status),showDate(row.next_run_at)]));
  if(type==="communication")add("Delivery outcomes",["Date","Channel","Status","Attempts"],list(data,"communication_delivery_logs").filter(row=>inRange(row.occurrence,filters.from,filters.to)).map(row=>[showDate(row.occurrence),text(row.channel),text(row.status),text(row.attempts)]));
  const trendData=student?{...data,attendance_records:attendanceRows,assessment_scores:scoreRows,assignment_submissions:submissionRows}:data;
  return {institution:String(settings?.institution_name??list(data,"institutions")[0]?.name??"Study Case Manager"),title:template?String(template.name):(reportTypes[type]??"Academic")+" report",signature:template?.signature_label?String(template.signature_label):undefined,person:student?String(student.name):teacher?String(teacher.name):undefined,period:(filters.from??"Earliest record")+" to "+(filters.to??"Latest record"),generated:today,academicYear:String(academicYear),metrics,sections,trend:byPeriod(trendData,scopedFilters,today),subjectScores,attendanceBreakdown,submissionBreakdown,subjectAttendanceChart,staffSessionBreakdown,staffTopicBreakdown,staffSyllabusCompare};
}
