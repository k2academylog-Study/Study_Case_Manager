import { list, type Data, type Item } from "./catalog";
import { classRoster, provisionDemoRosters, syncDemoEnrollment, teachingRoster } from "./class-rosters";
import { validateValues, type Command } from "./command";
import { localTime, slotsForClass, weeklyEndDate, validateFixedTimetableSlot } from "./timetable-slots";
import { dateKey, relativeDate } from "./metrics";
import { modules } from "./catalog";
import { demoStaffMessageRecipients } from "./demo";
import { mergeHandledSubjectNames, parseHandledSubjects } from "./staff-subjects";
import { deriveTopicStatus } from "./syllabus-attendance";
import { schoolMarkKey } from "./school-marks";
import { examsMatchClass, schoolKey } from "./exam-schedule";

export function applyDemo(current:Data,command:Command,sender="Administration"):Data{
  const next=provisionDemoRosters(structuredClone(current));
  const rows=(key:string)=>next[key]??(next[key]=[]);
  const upsert=(key:string,value:Item)=>{
    const index=rows(key).findIndex(row=>row.id===value.id);
    if(index<0)rows(key).unshift(value);else rows(key)[index]={...rows(key)[index],...value};
  };
  const stamp=()=>({created_at:new Date().toISOString()});
  if (command.operation === "weekly-slot") {
    const {classId, batchId, subjectId, day} = command;
    let group = rows("classes").find(c => c.id === classId);
    if (!group && classId.startsWith("class:")) {
      const name = classId.slice(6);
      group = rows("classes").find(c => c.name === name);
      if (!group) {
        group = {id:crypto.randomUUID(), name};
        rows("classes").push(group);
      }
    }
    const subject = rows("subjects").find(s => s.id === subjectId);
    const until = weeklyEndDate(next, day, batchId);
    const slot = slotsForClass(group?.name).find(s => s.key === command.slot);
    if (!group || !subject || !until || !slot || (batchId && !rows("batches").some(b=>b.id===batchId && b.class_id===group.id)))
      throw new Error("Select a valid class, batch and slot for this academic year.");
    const assignments = rows("staff_assignments");
    const matches = assignments.filter(a => batchId && a.batch_id===batchId && a.subject_id===subjectId && a.active!==false);
    const teacher = matches.length===1 ? matches[0] : null;
    const zone=String(rows("institution_settings")[0]?.timezone ?? "Asia/Kolkata");
    const recurrence_id = crypto.randomUUID();
    let count = 0;
    for (let date=day; date<=until; date=relativeDate(date,7)) {
      const starts_at=localTime(date+"T"+slot.startTime,zone);
      const ends_at=localTime(date+"T"+slot.endTime,zone);
      const error=validateFixedTimetableSlot(starts_at,ends_at,zone,group.name);
      if (error) throw new Error(error);
      const overlaps=(r:Item)=>+new Date(String(r.starts_at))<Date.parse(ends_at) && +new Date(String(r.ends_at))>Date.parse(starts_at);
      if (rows("calendar_events").some(r=>r.event_type==="holiday" && overlaps(r) &&
        (!r.batch_id || (batchId ? r.batch_id===batchId : rows("batches").some(b=>b.id===r.batch_id && b.class_id===group.id))))) continue;
      if (rows("timetable_entries").some(r=>{
        if (r.status==="cancelled" || !overlaps(r)) return false;
        const existing=assignments.find(a=>a.id===r.staff_assignment_id);
        const batch=r.batch_id ?? existing?.batch_id;
        return (teacher && teacher.staff_id===existing?.staff_id) ||
          (r.class_id===group.id && (!batchId || !batch || batchId===batch));
      })) throw new Error("A class or teacher is already booked on "+date+". No slots were saved.");
      rows("timetable_entries").push({id:crypto.randomUUID(), ...stamp(), recurrence_id, class_id:group.id,
        subject_id:subjectId, batch_id:batchId, staff_assignment_id:teacher?.id ?? null, title:subject.name,
        starts_at, ends_at, status:"scheduled"});
      count++;
    }
    if (!count) throw new Error("All dates in this series are holidays.");
    return next;
  }
  if (command.operation === "syllabus-tracker-plan") {
    const { batchId, subjectId, period, periodStart, items } = command;
    const existing = rows("syllabus_tracker_plans").find(plan => plan.batch_id === batchId && plan.subject_id === subjectId
      && plan.period === period && plan.period_start === periodStart);
    if (existing && !items.length) {
      next.syllabus_tracker_plans = rows("syllabus_tracker_plans").filter(plan => plan.id !== existing.id);
    } else if (items.length) {
      upsert("syllabus_tracker_plans", {
        id: existing?.id ?? crypto.randomUUID(), batch_id: batchId, subject_id: subjectId,
        period, period_start: periodStart, items,
      });
    }
    return next;
  }
  if (command.operation === "school-marks") {
    const { exam, rows: changes } = command;
    const existing = rows("school_exams").find(row => row.batch_id === exam.batch_id &&
      row.exam_on === exam.exam_on && String(row.title).toLowerCase() === exam.title.toLowerCase());
    if (existing && existing.max_marks !== exam.max_marks) {
      throw new Error("This exam already exists with a different maximum. Select it from the saved exams.");
    }
    const examId = existing?.id ?? crypto.randomUUID();
    if (!existing) upsert("school_exams", { ...exam, id: examId });
    const touched = new Set(changes.map(mark => schoolMarkKey(mark.student_id, mark.subject)));
    next.school_marks = rows("school_marks").filter(mark =>
      mark.exam_id !== examId || !touched.has(schoolMarkKey(String(mark.student_id), String(mark.subject)))
    );
    for (const mark of changes) {
      if (mark.marks !== null) rows("school_marks").push({
        ...mark, id: examId + "/" + schoolMarkKey(mark.student_id, mark.subject), exam_id: examId,
      });
    }
    return next;
  }
  if (command.operation === "send-staff-message") {
    const { requestId, audience, staffIds, title, body } = command.message;
    const existing = rows("notifications").find(row => row.id === requestId);
    const selected = [...new Set(staffIds)].sort();
    if (existing) {
      const previous = (existing.notification_staff_recipients as { staff_id: string }[] | undefined)?.map(row => row.staff_id).sort();
      if (existing.staff_message_audience === audience && existing.title === title && existing.body === body &&
        (audience === "all_staff" || JSON.stringify(previous) === JSON.stringify(selected))) return next;
      throw new Error("This send request is already in use.");
    }
    const recipients = demoStaffMessageRecipients(next).filter(staff => audience === "all_staff" || selected.includes(staff.id));
    if (audience === "selected_staff" && recipients.length !== selected.length) {
      throw new Error("One or more selected staff accounts are no longer available.");
    }
    if (!recipients.length) throw new Error("There are no active staff accounts in this audience.");
    upsert("notifications", {
      id: requestId,
      title,
      body,
      published_at: stamp().created_at,
      staff_message_audience: audience,
      staff_message_sender: sender,
      staff_message_recipient_count: recipients.length,
      notification_staff_recipients: recipients.map(staff => ({ staff_id: staff.id })),
    });
    return next;
  }

  const resolveDemoAssignment=(batchId:string,rawSubject?:string|null,rawStaffId?:string|null)=>{
    let subId=rawSubject?String(rawSubject).trim():null;
    if(subId&&subId.startsWith("name:")){
      const cleanName=subId.replace(/^name:/,"").trim();
      const foundSub=rows("subjects").find(s=>String(s.name).toLowerCase()===cleanName.toLowerCase());
      if(foundSub){
        subId=foundSub.id;
      }else{
        const newSubId=crypto.randomUUID();
        rows("subjects").push({id:newSubId,name:cleanName});
        subId=newSubId;
      }
    }
    const existing=rows("staff_assignments").find(
      a=>a.active!==false&&a.batch_id===batchId&&(!rawStaffId||a.staff_id===rawStaffId)&&(!subId||a.subject_id===subId)
    )??rows("staff_assignments").find(
      a=>a.active!==false&&a.batch_id===batchId&&(!subId||a.subject_id===subId)
    )??rows("staff_assignments").find(a=>a.active!==false&&a.batch_id===batchId);
    if(existing)return existing.id;
    const newAsgnId=crypto.randomUUID();
    const resolvedSubId=subId??rows("subjects")[0]?.id??crypto.randomUUID();
    const resolvedStaffId=rawStaffId??rows("staff")[0]?.id??crypto.randomUUID();
    rows("staff_assignments").push({id:newAsgnId,staff_id:resolvedStaffId,batch_id:batchId,subject_id:resolvedSubId,active:true});
    return newAsgnId;
  };
  function save(module:string,values:Record<string,unknown>,id=crypto.randomUUID(),weeks=1){
    const table=modules[module].table;
    if((module==="assignments"||module==="assessments")&&!values.staff_assignment_id){
      let meta:{batch_id?:unknown;subject_id?:unknown}={};
      if(typeof values.instructions==="string"&&values.instructions.startsWith("{")){
        try{meta=JSON.parse(values.instructions) as typeof meta;}catch{}
      }
      const rawBatchId=values.batch_id??meta.batch_id;
      if(rawBatchId){
        values.staff_assignment_id=resolveDemoAssignment(
          String(rawBatchId),
          values.subject_id||meta.subject_id?String(values.subject_id??meta.subject_id):null,
          values.staff_id?String(values.staff_id):null
        );
      }
    }
    if(module==="students" && (!values.admission_number || String(values.admission_number).trim() === "")){
      const students = rows(table);
      let maxNum = 1000;
      let prefix = "SCM-";
      for (const s of students) {
        const str = String(s.admission_number ?? "").trim();
        const match = str.match(/^(.*?)(\d+)$/);
        if (match) {
          if (match[1]) prefix = match[1];
          const num = parseInt(match[2], 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        }
      }
      values.admission_number = `${prefix}${maxNum + 1}`;
    }
    const parsed=validateValues(module,values);
    if(module==="teaching-assignments"){
      parsed.batch_id=teachingRoster(next,parsed);
      delete parsed.class_id;
    }
    const old=rows(table).find(row=>row.id===id);
    const today=dateKey();
    if(module==="students"){
      if(rows(table).some(row=>row.id!==id&&row.admission_number===parsed.admission_number))throw new Error("That admission number already exists.");
      parsed.batch_id ??= classRoster(next,parsed.class_id)?.id ?? null;
      syncDemoEnrollment(next,{...parsed,id},old?today:String(parsed.admission_date??today));
    }
    if(module==="assessments"&&Number(parsed.pass_marks)>Number(parsed.max_marks))throw new Error("Passing marks cannot exceed the maximum.");
    if(module==="assignments"&&String(parsed.assigned_on)>String(parsed.due_on))throw new Error("The due date must be on or after the assigned date.");
    if(module==="timetable"||module==="calendar"){
      const start=new Date(String(parsed.starts_at)),end=new Date(String(parsed.ends_at));
      if(start>=end)throw new Error("The event must end after it begins.");
      const teaching=parsed.staff_assignment_id?list(next,"staff_assignments").find(a=>a.id===parsed.staff_assignment_id):undefined;
      let resolvedClassId=parsed.class_id?String(parsed.class_id):null;
      if(module==="timetable"&&resolvedClassId?.startsWith("class:")){
        const className=resolvedClassId.slice("class:".length).trim();
        let existingClass=rows("classes").find(c=>String(c.name??"").toLowerCase()===className.toLowerCase());
        if(!existingClass){
          existingClass={id:crypto.randomUUID(),name:className,description:"Academic year group"};
          rows("classes").push(existingClass);
        }
        resolvedClassId=String(existingClass.id);
      }
      if(module==="timetable"&&teaching?.batch_id){
        const batch=list(next,"batches").find(b=>b.id===teaching.batch_id);
        if(resolvedClassId && batch?.class_id!==resolvedClassId)throw new Error("Choose a teaching assignment for this class.");
        if(batch?.class_id)resolvedClassId=String(batch.class_id);
      }
      if(module==="timetable"&&parsed.status!=="cancelled"){
        const timezone=String(rows("institution_settings")[0]?.timezone??"Asia/Kolkata");
        const className=rows("classes").find(c=>c.id===resolvedClassId)?.name;
        const slotError=validateFixedTimetableSlot(parsed.starts_at,parsed.ends_at,timezone,className);
        if(slotError)throw new Error(slotError);
      }
      const overlaps=(row:Item,s:number,e:number)=>+new Date(String(row.starts_at))<e&&+new Date(String(row.ends_at))>s;
      for(let i=0;i<weeks;i++){
        const offset=i*604800000,s=+start+offset,e=+end+offset;
        if(module==="timetable"&&parsed.status!=="cancelled"){
          const conflict=teaching?rows("timetable_entries").some(row=>{
            if(row.id===id||row.status==="cancelled"||!row.staff_assignment_id)return false;
            const a=list(next,"staff_assignments").find(item=>item.id===row.staff_assignment_id);
            return Boolean(a)&&overlaps(row,s,e)&&(a!.staff_id===teaching.staff_id||a!.batch_id===teaching.batch_id);
          }):false;
          if(conflict||rows("calendar_events").some(row=>row.event_type==="holiday"&&(!row.batch_id||(teaching&&row.batch_id===teaching.batch_id))&&overlaps(row,s,e)))throw new Error("The class conflicts with an existing class or holiday.");
        }
        upsert(table,{...stamp(),...parsed,...(module==="timetable"?{class_id:resolvedClassId,staff_assignment_id:parsed.staff_assignment_id??null}:{}),id:i?crypto.randomUUID():id,starts_at:new Date(s).toISOString(),ends_at:new Date(e).toISOString()});
      }
      return;
    }
    upsert(table,{...stamp(),...parsed,...(module==="student-observations"?{session_id:values.session_id??old?.session_id??null,staff_id:values.staff_id??old?.staff_id??null}:{}),id});
    if(module==="staff"&&parsed.handled_subjects){
      for(const subName of parseHandledSubjects(parsed.handled_subjects)){
        const exists=rows("subjects").some(s=>String(s.name??"").trim().toLowerCase()===subName.toLowerCase());
        if(!exists)rows("subjects").push({id:crypto.randomUUID(),name:subName,description:`${subName} subject`,...stamp()});
      }
    }
    if(module==="teaching-assignments"&&parsed.active!==false&&parsed.staff_id&&parsed.subject_id){
      const subName=String(rows("subjects").find(s=>s.id===parsed.subject_id)?.name??"").trim();
      const staffIndex=rows("staff").findIndex(s=>s.id===parsed.staff_id);
      if(subName&&staffIndex>=0){
        rows("staff")[staffIndex]={
          ...rows("staff")[staffIndex],
          handled_subjects:mergeHandledSubjectNames(rows("staff")[staffIndex].handled_subjects,[subName]),
        };
      }
    }
  }
  if(command.operation==="save")save(command.module,command.values,command.id,command.weeks);
  if (command.operation === "save-exam-timetable") {
    const selectedClass = rows("classes").find(item => item.id === command.classId);
    if (!selectedClass || !examsMatchClass(selectedClass.name, command.exams)) {
      throw new Error("Choose a Class 6 to 12 and enter dates for its subjects.");
    }
    for (const exam of command.exams) {
      const existing = rows("school_exam_schedule").find(item => item.id === exam.id);
      if (existing) continue;
      if (rows("school_exam_schedule").some(item => item.class_id === command.classId
        && schoolKey(item.school_name) === schoolKey(command.school)
        && String(item.subject_name).trim().toLowerCase() === exam.subject.toLowerCase()
        && item.exam_on === exam.date && (String(item.exam_time ?? "").slice(0, 5) || null) === exam.time)) {
        throw new Error("One of these exams is already scheduled. Edit its existing row or clear it from this timetable.");
      }
      save("exam-schedule", {
        school_name: command.school, class_id: command.classId, subject_name: exam.subject,
        exam_on: exam.date, exam_time: exam.time,
      }, exam.id);
    }
  }
  function cascadeAssignments(asgnIds: string[]) {
    if (!asgnIds.length) return;
    next["staff_assignments"] = rows("staff_assignments").filter(a => !asgnIds.includes(String(a.id)));
    next["syllabus_targets"] = rows("syllabus_targets").filter(t => !asgnIds.includes(String(t.staff_assignment_id)));

    const progressIds = rows("topic_progress").filter(p => asgnIds.includes(String(p.staff_assignment_id))).map(p => String(p.id));
    next["topic_progress"] = rows("topic_progress").filter(p => !asgnIds.includes(String(p.staff_assignment_id)));
    if (progressIds.length) {
      next["syllabus_progress_history"] = rows("syllabus_progress_history").filter(h => !progressIds.includes(String(h.progress_id)));
    }

    const sessionIds = rows("class_sessions").filter(s => asgnIds.includes(String(s.staff_assignment_id))).map(s => String(s.id));
    next["class_sessions"] = rows("class_sessions").filter(s => !asgnIds.includes(String(s.staff_assignment_id)));
    if (sessionIds.length) {
      next["attendance_records"] = rows("attendance_records").filter(r => !sessionIds.includes(String(r.session_id)));
      next["student_observations"] = rows("student_observations").filter(o => !sessionIds.includes(String(o.session_id)));
      next["session_topics"] = rows("session_topics").filter(t => !sessionIds.includes(String(t.session_id)));
      next["session_subtopics"] = rows("session_subtopics").filter(st => !sessionIds.includes(String(st.session_id)));
    }

    const timetableIds = rows("timetable_entries").filter(t => asgnIds.includes(String(t.staff_assignment_id))).map(t => String(t.id));
    next["timetable_entries"] = rows("timetable_entries").filter(t => !asgnIds.includes(String(t.staff_assignment_id)));
    if (timetableIds.length) {
      next["timetable_history"] = rows("timetable_history").filter(h => !timetableIds.includes(String(h.timetable_id)));
    }

    const assessIds = rows("assessments").filter(a => asgnIds.includes(String(a.staff_assignment_id))).map(a => String(a.id));
    next["assessments"] = rows("assessments").filter(a => !asgnIds.includes(String(a.staff_assignment_id)));
    if (assessIds.length) {
      const scoreIds = rows("assessment_scores").filter(s => assessIds.includes(String(s.assessment_id))).map(s => String(s.id));
      const questionIds = rows("assessment_questions").filter(q => assessIds.includes(String(q.assessment_id))).map(q => String(q.id));
      next["assessment_question_scores"] = rows("assessment_question_scores").filter(qs => !scoreIds.includes(String(qs.score_id)) && !questionIds.includes(String(qs.question_id)));
      next["assessment_topics"] = rows("assessment_topics").filter(t => !assessIds.includes(String(t.assessment_id)));
      next["assessment_questions"] = rows("assessment_questions").filter(q => !assessIds.includes(String(q.assessment_id)));
      next["assessment_scores"] = rows("assessment_scores").filter(s => !assessIds.includes(String(s.assessment_id)));
    }

    const workIds = rows("assignments").filter(a => asgnIds.includes(String(a.staff_assignment_id))).map(a => String(a.id));
    next["assignments"] = rows("assignments").filter(a => !asgnIds.includes(String(a.staff_assignment_id)));
    if (workIds.length) {
      next["assignment_submissions"] = rows("assignment_submissions").filter(s => !workIds.includes(String(s.assignment_id)));
      next["assignment_topics"] = rows("assignment_topics").filter(t => !workIds.includes(String(t.assignment_id)));
    }
  }
  if(command.operation==="delete-batch"){
    if(command.module==="teaching-assignments") cascadeAssignments(command.ids);
  }
  if(command.operation==="delete"){
    if (command.module === "curricula") {
      const curriculum = rows("syllabi").find(s => s.id === command.id);
      if (!curriculum || rows("chapters").some(c => c.syllabus_id === command.id) ||
        rows("staff_assignments").some(a => a.active !== false && a.subject_id === curriculum.subject_id &&
          rows("batches").some(b => b.id === a.batch_id && b.class_id === curriculum.class_id &&
            b.academic_year_id === curriculum.academic_year_id))) {
        throw new Error("Refresh the syllabus and check for chapters or active teaching assignments.");
      }
    }
    const deletedBatch = command.module === "batches" ? rows("batches").find(b => b.id === command.id) : undefined;
    if (deletedBatch?.is_class_roster) throw new Error("The class roster is managed automatically.");
    const table=modules[command.module]?.table;
    if(table && next[table]){
      next[table]=rows(table).filter(row=>row.id!==command.id);
    }
    if (command.module === "classes") {
      next.school_exam_schedule = rows("school_exam_schedule").filter(exam => exam.class_id !== command.id);
    } else if (command.module === "batches") {
      const asgnIds = rows("staff_assignments").filter(a => a.batch_id === command.id).map(a => String(a.id));
      cascadeAssignments(asgnIds);
      next.syllabus_tracker_plans = rows("syllabus_tracker_plans").filter(plan => plan.batch_id !== command.id);
      next.student_enrollments = rows("student_enrollments").filter(e => e.batch_id !== command.id);
      next.calendar_events = rows("calendar_events").filter(ev => ev.batch_id !== command.id);
      next.school_exams = rows("school_exams").filter(ex => ex.batch_id !== command.id);
      next.students = rows("students").map(s =>
        s.batch_id === command.id ? { ...s, batch_id: null, class_id: s.class_id ?? deletedBatch?.class_id ?? null } : s
      );
    } else if (command.module === "subjects") {
      next.syllabus_tracker_plans = rows("syllabus_tracker_plans").filter(plan => plan.subject_id !== command.id);
    } else if (command.module === "students") {
      next.student_enrollments = rows("student_enrollments").filter(e => e.student_id !== command.id);
      next.attendance_records = rows("attendance_records").filter(r => r.student_id !== command.id);
      next.student_observations = rows("student_observations").filter(o => o.student_id !== command.id);
      next.assignment_submissions = rows("assignment_submissions").filter(s => s.student_id !== command.id);
      next.assessment_scores = rows("assessment_scores").filter(s => s.student_id !== command.id);
      next.academic_interventions = rows("academic_interventions").filter(i => i.student_id !== command.id);
      next.psychology_assessments = rows("psychology_assessments").filter(p => p.student_id !== command.id);
      next.psychology_guidance_reports = rows("psychology_guidance_reports").filter(r => r.student_id !== command.id);
      next.psychology_followups = rows("psychology_followups").filter(f => f.student_id !== command.id);
      next.student_stress_assessments = rows("student_stress_assessments").filter(s => s.student_id !== command.id);
    } else if(command.module==="chapters"){
      const topicIds=rows("topics").filter(t=>t.chapter_id===command.id).map(t=>t.id);
      next["topics"]=rows("topics").filter(t=>t.chapter_id!==command.id);
      next["subtopics"]=rows("subtopics").filter(s=>!topicIds.includes(String(s.topic_id)));
    }else if(command.module==="topics"){
      next["subtopics"]=rows("subtopics").filter(s=>s.topic_id!==command.id);
    }else if(command.module==="class-sessions"){
      next["class_sessions"]=rows("class_sessions").filter(s=>s.id!==command.id);
      next["attendance_records"]=rows("attendance_records").filter(r=>r.session_id!==command.id);
      next["student_observations"]=rows("student_observations").filter(o=>o.session_id!==command.id);
      next["session_topics"]=rows("session_topics").filter(t=>t.session_id!==command.id);
      next["session_subtopics"]=rows("session_subtopics").filter(st=>st.session_id!==command.id);
    }else if(command.module==="attendance"){
      next["attendance_records"]=rows("attendance_records").filter(r=>r.id!==command.id);
    }else if(command.module==="teaching-assignments"){
      cascadeAssignments([command.id]);
    }else if(command.module==="staff"){
      const asgnIds = rows("staff_assignments").filter(a=>a.staff_id===command.id).map(a=>String(a.id));
      next["staff"]=rows("staff").filter(s=>s.id!==command.id);
      cascadeAssignments(asgnIds);
      next["profiles"]=rows("profiles").filter(p=>p.staff_id!==command.id);
    }
  }
  if(command.operation==="import")command.rows.forEach(row=>save(command.module,row));
  if(command.operation==="invite")throw new Error("Invitations require institutional configuration.");
  if(command.operation==="work-topics"){
    const assessments=command.kind==="assessments";
    const key=assessments?"assessment_id":"assignment_id";
    const table=assessments?"assessment_topics":"assignment_topics";
    next[table]=rows(table).filter(row=>row[key]!==command.parent);
    for(const topic of command.topics)rows(table).push({id:crypto.randomUUID(),[key]:command.parent,topic_id:topic});
    if(assessments){
      const saved=rows("assessment_questions").filter(row=>row.assessment_id===command.parent);
      const total=command.questions.reduce((sum,q)=>sum+q.max_marks,0);
      if(total>Number(rows("assessments").find(row=>row.id===command.parent)?.max_marks))throw new Error("The question maxima exceed the assessment maximum.");
      if(new Set(command.questions.map(q=>q.question_number)).size!==command.questions.length)throw new Error("Use a different number for each question.");
      next.assessment_questions=rows("assessment_questions").filter(row=>row.assessment_id!==command.parent);
      for(const question of command.questions)rows("assessment_questions").push({...question,id:saved.find(q=>q.question_number===question.question_number)?.id??crypto.randomUUID(),assessment_id:command.parent});
    }
  }
  if(command.operation==="roster"){
    const key=command.kind==="marks"?"assessment_id":"assignment_id";
    const table=command.kind==="marks"?"assessment_scores":"assignment_submissions";
    for(const row of command.rows){
      const existing=rows(table).find(record=>record[key]===command.parent&&record.student_id===row.student_id);
      const id=existing?.id??crypto.randomUUID();
      const {question_marks,...score}=row;
      upsert(table,{...stamp(),...score,id,[key]:command.parent,draft:command.draft});
      if(command.kind==="marks"&&question_marks){
        next.assessment_question_scores=rows("assessment_question_scores").filter(r=>r.score_id!==id);
        for(const [question_id,value] of Object.entries(question_marks))if(value!==null&&row.status==="evaluated")rows("assessment_question_scores").push({id:crypto.randomUUID(),question_id,score_id:id,marks:value});
      }
    }
  }
  if(command.operation==="session"){
    const entry=command.session;
    if(!entry.staff_assignment_id && (entry as {batch_id?:string}).batch_id){
      entry.staff_assignment_id=resolveDemoAssignment(
        String((entry as {batch_id?:string}).batch_id),
        (entry as {subject_id?:string}).subject_id??null,
        (entry as {staff_id?:string}).staff_id??null
      );
    }
    const existing=rows("class_sessions").find(row=>row.request_id===entry.request_id || (entry.timetable_id&&row.timetable_id===entry.timetable_id));
    if(existing?.status==="completed"&&existing.request_id&&existing.request_id!==entry.request_id)throw new Error("This session has already been submitted.");
    const id=existing?.id??crypto.randomUUID();
    upsert("class_sessions",{...stamp(),...entry,id,duration_minutes:entry.duration_minutes||45});
    const topicsList=command.topics||[];
    const subtopicsList=command.subtopics||[];
    const inProgressSubList=(command.in_progress_subtopics||[]).filter(id=>!subtopicsList.includes(id));
    const affectedTopics=new Set<string>(topicsList);
    const affectedSubtopics=new Set<string>([...subtopicsList,...inProgressSubList]);
    for(const st of next["session_subtopics"]??[]){
      if(st.session_id===id)affectedSubtopics.add(String(st.subtopic_id));
    }
    for(const st of next["session_topics"]??[]){
      if(st.session_id===id)affectedTopics.add(String(st.topic_id));
    }
    for(const key of ["attendance_records","student_observations","session_topics","session_subtopics"])next[key]=rows(key).filter(row=>row.session_id!==id);
    for(const row of command.roster){
      if(row.status)rows("attendance_records").push({id:crypto.randomUUID(),session_id:id,student_id:row.student_id,status:row.status,remarks:row.remarks,attentive:row.attentive??false,assignment_submitted:row.assignment_submitted??false});
      rows("student_observations").push({id:crypto.randomUUID(),session_id:id,observed_on:entry.date,...row,remarks:row.observation});
    }
    for(const selected of subtopicsList){
      const parentTopic=rows("subtopics").find(row=>row.id===selected)?.topic_id;
      if(parentTopic){
        affectedTopics.add(String(parentTopic));
        rows("session_subtopics").push({id:crypto.randomUUID(),session_id:id,subtopic_id:selected,revision:entry.revision,status:"completed"});
      }
    }
    for(const selected of inProgressSubList){
      const parentTopic=rows("subtopics").find(row=>row.id===selected)?.topic_id;
      if(parentTopic){
        affectedTopics.add(String(parentTopic));
        rows("session_subtopics").push({id:crypto.randomUUID(),session_id:id,subtopic_id:selected,revision:entry.revision,status:"in_progress"});
      }
    }
    const touchedTopics=new Set<string>(affectedTopics);
    for(const topicId of topicsList){
      const hasChildren=rows("subtopics").some(row=>row.topic_id===topicId);
      if(!hasChildren){
        rows("session_topics").push({id:crypto.randomUUID(),session_id:id,topic_id:topicId,revision:entry.revision,status:"completed"});
      }
    }
    if(entry.status==="completed"&&!entry.revision){
      const completedSessionIds=new Set(rows("class_sessions").filter(s=>s.staff_assignment_id===entry.staff_assignment_id&&s.status==="completed"&&!s.revision).map(s=>String(s.id)));
      for(const subId of affectedSubtopics){
        const parentTopic=String(rows("subtopics").find(r=>r.id===subId)?.topic_id??"");
        if(!parentTopic)continue;
        affectedTopics.add(parentTopic);
        const matches=rows("session_subtopics").filter(r=>completedSessionIds.has(String(r.session_id))&&!r.revision&&r.subtopic_id===subId);
        const hasCompleted=matches.some(r=>r.status!=="in_progress");
        const hasInProgress=matches.some(r=>r.status==="in_progress");
        const existingProg=rows("topic_progress").find(r=>r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===parentTopic&&r.subtopic_id===subId);
        if(hasCompleted){
          upsert("topic_progress",{id:existingProg?.id??crypto.randomUUID(),staff_assignment_id:entry.staff_assignment_id,topic_id:parentTopic,subtopic_id:subId,completion:100,status:"completed",completed_on:existingProg?.completed_on??entry.date});
        }else if(hasInProgress){
          upsert("topic_progress",{id:existingProg?.id??crypto.randomUUID(),staff_assignment_id:entry.staff_assignment_id,topic_id:parentTopic,subtopic_id:subId,completion:50,status:"in_progress",completed_on:null});
        }else{
          next["topic_progress"]=rows("topic_progress").filter(r=>!(r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===parentTopic&&r.subtopic_id===subId));
        }
      }
      for(const topicId of affectedTopics){
        const children=rows("subtopics").filter(r=>r.topic_id===topicId);
        const existingTopicProg=rows("topic_progress").find(r=>r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===topicId&&!r.subtopic_id);
        if(children.length>0){
          const subProgs=rows("topic_progress").filter(r=>r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===topicId&&Boolean(r.subtopic_id));
          const doneIds=new Set(subProgs.filter(p=>p.status==="completed").map(p=>String(p.subtopic_id)));
          const progIds=new Set(subProgs.filter(p=>p.status==="in_progress").map(p=>String(p.subtopic_id)));
          const topicState=deriveTopicStatus(topicId,children,doneIds,progIds,new Set());
          if(topicState==="completed"){
            upsert("topic_progress",{id:existingTopicProg?.id??crypto.randomUUID(),staff_assignment_id:entry.staff_assignment_id,topic_id:topicId,subtopic_id:null,completion:100,status:"completed",completed_on:existingTopicProg?.completed_on??entry.date});
            if(touchedTopics.has(topicId))rows("session_topics").push({id:crypto.randomUUID(),session_id:id,topic_id:topicId,revision:entry.revision,status:"completed"});
          }else if(topicState==="in_progress"){
            const pct=Math.min(99,Math.max(10,Math.round(((doneIds.size+progIds.size*0.5)/children.length)*100)));
            upsert("topic_progress",{id:existingTopicProg?.id??crypto.randomUUID(),staff_assignment_id:entry.staff_assignment_id,topic_id:topicId,subtopic_id:null,completion:pct,status:"in_progress",completed_on:null});
            if(touchedTopics.has(topicId))rows("session_topics").push({id:crypto.randomUUID(),session_id:id,topic_id:topicId,revision:entry.revision,status:"in_progress"});
          }else{
            next["topic_progress"]=rows("topic_progress").filter(r=>!(r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===topicId&&!r.subtopic_id));
          }
        }else{
          const hasCompletedTopic=rows("session_topics").some(r=>completedSessionIds.has(String(r.session_id))&&!r.revision&&r.topic_id===topicId&&r.status!=="in_progress");
          if(hasCompletedTopic){
            upsert("topic_progress",{id:existingTopicProg?.id??crypto.randomUUID(),staff_assignment_id:entry.staff_assignment_id,topic_id:topicId,subtopic_id:null,completion:100,status:"completed",completed_on:existingTopicProg?.completed_on??entry.date});
          }else{
            next["topic_progress"]=rows("topic_progress").filter(r=>!(r.staff_assignment_id===entry.staff_assignment_id&&r.topic_id===topicId&&!r.subtopic_id));
          }
        }
      }
    }
  }
  if (command.operation === "promote") {
    for (const item of command.promotions) {
      if (item.action === "graduate") {
        const student = rows("students").find(s => s.id === item.student_id);
        if (student) {
          student.academic_status = "graduated";
          student.active = false;
          syncDemoEnrollment(next,student,dateKey());
        }
      } else if (item.action === "promote") {
        const student = rows("students").find(s => s.id === item.student_id);
        if (student) {
          let targetBatchId = item.target_batch_id;
          if (!targetBatchId && item.target_class_id && !item.target_batch_name) {
            targetBatchId = classRoster(next,item.target_class_id)?.id;
          }
          if (!targetBatchId && item.target_class_id) {
            const bName = (item.target_batch_name || "A").toUpperCase();
            let b = rows("batches").find(b => b.class_id === item.target_class_id && String(b.name).toUpperCase() === bName);
            if (!b) {
              const newB = { id: crypto.randomUUID(), class_id: item.target_class_id, name: bName };
              rows("batches").push(newB);
              targetBatchId = newB.id;
            } else {
              targetBatchId = b.id;
            }
          }
          if (targetBatchId) {
            student.batch_id = targetBatchId;
            student.class_id = rows("batches").find(b => b.id === targetBatchId)?.class_id;
            student.academic_status = "enrolled";
            student.active = true;
            syncDemoEnrollment(next,student,dateKey());
          }
        }
      }
    }
  }
  if (command.operation === "purge-academic-year") {
    const year = rows("academic_years").find(y => y.id === command.academicYearId);
    if (!year) throw new Error("Selected academic year was not found.");
    if (String(year.name ?? "").trim() !== command.confirmYearName.trim()) {
      throw new Error(`Confirmation name did not match "${String(year.name ?? "")}".`);
    }
    const startsOn = String(year.starts_on ?? "").slice(0, 10);
    const endsOn = String(year.ends_on ?? "").slice(0, 10);
    const inRange = (raw: unknown) => {
      const d = String(raw ?? "").slice(0, 10);
      return Boolean(d && startsOn && endsOn && d >= startsOn && d <= endsOn);
    };
    const batchIds = new Set(
      rows("batches").filter(b => b.academic_year_id === command.academicYearId).map(b => String(b.id)),
    );
    const saIds = new Set(
      rows("staff_assignments").filter(a => batchIds.has(String(a.batch_id))).map(a => String(a.id)),
    );
    const removedTtIds = new Set(
      rows("timetable_entries")
        .filter(t => batchIds.has(String(t.batch_id)) || saIds.has(String(t.staff_assignment_id)) || inRange(t.starts_at))
        .map(t => String(t.id)),
    );
    const removedSessionIds = new Set(
      rows("class_sessions")
        .filter(s => saIds.has(String(s.staff_assignment_id)) || removedTtIds.has(String(s.timetable_id)) || inRange(s.date))
        .map(s => String(s.id)),
    );
    const removedProgressIds = new Set(
      rows("topic_progress").filter(p => saIds.has(String(p.staff_assignment_id))).map(p => String(p.id)),
    );
    const removedAssessmentIds = new Set(
      rows("assessments").filter(a => saIds.has(String(a.staff_assignment_id)) || inRange(a.assessment_on)).map(a => String(a.id)),
    );
    const removedAssignmentIds = new Set(
      rows("assignments").filter(a => saIds.has(String(a.staff_assignment_id)) || inRange(a.assigned_on)).map(a => String(a.id)),
    );
    const removedExamIds = new Set(
      rows("school_exams").filter(e => batchIds.has(String(e.batch_id)) || inRange(e.exam_on)).map(e => String(e.id)),
    );
    const removedInterventionIds = new Set(
      rows("academic_interventions").filter(i => inRange(i.target_on ?? i.created_at)).map(i => String(i.id)),
    );

    next.attendance_records = rows("attendance_records").filter(r => !removedSessionIds.has(String(r.session_id)));
    next.session_topics = rows("session_topics").filter(r => !removedSessionIds.has(String(r.session_id)));
    next.session_subtopics = rows("session_subtopics").filter(r => !removedSessionIds.has(String(r.session_id)));
    next.student_observations = rows("student_observations").filter(
      r => !removedSessionIds.has(String(r.session_id)) && !( !r.session_id && inRange(r.observed_on ?? r.created_at) ),
    );
    next.class_sessions = rows("class_sessions").filter(r => !removedSessionIds.has(String(r.id)));
    next.timetable_entries = rows("timetable_entries").filter(r => !removedTtIds.has(String(r.id)));
    next.syllabus_progress_history = rows("syllabus_progress_history").filter(r => !removedProgressIds.has(String(r.progress_id)));
    next.topic_progress = rows("topic_progress").filter(r => !removedProgressIds.has(String(r.id)));
    next.syllabus_targets = rows("syllabus_targets").filter(r => !saIds.has(String(r.staff_assignment_id)));
    next.syllabus_tracker_plans = rows("syllabus_tracker_plans").filter(r => !batchIds.has(String(r.batch_id)) && !inRange(r.period_start));
    next.chapter_practice_reminders = rows("chapter_practice_reminders").filter(r => !batchIds.has(String(r.batch_id)) && !inRange(r.due_on));
    next.assessment_questions = rows("assessment_questions").filter(r => !removedAssessmentIds.has(String(r.assessment_id)));
    next.assessment_scores = rows("assessment_scores").filter(r => !removedAssessmentIds.has(String(r.assessment_id)));
    next.assessment_topics = rows("assessment_topics").filter(r => !removedAssessmentIds.has(String(r.assessment_id)));
    next.assessments = rows("assessments").filter(r => !removedAssessmentIds.has(String(r.id)));
    next.assignment_submissions = rows("assignment_submissions").filter(r => !removedAssignmentIds.has(String(r.assignment_id)));
    next.assignment_topics = rows("assignment_topics").filter(r => !removedAssignmentIds.has(String(r.assignment_id)));
    next.assignments = rows("assignments").filter(r => !removedAssignmentIds.has(String(r.id)));
    next.school_marks = rows("school_marks").filter(r => !removedExamIds.has(String(r.exam_id)));
    next.school_exams = rows("school_exams").filter(r => !removedExamIds.has(String(r.id)));
    next.school_exam_schedule = rows("school_exam_schedule").filter(r => !inRange(r.exam_on));
    next.calendar_events = rows("calendar_events").filter(r => !batchIds.has(String(r.batch_id)) && !(!r.batch_id && inRange(r.starts_at)));
    next.intervention_followups = rows("intervention_followups").filter(r => !removedInterventionIds.has(String(r.intervention_id)));
    next.academic_interventions = rows("academic_interventions").filter(r => !removedInterventionIds.has(String(r.id)));
    next.notifications = rows("notifications").filter(r => !inRange(r.published_at ?? r.created_at));
    next.generated_reports = rows("generated_reports").filter(r => !inRange(r.created_at));
    return next;
  }
  if (command.operation === "assign-batch-students") {
    const batch = rows("batches").find(b => b.id === command.batchId);
    if (!batch) throw new Error("Selected batch was not found.");
    const selectedIds = new Set(command.studentIds);
    for (const student of rows("students")) {
      if (selectedIds.has(String(student.id))) {
        student.batch_id = batch.id;
        student.class_id = batch.class_id ?? null;
        student.academic_status = "enrolled";
        student.active = true;
        syncDemoEnrollment(next,student,dateKey());
      }
    }
    return next;
  }
  if (command.operation === "import-syllabus") {
    const syl = rows("syllabi").find(s => s.id === command.syllabusId);
    if (!syl) throw new Error("Selected curriculum was not found.");

    const chapterMap = new Map<string, string>();
    for (const ch of rows("chapters").filter(c => c.syllabus_id === command.syllabusId)) {
      const key = String(ch.name ?? "").trim().toLowerCase();
      if (key && !chapterMap.has(key)) chapterMap.set(key, String(ch.id));
    }

    const topicMap = new Map<string, string>();
    for (const t of rows("topics")) {
      const key = `${String(t.chapter_id)}:${String(t.name ?? "").trim().toLowerCase()}`;
      if (!topicMap.has(key)) topicMap.set(key, String(t.id));
    }

    const subSet = new Set<string>();
    for (const st of rows("subtopics")) {
      subSet.add(`${String(st.topic_id)}:${String(st.name ?? "").trim().toLowerCase()}`);
    }

    for (const item of command.rows) {
      const cleanChapter = item.chapterName.trim();
      const chKey = cleanChapter.toLowerCase();
      let chapterId = chapterMap.get(chKey);
      if (!chapterId) {
        chapterId = crypto.randomUUID();
        rows("chapters").push({
          ...stamp(),
          id: chapterId,
          syllabus_id: command.syllabusId,
          name: cleanChapter,
          position: item.chapterPosition,
        });
        chapterMap.set(chKey, chapterId);
      }

      const cleanTopic = item.topicName?.trim() || "";
      if (!cleanTopic) continue;

      const tKey = `${chapterId}:${cleanTopic.toLowerCase()}`;
      let topicId = topicMap.get(tKey);
      if (!topicId) {
        topicId = crypto.randomUUID();
        rows("topics").push({
          ...stamp(),
          id: topicId,
          chapter_id: chapterId,
          name: cleanTopic,
          description: item.topicDescription?.trim() || null,
          estimated_minutes: item.estimatedMinutes ?? 45,
          weight: item.weight ?? 1,
        });
        topicMap.set(tKey, topicId);
      }

      const cleanSub = item.subtopicName?.trim() || "";
      if (!cleanSub) continue;

      const sKey = `${topicId}:${cleanSub.toLowerCase()}`;
      if (!subSet.has(sKey)) {
        rows("subtopics").push({
          ...stamp(),
          id: crypto.randomUUID(),
          topic_id: topicId,
          name: cleanSub,
          description: item.subtopicDescription?.trim() || null,
          estimated_minutes: item.subtopicMinutes ?? 15,
          weight: 1,
        });
        subSet.add(sKey);
      }
    }
    return next;
  }
  return provisionDemoRosters(next);
}

