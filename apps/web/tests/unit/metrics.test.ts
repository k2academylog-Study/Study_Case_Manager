import { describe, expect, it } from "vitest";
import { demoData, staffDemo } from "../../lib/demo";
import { attendance, marks, scope, syllabusProgress } from "../../lib/metrics";
import { fieldsFor, modules } from "../../lib/catalog";
import { validRoute } from "../../lib/routing";
import { applyDemo } from "../../lib/demo-command";
import { makeReport } from "../../lib/report";
import { resolveStaffSubjectScope } from "../../lib/staff-subjects";

describe("academic metrics",()=>{
  it("respects eligible attendance rules and returns null for missing information",()=>{
    const rows=[{id:"1",status:"present"},{id:"2",status:"late"},{id:"3",status:"excused"},{id:"4",status:"absent"}];
    expect(attendance(rows)).toEqual({eligible:3,attended:2,missed:1,rate:66.7});
    expect(attendance(rows,{id:"settings",late_present:false,exclude_excused:false}).rate).toBe(25);
    expect(attendance([]).rate).toBeNull();
  });
  it("normalizes only evaluated finalized scores",()=>{
    const data={assessments:[{id:"test",max_marks:50}]};
    const base={assessment_id:"test"};
    expect(marks(data,[{...base,id:"1",status:"evaluated",marks:40},{...base,id:"2",status:"absent",marks:null},{...base,id:"3",status:"evaluated",marks:50,draft:true}])).toEqual([80]);
  });
  it("weights progress and avoids double-counting a topic and its recorded subtopic",()=>{
    const data={topics:[{id:"a",weight:2},{id:"b",weight:1}]};
    expect(syllabusProgress(data,[{id:"1",staff_assignment_id:"x",topic_id:"a",completion:100},{id:"2",staff_assignment_id:"x",topic_id:"a",subtopic_id:"sub",completion:20},{id:"3",staff_assignment_id:"x",topic_id:"b",completion:0}])).toBe(66.7);
  });
  it("uses historical enrollment in an individual report",()=>{
    const data=demoData("2026-11-27");
    const student=data.students[0];
    const result=makeReport(data,{type:"student",personId:student.id,from:"2026-11-01",to:"2026-11-27"});
    expect(result.person).toBe(student.name);
    expect(result.sections.find(section=>section.title==="Subject attendance")?.rows.length).toBeGreaterThan(0);
    expect(result.sections.find(section=>section.title==="Enrollment history")?.rows).toHaveLength(1);
  });
});
describe("workspace integrity",()=>{
  it("separates administrator and staff routes and demo records",()=>{
    const data=demoData("2026-11-27");
    const staff=staffDemo(data);
    expect(validRoute("staff","students")).toBe(false);
    expect(validRoute("staff","ai/communication")).toBe(false);
    expect(validRoute("staff","assignments")).toBe(false);
    expect(validRoute("staff","assessments")).toBe(false);
    expect(validRoute("staff","marks")).toBe(false);
    expect(validRoute("staff","class-sessions")).toBe(true);
    expect(validRoute("admin","assignments")).toBe(false);
    expect(validRoute("admin","class-sessions")).toBe(true);
    expect(validRoute("admin","ai/interventions")).toBe(true);
    expect(staff.staff).toHaveLength(1);
    expect(scope(staff,{}).students.length).toBeLessThan(scope(data,{}).students.length);
  });
  it("validates required profile fields",()=>{
    expect(fieldsFor(modules.students.fields!).safeParse({name:""}).success).toBe(false);
  });
  it("rejects timetable conflicts in the demo",()=>{
    const data=demoData("2026-11-27");
    const event=data.timetable_entries[0];
    expect(()=>applyDemo(data,{operation:"save",module:"timetable",id:crypto.randomUUID(),create:true,values:event})).toThrow("conflicts");
  });
  it("records attendance session with handled subject and attentive/submitted status",()=>{
    const data=demoData("2026-11-27");
    const batch=data.batches[0];
    const student=data.students.find(s=>s.batch_id===batch.id)!;
    const reqId=crypto.randomUUID();
    const result=applyDemo(data,{
      operation:"session",
      session:{
        request_id:reqId,
        batch_id:batch.id,
        subject_id:"name:Physics",
        date:"2026-11-27",
        duration_minutes:45,
        status:"completed"
      },
      roster:[{
        student_id:student.id,
        status:"present",
        attentive:true,
        assignment_submitted:true
      }]
    });
    const session=result.class_sessions.find(cs=>cs.request_id===reqId);
    expect(session).toBeDefined();
    const savedRec=result.attendance_records.find(r=>r.session_id===session?.id&&r.student_id===student.id);
    expect(savedRec).toBeDefined();
    expect(savedRec?.attentive).toBe(true);
    expect(savedRec?.assignment_submitted).toBe(true);
    expect(result.subjects.some(s=>s.name==="Physics")).toBe(true);
  });
  it("builds a complete student report with conducted, present, absent, late, missed chapter/topic/subtopic, late submissions, and scores",()=>{
    const data=demoData("2026-11-30");
    const student=data.students[0];
    const asgn=data.staff_assignments.find(a=>a.batch_id===student.batch_id)!;
    const chapter=data.chapters.find(c=>data.syllabi.some(sy=>sy.id===c.syllabus_id&&sy.subject_id===asgn.subject_id))!;
    const topic=data.topics.find(t=>t.chapter_id===chapter.id)!;
    const subtopic=data.subtopics.find(st=>st.topic_id===topic.id)!;
    const customSessionId="00000000-0000-4000-8000-000000099901";
    const lateSessionId="00000000-0000-4000-8000-000000099902";
    const customData={
      ...data,
      class_sessions:[
        {id:customSessionId,staff_assignment_id:asgn.id,date:"2026-11-29",duration_minutes:45,status:"completed",notes:"Missed session"},
        {id:lateSessionId,staff_assignment_id:asgn.id,date:"2026-11-30",duration_minutes:45,status:"completed",notes:"Arrived late"},
      ],
      attendance_records:[
        {id:"rec-abs",session_id:customSessionId,student_id:student.id,status:"absent",attentive:false,assignment_submitted:false},
        {id:"rec-late",session_id:lateSessionId,student_id:student.id,status:"late",attentive:true,assignment_submitted:true,remarks:"Late arrival"},
      ],
      session_topics:[{id:"st-1",session_id:customSessionId,topic_id:topic.id,revision:false}],
      session_subtopics:[{id:"sst-1",session_id:customSessionId,subtopic_id:subtopic.id,revision:false}],
      assignments:[{id:"asg-late",title:"Quadratic Quiz",staff_assignment_id:asgn.id,assigned_on:"2026-11-24",due_on:"2026-11-28",max_marks:20,instructions:JSON.stringify({kind:"quiz"})}],
      assignment_submissions:[{id:"sub-late",assignment_id:"asg-late",student_id:student.id,status:"late",marks:15,feedback:"Submitted one day late"}],
    };
    const result=makeReport(customData,{type:"student",personId:student.id,from:"2026-11-24",to:"2026-11-30"});
    const metricsMap=new Map(result.metrics);
    expect(metricsMap.get("Classes conducted")).toBe("2");
    expect(metricsMap.get("Present")).toBe("0");
    expect(metricsMap.get("Absent")).toBe("1");
    expect(metricsMap.get("Late (Classes)")).toBe("1");
    expect(metricsMap.get("Late submissions")).toBe("1");

    const missedSection=result.sections.find(s=>s.title==="Missed chapters, topics & subtopics (Absent)");
    expect(missedSection).toBeDefined();
    expect(missedSection?.rows).toHaveLength(1);
    expect(missedSection?.rows[0]).toEqual(["2026-11-29",expect.any(String),String(chapter.name),String(topic.name),String(subtopic.name),"absent"]);

    const workSection=result.sections.find(s=>s.title==="Assignment tracking");
    expect(workSection?.rows[0]).toContain("Late submission");

    const scoreSection=result.sections.find(s=>s.title==="Assessment results");
    expect(scoreSection?.rows.length).toBeGreaterThan(0);
    expect(result.subjectScores?.length).toBeGreaterThan(0);
    expect(result.attendanceBreakdown).toEqual([
      {name:"Late",value:1,color:"#f59e0b"},
      {name:"Absent",value:1,color:"#ef4444"},
    ]);
    expect(result.submissionBreakdown).toEqual([
      {name:"Late submission",value:1,color:"#f59e0b"},
    ]);
    expect(result.subjectAttendanceChart?.length).toBeGreaterThan(0);
  });
  it("builds an individual staff report with lessons less, syllabus target vs actual gap, covered topics, and breakdowns",()=>{
    const data=demoData("2026-11-30");
    const teacher=data.staff[0];
    const asgn=data.staff_assignments.find(a=>a.staff_id===teacher.id)!;
    const chapter=data.chapters.find(c=>data.syllabi.some(sy=>sy.id===c.syllabus_id&&sy.subject_id===asgn.subject_id))!;
    const topic=data.topics.find(t=>t.chapter_id===chapter.id)!;
    const subtopic=data.subtopics.find(st=>st.topic_id===topic.id)!;
    const staffData={
      ...data,
      staff_assignments:[asgn],
      timetable_entries:[
        {id:"tt-done",staff_assignment_id:asgn.id,title:"Lecture 1",starts_at:"2026-11-28T09:00:00+05:30",ends_at:"2026-11-28T10:00:00+05:30",status:"scheduled"},
        {id:"tt-miss",staff_assignment_id:asgn.id,title:"Lecture 2",starts_at:"2026-11-29T09:00:00+05:30",ends_at:"2026-11-29T10:00:00+05:30",status:"scheduled"},
      ],
      class_sessions:[
        {id:"cs-done",timetable_id:"tt-done",staff_assignment_id:asgn.id,date:"2026-11-28",duration_minutes:45,status:"completed",notes:"Covered intro"},
      ],
      session_topics:[{id:"st-done",session_id:"cs-done",topic_id:topic.id,revision:false}],
      session_subtopics:[{id:"sst-done",session_id:"cs-done",subtopic_id:subtopic.id,revision:false}],
      syllabus_targets:[{id:"tgt-1",staff_assignment_id:asgn.id,target_on:"2026-11-30",target_completion:80}],
      topic_progress:[{id:"tp-1",staff_assignment_id:asgn.id,topic_id:topic.id,completion:50,target_on:"2026-11-27",status:"delayed"}],
    };
    const result=makeReport(staffData,{type:"staff",personId:teacher.id,from:"2026-11-01",to:"2026-11-30"});
    const metricsMap=new Map(result.metrics);
    expect(result.person).toBe(teacher.name);
    expect(metricsMap.get("Scheduled sessions")).toBe("2");
    expect(metricsMap.get("Completed sessions")).toBe("1");
    expect(metricsMap.get("Lessons less (uncompleted)")).toBe("1");
    expect(metricsMap.get("Pending session records")).toBe("1");
    expect(metricsMap.get("Target syllabus")).toBe("80.0%");
    expect(metricsMap.get("Syllabus progress")).toBe("50.0%");
    expect(metricsMap.get("Syllabus gap")).toBe("-30.0%");
    expect(metricsMap.get("Topics behind target")).toBe("1");

    const targetSection=result.sections.find(s=>s.title==="Syllabus target vs actual");
    expect(targetSection?.rows[0]).toContain("80.0%");
    expect(targetSection?.rows[0]).toContain("50.0%");
    expect(targetSection?.rows[0]).toContain("-30.0% behind");

    const sessionsSection=result.sections.find(s=>s.title==="Teaching sessions");
    expect(sessionsSection?.rows[0]?.[4]).toContain(String(subtopic.name));

    expect(result.staffSessionBreakdown).toEqual([
      {name:"Completed",value:1,color:"#10b981"},
      {name:"Pending record",value:1,color:"#f59e0b"},
    ]);
    expect(result.staffTopicBreakdown).toEqual([
      {name:"Behind target",value:1,color:"#ef4444"},
    ]);
    expect(result.staffSyllabusCompare?.[0]).toMatchObject({target:80,actual:50,gap:-30});
  });
  it("includes unbatched and class-enrolled students in scope across filters",()=>{
    const data=demoData("2026-11-30");
    const firstClass=data.classes[0];
    const unbatchedStudent={
      id:"00000000-0000-4000-8000-000000009901",
      name:"Unbatched Student",
      admission_number:"SCM-9901",
      class_id:firstClass.id,
      batch_id:null,
      academic_status:"enrolled",
      active:true,
    };
    const next={...data,students:[...data.students,unbatchedStudent]};
    const allScoped=scope(next,{});
    expect(allScoped.students.some(s=>s.id===unbatchedStudent.id)).toBe(true);
    const classScoped=scope(next,{classId:firstClass.id});
    expect(classScoped.students.some(s=>s.id===unbatchedStudent.id)).toBe(true);
    const otherClass=data.classes.find(c=>c.id!==firstClass.id);
    if(otherClass){
      expect(scope(next,{classId:otherClass.id}).students.some(s=>s.id===unbatchedStudent.id)).toBe(false);
    }
    const oldBatch=data.batches.find(b=>b.class_id===firstClass.id)!;
    const newBatch=data.batches.find(b=>b.class_id!==firstClass.id)!;
    const movedStudent=data.students[0];
    const movedData={
      ...data,
      students:data.students.map(s=>s.id===movedStudent.id?{...s,batch_id:newBatch.id,class_id:newBatch.class_id}:s),
      student_enrollments:[
        {id:"enr-old",student_id:movedStudent.id,batch_id:oldBatch.id,starts_on:"2026-04-01",ends_on:"2026-09-30"},
        {id:"enr-new",student_id:movedStudent.id,batch_id:newBatch.id,starts_on:"2026-10-01",ends_on:null},
      ],
    };
    expect(scope(movedData,{classId:firstClass.id}).students.some(s=>s.id===movedStudent.id)).toBe(false);
    expect(scope(movedData,{classId:String(newBatch.class_id)}).students.some(s=>s.id===movedStudent.id)).toBe(true);
  });
  it("scopes students strictly to selected class, batch, and subject filters",()=>{
    const data=demoData("2026-11-30");
    const classIds=[...new Set(data.batches.map(b=>String(b.class_id)))];
    if(classIds.length>=2){
      const [firstClassId,secondClassId]=classIds;
      const firstBatchIds=new Set(data.batches.filter(b=>b.class_id===firstClassId).map(b=>String(b.id)));
      const secondBatchIds=new Set(data.batches.filter(b=>b.class_id===secondClassId).map(b=>String(b.id)));
      const scopedByClass=scope(data,{classId:firstClassId});
      expect(scopedByClass.students.length).toBeGreaterThan(0);
      expect(scopedByClass.students.every(s=>firstBatchIds.has(String(s.batch_id)))).toBe(true);
      expect(scopedByClass.students.some(s=>secondBatchIds.has(String(s.batch_id)))).toBe(false);
    }
    const targetBatch=data.batches[0];
    const scopedByBatch=scope(data,{batchId:targetBatch.id});
    expect(scopedByBatch.students.length).toBeGreaterThan(0);
    expect(scopedByBatch.students.every(s=>s.batch_id===targetBatch.id)).toBe(true);
  });
  it("isolates admin and staff portal cookie namespaces and referer resolution",async()=>{
    const {portalCookieName,portalFromPath,resolvePortalFromRequestParts}=await import("../../lib/portal");
    expect(portalFromPath("/admin/dashboard")).toBe("admin");
    expect(portalFromPath("/staff/dashboard")).toBe("staff");
    expect(portalFromPath("/staff/psychology/dashboard")).toBe("staff");
    expect(portalCookieName("admin")).toBe("scm-admin-auth");
    expect(portalCookieName("staff")).toBe("scm-staff-auth");
    expect(portalCookieName(undefined)).toBeUndefined();
    expect(resolvePortalFromRequestParts({
      pathname:"/api/academic",
      referer:"https://school.example/admin/students",
      origin:"https://school.example",
    })).toBe("admin");
    expect(resolvePortalFromRequestParts({
      pathname:"/api/academic",
      referer:"https://school.example/staff/dashboard",
      origin:"https://school.example",
    })).toBe("staff");
    expect(resolvePortalFromRequestParts({
      pathname:"/api/auth/session",
      queryPortal:"staff",
    })).toBe("staff");
    expect(resolvePortalFromRequestParts({
      pathname:"/api/academic",
      queryPortal:"staff",
      referer:"https://public.example/scm/staff/attendance",
      origin:"https://worker.example",
    })).toBe("staff");
  });
  it("parses and validates chapter rows for CSV/Excel import",async()=>{
    const {parseChapterImportRows}=await import("../../lib/spreadsheet");
    const {parseCommand}=await import("../../lib/command");
    const parsed=parseChapterImportRows([
      {name:"Linear Equations",position:""},
      {"chapter name":"Quadratic Formula",order:"4"},
    ],2);
    expect(parsed).toEqual([
      {name:"Linear Equations",position:2},
      {name:"Quadratic Formula",position:4},
    ]);
    expect(()=>parseChapterImportRows([{name:""}])).toThrow("Chapter name is required");
    expect(()=>parseChapterImportRows([{name:"Intro",position:"0"}])).toThrow("starting from 1");
    expect(parseCommand({
      operation:"import",
      module:"chapters",
      rows:[{name:"Linear Equations",syllabus_id:"00000000-0000-4000-8000-000000000111",position:1}],
    }).success).toBe(true);
  });
  it("cascades delete and delete-batch for teaching assignments without leaving orphan child records",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const {parseCommand}=await import("../../lib/command");
    const initial=demoData("2026-11-30");
    const firstId=String(initial.staff_assignments[0].id);
    const secondId=String(initial.staff_assignments[1].id);
    const thirdId=String(initial.staff_assignments[2].id);

    expect(parseCommand({operation:"delete-batch",module:"teaching-assignments",ids:[secondId,thirdId]}).success).toBe(true);

    const afterSingle=applyDemo(initial,{operation:"delete",module:"teaching-assignments",id:firstId},"Admin");
    expect(afterSingle.staff_assignments.some(a=>a.id===firstId)).toBe(false);
    expect(afterSingle.class_sessions.some(s=>s.staff_assignment_id===firstId)).toBe(false);
    expect(afterSingle.timetable_entries.some(t=>t.staff_assignment_id===firstId)).toBe(false);
    expect(afterSingle.assessments.some(a=>a.staff_assignment_id===firstId)).toBe(false);
    expect(afterSingle.assignments.some(a=>a.staff_assignment_id===firstId)).toBe(false);
    expect(afterSingle.topic_progress.some(p=>p.staff_assignment_id===firstId)).toBe(false);

    const afterBatch=applyDemo(afterSingle,{operation:"delete-batch",module:"teaching-assignments",ids:[secondId,thirdId]},"Admin");
    expect(afterBatch.staff_assignments.some(a=>a.id===secondId||a.id===thirdId)).toBe(false);
    expect(afterBatch.class_sessions.some(s=>s.staff_assignment_id===secondId||s.staff_assignment_id===thirdId)).toBe(false);
    expect(afterBatch.assessments.some(a=>a.staff_assignment_id===secondId||a.staff_assignment_id===thirdId)).toBe(false);
  });
  it("enforces the Monday to Saturday slots for each grade",async()=>{
    const {TIMETABLE_WORKING_DAYS,TIMETABLE_FIXED_SLOTS,slotForWallMinutes,timetableClassOptions,validateFixedTimetableSlot,slotsForClass}=await import("../../lib/timetable-slots");
    expect(TIMETABLE_WORKING_DAYS.map(d=>d.short)).toEqual(["Mon","Tue","Wed","Thu","Fri","Sat"]);
    expect(TIMETABLE_FIXED_SLOTS).toHaveLength(5);
    for (const grade of [6,7,8,9,10,11,12]) {
      const name="Class "+grade;
      const expected=grade<=8 ? ["06:00-07:00","18:00-19:00","19:00-20:00"] : ["05:00-06:00","19:00-21:00"];
      expect(slotsForClass(name).map(s=>s.startTime+"-"+s.endTime)).toEqual(expected);
      for (const slot of TIMETABLE_FIXED_SLOTS) {
        const valid=expected.includes(slot.startTime+"-"+slot.endTime);
        expect(slotForWallMinutes(slot.startMinutes,slot.endMinutes,name)).toBe(valid?slot.key:null);
        const time=(t:string)=>"2030-02-09T"+t+":00+05:30";
        expect(validateFixedTimetableSlot(time(slot.startTime),time(slot.endTime),"Asia/Kolkata",name)===null).toBe(valid);
      }
    }
    expect(slotsForClass("Grade XII")).toEqual(slotsForClass("Class 12"));
    expect(validateFixedTimetableSlot("2030-02-04T06:00:00+05:30","2030-02-04T08:00:00+05:30")).toContain("fixed slots");
    expect(validateFixedTimetableSlot("2030-02-04T18:00:00+05:30","2030-02-04T20:00:00+05:30")).toContain("fixed slots");
    expect(validateFixedTimetableSlot("2030-02-03T06:00:00+05:30","2030-02-03T07:00:00+05:30")).toContain("Monday to Saturday");

    // Class 6-12 options include missing grades cleanly
    const partial=timetableClassOptions([{id:"c6",name:"Class 6"},{id:"c10",name:"Class 10"}]);
    expect(partial.map(o=>o.label)).toEqual(["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"]);
    expect(partial[0].value).toBe("c6");
    expect(partial[1].value).toBe("class:Class 7");
  });
  it("allows scheduling timetable entries per class (6-12) without a teaching assignment",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const initial=demoData("2026-11-30");
    const class8=initial.classes.find(c=>c.name==="Class 8")!;
    const class10=initial.classes.find(c=>c.name==="Class 10")!;
    const firstId=crypto.randomUUID();
    const secondId=crypto.randomUUID();

    const afterOne=applyDemo(initial,{
      operation:"save",
      module:"timetable",
      id:firstId,
      create:true,
      values:{
        title:"Class 8 Evening Batch",
        class_id:class8.id,
        staff_assignment_id:null,
        starts_at:"2030-02-04T18:00:00+05:30",
        ends_at:"2030-02-04T19:00:00+05:30",
        status:"scheduled",
      },
    },"Admin");

    const afterTwo=applyDemo(afterOne,{
      operation:"save",
      module:"timetable",
      id:secondId,
      create:true,
      values:{
        title:"Class 10 Late Evening Batch",
        class_id:class10.id,
        staff_assignment_id:null,
        starts_at:"2030-02-04T19:00:00+05:30",
        ends_at:"2030-02-04T21:00:00+05:30",
        status:"scheduled",
      },
    },"Admin");

    expect(afterTwo.timetable_entries.some(t=>t.id===firstId&&t.class_id===class8.id&&t.staff_assignment_id===null)).toBe(true);
    expect(afterTwo.timetable_entries.some(t=>t.id===secondId&&t.class_id===class10.id&&t.staff_assignment_id===null)).toBe(true);
    expect(scope(afterTwo,{classId:class8.id}).scheduled.some(t=>t.id===firstId)).toBe(true);
    expect(scope(afterTwo,{classId:class8.id}).scheduled.some(t=>t.id===secondId)).toBe(false);
    expect(scope(afterTwo,{classId:class10.id}).scheduled.some(t=>t.id===secondId)).toBe(true);
  });
  it("scopes teacher timetable visibility to their selected handled subjects and assignments",async()=>{
    const {filterTimetableEntriesForStaff}=await import("../../lib/timetable-slots");
    const base=demoData("2026-11-30");
    const demoTeacherId=base.staff[0].id;
    const physicsTeacherId=base.staff[1].id;
    const otherTeacherAssignment=base.staff_assignments.find(a=>a.staff_id!==physicsTeacherId&&a.staff_id!==demoTeacherId)!;
    const ownAssignment={id:"00000000-0000-4000-8000-000000099701",staff_id:physicsTeacherId,batch_id:base.batches[0].id,subject_id:base.subjects[6].id,active:true};
    const testData={
      ...base,
      staff:base.staff.map((s,idx)=>idx===0?{...s,handled_subjects:"Physics"}:idx===1?{...s,handled_subjects:"Physics"}:idx===2?{...s,handled_subjects:"Science"}:s),
      staff_assignments:[...base.staff_assignments.filter(a=>a.staff_id!==physicsTeacherId&&a.staff_id!==demoTeacherId),ownAssignment],
      timetable_entries:[
        {id:"tt-phys-own",title:"Optics Class 12",class_id:base.classes[6].id,staff_assignment_id:ownAssignment.id,starts_at:"2030-02-04T06:00:00+05:30",ends_at:"2030-02-04T08:00:00+05:30",status:"scheduled"},
        {id:"tt-phys-unassigned",title:"Class 10 Physics",class_id:base.classes[4].id,staff_assignment_id:null,starts_at:"2030-02-04T18:00:00+05:30",ends_at:"2030-02-04T20:00:00+05:30",status:"scheduled"},
        {id:"tt-math-unassigned",title:"Class 10 Mathematics",class_id:base.classes[4].id,staff_assignment_id:null,starts_at:"2030-02-04T19:00:00+05:30",ends_at:"2030-02-04T21:00:00+05:30",status:"scheduled"},
        {id:"tt-other-teacher",title:"Physics Revision",class_id:base.classes[5].id,staff_assignment_id:otherTeacherAssignment.id,starts_at:"2030-02-05T06:00:00+05:30",ends_at:"2030-02-05T08:00:00+05:30",status:"scheduled"},
        {id:"tt-sci",title:"Science Class 7",class_id:base.classes[1].id,staff_assignment_id:null,starts_at:"2030-02-05T18:00:00+05:30",ends_at:"2030-02-05T20:00:00+05:30",status:"scheduled"},
        {id:"tt-social",title:"Social Science Class 7",class_id:base.classes[1].id,staff_assignment_id:null,starts_at:"2030-02-05T19:00:00+05:30",ends_at:"2030-02-05T21:00:00+05:30",status:"scheduled"},
      ],
    };

    const physicsVisible=filterTimetableEntriesForStaff(testData,physicsTeacherId).map(t=>t.id);
    expect(physicsVisible).toEqual(["tt-phys-own","tt-phys-unassigned"]);

    const scienceVisible=filterTimetableEntriesForStaff(testData,base.staff[2].id).map(t=>t.id);
    expect(scienceVisible).toContain("tt-sci");
    expect(scienceVisible).not.toContain("tt-social");
    expect(scienceVisible).not.toContain("tt-phys-unassigned");

    const demoScoped=staffDemo(testData).timetable_entries.map(t=>t.id);
    expect(demoScoped).toContain("tt-phys-unassigned");
    expect(demoScoped).not.toContain("tt-math-unassigned");
    expect(demoScoped).not.toContain("tt-phys-own");
  });
  it("signs and verifies HS256 session JWTs cleanly for Neon auth",async()=>{
    const {signJwt,verifyJwt}=await import("../../lib/auth-jwt");
    const secret="test-neon-auth-secret-32-bytes-minimum";
    const userId="00000000-0000-4000-8000-000000000301";
    const token=await signJwt({sub:userId,email:"teacher@example.test",role:"authenticated"},secret,300);

    const verified=await verifyJwt(token,secret);
    expect(verified?.sub).toBe(userId);
    expect(verified?.email).toBe("teacher@example.test");
    expect(await verifyJwt(token,"wrong-secret")).toBeNull();

    const expired=await signJwt({sub:userId,email:"teacher@example.test"},secret,-10);
    expect(await verifyJwt(expired,secret)).toBeNull();
    expect((await verifyJwt(expired,secret,{allowExpired:true}))?.sub).toBe(userId);
  });
  it("parses and validates individual Class 11 & 12 student subjects cleanly",async()=>{
    const {parseStudentSubjects}=await import("../../lib/catalog");
    expect(parseStudentSubjects("Physics, Chemistry, Mathematics, Computer Science")).toEqual([
      "Physics",
      "Chemistry",
      "Mathematics",
      "Computer Science",
    ]);
    expect(parseStudentSubjects("Physics, Chemistry, Mathematics, Computer Science (PCMC)")).toEqual([
      "Physics",
      "Chemistry",
      "Mathematics",
      "Computer Science",
    ]);
    expect(parseStudentSubjects("Common (All Subjects)")).toEqual([]);

    const sample=demoData("2026-11-30");
    const class12=sample.classes.find(c=>c.name==="Class 12")!;
    const batch12=sample.batches.find(b=>b.class_id===class12.id)!;
    const valid=fieldsFor(modules.students.fields!).safeParse({
      name:"Meera Krishnan",
      admission_number:"SCM-1901",
      class_id:class12.id,
      batch_id:batch12.id,
      stream:"Physics, Chemistry, Mathematics, Computer Science",
      academic_status:"enrolled",
      active:true,
    });
    expect(valid.success).toBe(true);
  });
  it("resolves and syncs staff subject assignments from both handled_subjects and teaching-assignments",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const {staffDemo}=await import("../../lib/demo");
    const {resolveStaffSubjectScope}=await import("../../lib/staff-subjects");

    const sample=demoData("2026-11-30");
    const targetStaff=sample.staff[0]!;
    const batch=sample.batches[0]!;
    const newSubject={id:crypto.randomUUID(),name:"Astrophysics",description:"Astrophysics elective"};
    const withSubject={...sample,subjects:[...sample.subjects,newSubject]};

    // 1. Assigning via teaching-assignments reflects in staff.handled_subjects and staff scope
    const afterAsgn=applyDemo(withSubject,{
      operation:"save",
      module:"teaching-assignments",
      id:crypto.randomUUID(),
      create:true,
      values:{staff_id:targetStaff.id,batch_id:batch.id,subject_id:newSubject.id,active:true},
    },"Admin");
    const updatedStaff=afterAsgn.staff.find(s=>s.id===targetStaff.id)!;
    expect(String(updatedStaff.handled_subjects)).toContain("Astrophysics");
    const scopeAfterAsgn=resolveStaffSubjectScope(afterAsgn,targetStaff.id);
    expect(scopeAfterAsgn.handledSubjects.some(s=>s.name==="Astrophysics")).toBe(true);

    // 2. Assigning a custom handled_subjects entry on staff adds it to subjects and staffDemo visibility
    const afterStaffSave=applyDemo(afterAsgn,{
      operation:"save",
      module:"staff",
      id:targetStaff.id,
      create:false,
      values:{
        name:targetStaff.name,
        email:targetStaff.email,
        handled_subjects:"Robotics, Astrophysics",
        employment_status:"employed",
        email_consent:Boolean(targetStaff.email_consent),
        whatsapp_consent:Boolean(targetStaff.whatsapp_consent),
        active:true,
      },
    },"Admin");
    expect(afterStaffSave.subjects.some(s=>s.name==="Robotics")).toBe(true);
    const scopedStaffDemo=staffDemo(afterStaffSave);
    expect(scopedStaffDemo.subjects.some(s=>s.name==="Robotics")).toBe(true);
    const demoScope=resolveStaffSubjectScope(scopedStaffDemo,targetStaff.id);
    expect(demoScope.handledSubjects.some(s=>s.name==="Robotics")).toBe(true);
    expect(demoScope.handledSubjects.some(s=>s.name==="Astrophysics")).toBe(true);

    // 3. Creating an assignment for a batch with no existing staff_assignments auto-provisions one
    const unassignedBatch=sample.batches.find(b=>!afterStaffSave.staff_assignments.some(a=>a.batch_id===b.id))??{
      id:crypto.randomUUID(),
      name:"Batch Z",
      class_id:sample.classes[0]!.id,
      academic_year_id:sample.academic_years[0]!.id,
    };
    const withEmptyBatch=afterStaffSave.batches.some(b=>b.id===unassignedBatch.id)
      ? afterStaffSave
      : {...afterStaffSave,batches:[...afterStaffSave.batches,unassignedBatch]};
    const assignmentId=crypto.randomUUID();
    const afterWorkSave=applyDemo(withEmptyBatch,{
      operation:"save",
      module:"assignments",
      id:assignmentId,
      create:true,
      values:{
        title:"Optics Worksheet",
        staff_assignment_id:null,
        batch_id:unassignedBatch.id,
        subject_id:"name:Robotics",
        staff_id:targetStaff.id,
        assigned_on:"2026-11-30",
        due_on:"2026-12-07",
        max_marks:25,
        description:"[Written Assignment] Complete problems 1-10",
        instructions:JSON.stringify({kind:"written_assignment",batch_id:unassignedBatch.id}),
      },
    },"Admin");
    const savedWork=afterWorkSave.assignments.find(a=>a.id===assignmentId);
    expect(savedWork?.staff_assignment_id).toBeTruthy();
    expect(afterWorkSave.staff_assignments.some(a=>a.id===savedWork?.staff_assignment_id&&a.batch_id===unassignedBatch.id&&a.staff_id===targetStaff.id)).toBe(true);
  });
  it("tracks subtopic In Progress vs Completed, derives topic/chapter completion, and hides completed items next day unless edited",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const {deriveChapterStatus,deriveTopicStatus,resolveBatchSubjectPriorProgress}=await import("../../lib/syllabus-attendance");

    const base=demoData("2026-11-30");
    const physicsSub=base.subjects.find(s=>s.name==="Physics")!;
    const class11=base.classes.find(c=>c.name==="Class 11")!;
    const batch11=base.batches.find(b=>b.class_id===class11.id)!;
    const teacher=base.staff[0]!;
    const asgnId=crypto.randomUUID();
    const setup:typeof base={
      ...base,
      staff_assignments:[
        ...base.staff_assignments.filter(a=>!(a.batch_id===batch11.id&&a.subject_id===physicsSub.id)),
        {id:asgnId,staff_id:teacher.id,batch_id:batch11.id,subject_id:physicsSub.id,active:true},
      ],
      class_sessions:base.class_sessions.filter(s=>s.staff_assignment_id!==asgnId),
      topic_progress:base.topic_progress.filter(p=>p.staff_assignment_id!==asgnId),
    };

    const syllabus=setup.syllabi.find(s=>s.class_id===class11.id&&s.subject_id===physicsSub.id)!;
    const chapter=setup.chapters.find(c=>c.syllabus_id===syllabus.id&&c.position===1)!;
    const chTopics=setup.topics.filter(t=>t.chapter_id===chapter.id);
    const firstTopic=chTopics[0]!;
    const secondTopic=chTopics[1]!;
    const topic1Subs=setup.subtopics.filter(st=>st.topic_id===firstTopic.id);
    const topic2Subs=setup.subtopics.filter(st=>st.topic_id===secondTopic.id);
    expect(topic1Subs.length).toBeGreaterThanOrEqual(2);
    const studentRoster=setup.students.filter(s=>s.batch_id===batch11.id).map(s=>({student_id:s.id,status:"present" as const}));

    // Day 1: Subtopic 1 completed, Subtopic 2 marked In Progress
    const day1Req=crypto.randomUUID();
    const afterDay1=applyDemo(setup,{
      operation:"session",
      session:{request_id:day1Req,staff_assignment_id:asgnId,batch_id:batch11.id,subject_id:physicsSub.id,date:"2026-12-01",duration_minutes:45,status:"completed"},
      topics:[],
      subtopics:[topic1Subs[0].id],
      in_progress_subtopics:[topic1Subs[1].id],
      roster:studentRoster,
    },"Priya Sharma");

    const day1Prog=afterDay1.topic_progress.find(p=>p.staff_assignment_id===asgnId&&p.topic_id===firstTopic.id&&!p.subtopic_id);
    expect(day1Prog?.status).toBe("in_progress");

    // Next day snapshot hides Subtopic 1 (completed) but keeps Subtopic 2 (in_progress) & Topic 1 visible
    const beforeDay2=resolveBatchSubjectPriorProgress(afterDay1,batch11.id,physicsSub.id,null);
    expect(beforeDay2.completedSubtopicIds.has(topic1Subs[0].id)).toBe(true);
    expect(beforeDay2.inProgressSubtopicIds.has(topic1Subs[1].id)).toBe(true);
    expect(beforeDay2.completedTopicIds.has(firstTopic.id)).toBe(false);

    // Day 2: Complete Subtopic 2 -> Topic 1 automatically completes (100%)
    const afterDay2=applyDemo(afterDay1,{
      operation:"session",
      session:{request_id:crypto.randomUUID(),staff_assignment_id:asgnId,batch_id:batch11.id,subject_id:physicsSub.id,date:"2026-12-02",duration_minutes:45,status:"completed"},
      topics:[],
      subtopics:[topic1Subs[1].id],
      in_progress_subtopics:[],
      roster:studentRoster,
    },"Priya Sharma");

    const day2Prog=afterDay2.topic_progress.find(p=>p.staff_assignment_id===asgnId&&p.topic_id===firstTopic.id&&!p.subtopic_id);
    expect(day2Prog?.status).toBe("completed");
    expect(day2Prog?.completion).toBe(100);

    const beforeDay3=resolveBatchSubjectPriorProgress(afterDay2,batch11.id,physicsSub.id,null);
    expect(beforeDay3.completedTopicIds.has(firstTopic.id)).toBe(true);
    // Chapter is still in progress until Topic 2 is also completed
    const chMap:Record<string,typeof setup.subtopics>={[firstTopic.id]:topic1Subs,[secondTopic.id]:topic2Subs};
    expect(deriveChapterStatus(chTopics,chMap,beforeDay3.completedSubtopicIds,beforeDay3.inProgressSubtopicIds,beforeDay3.completedTopicIds).status).toBe("in_progress");

    // Complete all remaining topics in Chapter 1 -> Chapter shows Completed
    const afterAllChapter=applyDemo(afterDay2,{
      operation:"session",
      session:{request_id:crypto.randomUUID(),staff_assignment_id:asgnId,batch_id:batch11.id,subject_id:physicsSub.id,date:"2026-12-03",duration_minutes:45,status:"completed"},
      topics:[],
      subtopics:chTopics.slice(1).flatMap(t=>setup.subtopics.filter(st=>st.topic_id===t.id).map(st=>st.id)),
      in_progress_subtopics:[],
      roster:studentRoster,
    },"Priya Sharma");
    const afterChapterProg=resolveBatchSubjectPriorProgress(afterAllChapter,batch11.id,physicsSub.id,null);
    expect(deriveChapterStatus(chTopics,chMap,afterChapterProg.completedSubtopicIds,afterChapterProg.inProgressSubtopicIds,afterChapterProg.completedTopicIds).status).toBe("completed");

    // Editing Day 1 and switching Subtopic 1 back to In Progress reopens Subtopic 1 & Topic 1
    const editedDay1=applyDemo(afterAllChapter,{
      operation:"session",
      session:{request_id:day1Req,staff_assignment_id:asgnId,batch_id:batch11.id,subject_id:physicsSub.id,date:"2026-12-01",duration_minutes:45,status:"completed"},
      topics:[],
      subtopics:[],
      in_progress_subtopics:[topic1Subs[0].id,topic1Subs[1].id],
      roster:studentRoster,
    },"Priya Sharma");
    const afterEditSnap=resolveBatchSubjectPriorProgress(editedDay1,batch11.id,physicsSub.id,null);
    expect(afterEditSnap.completedSubtopicIds.has(topic1Subs[0].id)).toBe(false);
    expect(afterEditSnap.inProgressSubtopicIds.has(topic1Subs[0].id)).toBe(true);
    expect(deriveTopicStatus(firstTopic.id,topic1Subs,afterEditSnap.completedSubtopicIds,afterEditSnap.inProgressSubtopicIds,afterEditSnap.completedTopicIds)).toBe("in_progress");
  });
  it("builds day-wise, week-wise, and month-wise syllabus tracker views with class/batch/staff/subject filters",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const {buildSyllabusTrackerData,trackerDateRange}=await import("../../lib/syllabus-tracker");

    expect(validRoute("admin","syllabus-tracker")).toBe(true);
    expect(validRoute("staff","syllabus-tracker")).toBe(false);
    expect(trackerDateRange("week","2026-12-09","UTC")).toMatchObject({from:"2026-12-07",to:"2026-12-13"});
    expect(trackerDateRange("month","2026-12-09","UTC")).toMatchObject({from:"2026-12-01",to:"2026-12-31"});

    const base=demoData("2026-12-08");
    const physicsSub=base.subjects.find(s=>s.name==="Physics")!;
    const class11=base.classes.find(c=>c.name==="Class 11")!;
    const batch11=base.batches.find(b=>b.class_id===class11.id)!;
    const teacher=base.staff[0]!;
    const asgnId=crypto.randomUUID();
    const setup:typeof base={
      ...base,
      staff_assignments:[
        ...base.staff_assignments.filter(a=>!(a.batch_id===batch11.id&&a.subject_id===physicsSub.id)),
        {id:asgnId,staff_id:teacher.id,batch_id:batch11.id,subject_id:physicsSub.id,active:true},
      ],
    };
    const syllabus=setup.syllabi.find(s=>s.class_id===class11.id&&s.subject_id===physicsSub.id)!;
    const chapter=setup.chapters.find(c=>c.syllabus_id===syllabus.id&&c.position===1)!;
    const topic=setup.topics.find(t=>t.chapter_id===chapter.id)!;
    const subs=setup.subtopics.filter(st=>st.topic_id===topic.id);
    const roster=setup.students.filter(s=>s.batch_id===batch11.id).map(s=>({student_id:s.id,status:"present" as const}));

    const updated=applyDemo(setup,{
      operation:"session",
      session:{request_id:crypto.randomUUID(),staff_assignment_id:asgnId,batch_id:batch11.id,subject_id:physicsSub.id,date:"2026-12-09",duration_minutes:45,status:"completed",notes:"Covered part 1"},
      topics:[],
      subtopics:[subs[0].id],
      in_progress_subtopics:subs[1]?[subs[1].id]:[],
      roster,
    },String(teacher.name));

    const dayView=buildSyllabusTrackerData(updated,{
      period:"day",
      anchorDate:"2026-12-09",
      classId:class11.id,
      batchId:batch11.id,
      staffId:teacher.id,
      subjectId:physicsSub.id,
    });
    expect(dayView.entries).toHaveLength(1);
    expect(dayView.entries[0]?.completedSubtopics.length).toBeGreaterThanOrEqual(1);
    if(subs[1])expect(dayView.entries[0]?.inProgressSubtopics.length).toBe(1);
    expect(dayView.summaries[0]?.sessionsInPeriod).toBe(1);

    const otherWeekView=buildSyllabusTrackerData(updated,{
      period:"week",
      anchorDate:"2026-12-20",
      classId:class11.id,
      batchId:batch11.id,
      staffId:teacher.id,
      subjectId:physicsSub.id,
    });
    expect(otherWeekView.entries).toHaveLength(0);

    const monthView=buildSyllabusTrackerData(updated,{
      period:"month",
      anchorDate:"2026-12-20",
      classId:class11.id,
      batchId:batch11.id,
      staffId:teacher.id,
      subjectId:physicsSub.id,
    });
    expect(monthView.entries).toHaveLength(1);
    expect(monthView.dayGroups).toHaveLength(1);
  });
  it("saves standalone staff student observation notes and reflects them in student performance reports",async()=>{
    const {applyDemo}=await import("../../lib/demo-command");
    const {staffDemo}=await import("../../lib/demo");
    const {makeReport}=await import("../../lib/report");

    const base=demoData("2026-12-06");
    const teacher=base.staff[0]!;
    const teacherAsgn=base.staff_assignments.find(a=>a.staff_id===teacher.id)!;
    const student=base.students.find(s=>s.batch_id===teacherAsgn.batch_id)!;
    const obsId=crypto.randomUUID();
    const noteText="Strong problem solver; practice ray diagrams daily.";

    const saved=applyDemo(base,{
      operation:"save",
      module:"student-observations",
      id:obsId,
      create:true,
      values:{
        student_id:student.id,
        staff_id:teacher.id,
        subject_id:teacherAsgn.subject_id,
        observed_on:"2026-12-06",
        attentiveness:"highly_attentive",
        participation:"active",
        understanding:"demonstrated_understanding",
        completed_classwork:true,
        needs_support:false,
        follow_up:true,
        remarks:noteText,
      },
    },String(teacher.name));

    const staffScoped=staffDemo(saved);
    expect(staffScoped.student_observations.some(o=>o.id===obsId&&o.remarks===noteText)).toBe(true);

    const report=makeReport(staffScoped,{type:"student",personId:student.id,from:"2026-12-01",to:"2026-12-31"});
    const obsSection=report.sections.find(s=>s.title==="Teacher observations");
    expect(obsSection?.rows.some(r=>r.some(cell=>cell.includes(noteText)))).toBe(true);
    expect(obsSection?.rows.some(r=>r.some(cell=>cell.includes("Follow-up")))).toBe(true);
  });

  it("scopes staff mark uploads by subject and reflects all subjects in admin student reports",()=>{
    expect(validRoute("staff","upload-marks")).toBe(true);

    const base=demoData("2026-12-06");
    const physicsSub=base.subjects.find(s=>String(s.name).toLowerCase()==="physics")!;
    const mathSub=base.subjects.find(s=>String(s.name).toLowerCase()==="mathematics")!;
    expect(physicsSub).toBeTruthy();
    expect(mathSub).toBeTruthy();

    const batch=base.batches[0];
    const student=base.students.find(s=>s.batch_id===batch.id)!;

    // Create two distinct subject teachers: Physics-only and Maths-only
    const physicsStaffId=crypto.randomUUID();
    const mathStaffId=crypto.randomUUID();
    const physicsAsgnId=crypto.randomUUID();
    const mathAsgnId=crypto.randomUUID();

    const setup={
      ...base,
      staff:[
        ...base.staff,
        {id:physicsStaffId,name:"Dr. Physics Mentor",handled_subjects:"Physics",active:true},
        {id:mathStaffId,name:"Prof. Maths Mentor",handled_subjects:"Mathematics",active:true},
      ],
      staff_assignments:[
        ...base.staff_assignments,
        {id:physicsAsgnId,staff_id:physicsStaffId,batch_id:batch.id,subject_id:physicsSub.id,active:true},
        {id:mathAsgnId,staff_id:mathStaffId,batch_id:batch.id,subject_id:mathSub.id,active:true},
      ],
    };

    const physicsScope=resolveStaffSubjectScope(setup,physicsStaffId);
    const mathScope=resolveStaffSubjectScope(setup,mathStaffId);
    expect(physicsScope.handledSubjects.map(s=>s.id)).toEqual([physicsSub.id]);
    expect(mathScope.handledSubjects.map(s=>s.id)).toEqual([mathSub.id]);

    // Physics teacher creates a Physics test and uploads student marks
    const physicsTestId=crypto.randomUUID();
    let state=applyDemo(setup,{
      operation:"save",
      module:"assessments",
      id:physicsTestId,
      create:true,
      values:{
        title:"Optics Unit Test",
        staff_assignment_id:physicsAsgnId,
        batch_id:batch.id,
        subject_id:physicsSub.id,
        staff_id:physicsStaffId,
        assessment_type:"unit_test",
        assessment_on:"2026-12-05",
        max_marks:50,
        pass_marks:18,
      },
    },"Dr. Physics Mentor");

    state=applyDemo(state,{
      operation:"roster",
      kind:"marks",
      parent:physicsTestId,
      draft:false,
      rows:[{student_id:student.id,status:"evaluated",marks:46,feedback:"Strong numericals",question_marks:{}}],
    },"Dr. Physics Mentor");

    // Physics teacher grades a class session assignment
    const physicsAssignId=crypto.randomUUID();
    state=applyDemo(state,{
      operation:"save",
      module:"assignments",
      id:physicsAssignId,
      create:true,
      values:{
        title:"Ray Diagram Practice",
        staff_assignment_id:physicsAsgnId,
        assigned_on:"2026-12-04",
        due_on:"2026-12-06",
        max_marks:20,
      },
    },"Dr. Physics Mentor");

    state=applyDemo(state,{
      operation:"roster",
      kind:"assignments",
      parent:physicsAssignId,
      draft:false,
      rows:[{student_id:student.id,status:"evaluated",marks:18,feedback:"Clean diagrams"}],
    },"Dr. Physics Mentor");

    // Maths teacher creates a Mathematics test and uploads student marks for the same student
    const mathTestId=crypto.randomUUID();
    state=applyDemo(state,{
      operation:"save",
      module:"assessments",
      id:mathTestId,
      create:true,
      values:{
        title:"Calculus Quiz",
        staff_assignment_id:mathAsgnId,
        batch_id:batch.id,
        subject_id:mathSub.id,
        staff_id:mathStaffId,
        assessment_type:"quiz",
        assessment_on:"2026-12-05",
        max_marks:40,
        pass_marks:14,
      },
    },"Prof. Maths Mentor");

    state=applyDemo(state,{
      operation:"roster",
      kind:"marks",
      parent:mathTestId,
      draft:false,
      rows:[{student_id:student.id,status:"evaluated",marks:36,feedback:"Accurate steps",question_marks:{}}],
    },"Prof. Maths Mentor");

    // Admin views the student's consolidated report across every attended subject
    const adminReport=makeReport(state,{type:"student",personId:student.id,from:"2026-12-01",to:"2026-12-31"});
    const assessmentRows=adminReport.sections.find(s=>s.title==="Assessment results")?.rows??[];
    const assignmentRows=adminReport.sections.find(s=>s.title==="Assignment tracking")?.rows??[];

    expect(assessmentRows.some(r=>r.includes("Optics Unit Test")&&r.some(c=>c.includes("46 / 50")))).toBe(true);
    expect(assessmentRows.some(r=>r.includes("Calculus Quiz")&&r.some(c=>c.includes("36 / 40")))).toBe(true);
    expect(assignmentRows.some(r=>r.includes("Ray Diagram Practice")&&r.some(c=>c.includes("18 / 20")))).toBe(true);
    expect(adminReport.subjectScores?.some(s=>s.subject==="Physics"&&s.score>0)).toBe(true);
    expect(adminReport.subjectScores?.some(s=>s.subject==="Mathematics"&&s.score>0)).toBe(true);
  });
});
