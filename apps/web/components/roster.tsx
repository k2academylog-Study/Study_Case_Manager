"use client";
import { useEffect, useMemo, useState } from "react";
import { Check, ClipboardCheck, Clock, Search, Upload, X } from "lucide-react";
import { label, list, rowName, type Data, type Item } from "@/lib/catalog";
import { attendanceStatuses, attentiveness, participation, scoreStatuses, understanding, workStatuses } from "@/lib/command";
import { dateKey } from "@/lib/metrics";
import { readSpreadsheet } from "@/lib/spreadsheet";
import { localTime, Modal, RecordTable, type RunCommand } from "./records";
import { Empty, Notice, PageHeading } from "./ui";
import { RecordFile } from "./record-file";

export function eligibleRoster(data:Data,assignmentOrBatchId:unknown,day?:string){
  if (!assignmentOrBatchId) return [];
  const asgn=list(data,"staff_assignments").find(r=>r.id===assignmentOrBatchId);
  const batch=asgn ? asgn.batch_id : assignmentOrBatchId;
  const eligible=new Set(list(data,"student_enrollments").filter(r=>r.batch_id===batch&&(!day||String(r.starts_on)<=day)&&(!r.ends_on||!day||String(r.ends_on)>=day)).map(r=>r.student_id));
  return list(data,"students").filter(row=>row.active!==false&&(row.batch_id===batch||eligible.has(row.id))).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
}
function KindSelect({value,onChange,options,name,blank="Select"}:{value?:string;onChange:(value:string)=>void;options:readonly string[];name:string;blank?:string}){
  return <select aria-label={name} value={value??""} onChange={e=>onChange(e.target.value)}><option value="">{blank}</option>{options.map(v=><option value={v} key={v}>{label(v)}</option>)}</select>;
}
export function AttendanceEditor({data,entry,run,close}:{data:Data;entry?:Item;run:RunCommand;close:()=>void}){
  const timezone=String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata");
  const todaysDate=dateKey(new Date(),timezone);

  const initialAssignmentId=String(entry?.staff_assignment_id??"");
  const initialAssignment=list(data,"staff_assignments").find(a=>a.id===initialAssignmentId);
  const initialBatchId=String(entry?.batch_id??initialAssignment?.batch_id??"");
  const initialBatch=list(data,"batches").find(b=>b.id===initialBatchId);
  const initialClassId=String(initialBatch?.class_id??list(data,"classes")[0]?.id??"");
  const initialSubjectId=String(initialAssignment?.subject_id??list(data,"subjects")[0]?.id??"");

  const [selectedClass,setSelectedClass]=useState(initialClassId);
  const [selectedBatch,setSelectedBatch]=useState(initialBatchId);
  const [selectedSubject,setSelectedSubject]=useState(initialSubjectId);
  const [day,setDay]=useState(String(entry?.date??todaysDate));
  const [notes,setNotes]=useState(String(entry?.notes??""));
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [query,setQuery]=useState("");
  const [request]=useState(String(entry?.request_id??crypto.randomUUID()));

  const classBatches=list(data,"batches").filter(b=>!selectedClass||b.class_id===selectedClass);

  useEffect(()=>{
    if(selectedClass){
      const valid=classBatches.some(b=>b.id===selectedBatch);
      if(!valid){
        setSelectedBatch(classBatches[0]?.id??"");
      }
    }
  },[selectedClass]);

  const students=useMemo(()=>{
    if(!selectedBatch)return [];
    const allStudents=list(data,"students");
    const enrollments=list(data,"student_enrollments");
    const enrolledIds=new Set(
      enrollments
        .filter(e=>e.batch_id===selectedBatch&&(!day||String(e.starts_on)<=day)&&(!e.ends_on||!day||String(e.ends_on)>=day))
        .map(e=>e.student_id)
    );
    return allStudents
      .filter(s=>s.active!==false&&(s.batch_id===selectedBatch||enrolledIds.has(s.id)))
      .sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  },[data,selectedBatch,day]);

  const [roster,setRoster]=useState<Record<string,{status?:string;remarks?:string}>>(()=>{
    const rows:Record<string,{status?:string;remarks?:string}>={};
    if(entry?.id){
      for(const rec of list(data,"attendance_records").filter(r=>r.session_id===entry.id)){
        rows[String(rec.student_id)]={
          status:String(rec.status),
          remarks:String(rec.remarks??"")
        };
      }
    }
    return rows;
  });

  const presentCount=students.filter(s=>roster[s.id]?.status==="present").length;
  const absentCount=students.filter(s=>roster[s.id]?.status==="absent").length;
  const lateCount=students.filter(s=>roster[s.id]?.status==="late").length;
  const unmarkedCount=students.filter(s=>!roster[s.id]?.status).length;

  const markAllPresent=()=>{
    setRoster(prev=>{
      const next={...prev};
      for(const s of students){
        next[s.id]={...next[s.id],status:"present"};
      }
      return next;
    });
  };

  const setStudentStatus=(studentId:string,status:"present"|"absent"|"late")=>{
    setRoster(prev=>({
      ...prev,
      [studentId]:{
        ...prev[studentId],
        status
      }
    }));
  };

  const setStudentRemarks=(studentId:string,remarks:string)=>{
    setRoster(prev=>({
      ...prev,
      [studentId]:{
        ...prev[studentId],
        remarks
      }
    }));
  };

  async function submit(){
    setNotice("");
    if(!selectedBatch){
      setNotice("Please select a batch.");
      return;
    }
    if(students.length===0){
      setNotice("No students found in this batch to mark attendance.");
      return;
    }
    if(unmarkedCount>0){
      setNotice(`Please mark attendance for all ${students.length} students (${unmarkedCount} remaining). Click "Mark all present" if all attended.`);
      return;
    }

    setBusy(true);
    try{
      const assignment=list(data,"staff_assignments").find(
        a=>a.batch_id===selectedBatch&&(!selectedSubject||a.subject_id===selectedSubject)
      );

      await run({
        operation:"session",
        session:{
          request_id:request,
          staff_assignment_id:assignment?.id??null,
          batch_id:selectedBatch,
          subject_id:selectedSubject||null,
          date:day,
          duration_minutes:45,
          status:"completed",
          notes:notes||null
        },
        topics:[],
        subtopics:[],
        roster:students.map(s=>({
          student_id:s.id,
          status:(roster[s.id]?.status??"present") as any,
          remarks:roster[s.id]?.remarks||null
        }))
      });
      close();
    }catch(err){
      setNotice((err as Error).message);
    }finally{
      setBusy(false);
    }
  }

  const filteredStudents=query.trim()
    ? students.filter(s=>String(s.name).toLowerCase().includes(query.toLowerCase())||String(s.admission_number??"").toLowerCase().includes(query.toLowerCase()))
    : students;

  return (
    <div className="attendance-editor" style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(160px, 1fr))",gap:12,background:"var(--surface)",padding:14,borderRadius:10,border:"1px solid var(--line)"}}>
        <label style={{display:"flex",flexDirection:"column",gap:5,fontSize:".85rem",fontWeight:600}}>
          Class <span style={{color:"#dc2626"}}>*</span>
          <select value={selectedClass} onChange={e=>setSelectedClass(e.target.value)} style={{height:38,borderRadius:6}}>
            <option value="">Select Class</option>
            {list(data,"classes").map(c=><option key={c.id} value={c.id}>{String(c.name)}</option>)}
          </select>
        </label>

        <label style={{display:"flex",flexDirection:"column",gap:5,fontSize:".85rem",fontWeight:600}}>
          Batch <span style={{color:"#dc2626"}}>*</span>
          <select value={selectedBatch} onChange={e=>setSelectedBatch(e.target.value)} disabled={!selectedClass} style={{height:38,borderRadius:6}}>
            <option value="">{selectedClass?"Select Batch":"Select Class first"}</option>
            {classBatches.map(b=><option key={b.id} value={b.id}>{String(b.name)}</option>)}
          </select>
        </label>

        <label style={{display:"flex",flexDirection:"column",gap:5,fontSize:".85rem",fontWeight:600}}>
          Subject (Optional)
          <select value={selectedSubject} onChange={e=>setSelectedSubject(e.target.value)} style={{height:38,borderRadius:6}}>
            <option value="">All / Common Subject</option>
            {list(data,"subjects").map(s=><option key={s.id} value={s.id}>{String(s.name)}</option>)}
          </select>
        </label>

        <label style={{display:"flex",flexDirection:"column",gap:5,fontSize:".85rem",fontWeight:600}}>
          Date <span style={{color:"#dc2626"}}>*</span>
          <input type="date" value={day} onChange={e=>setDay(e.target.value)} max={todaysDate} style={{height:38,borderRadius:6}}/>
        </label>
      </div>

      {selectedBatch ? (
        students.length>0 ? (
          <div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10,padding:"10px 14px",background:"#f8fafc",border:"1px solid var(--line)",borderRadius:8,marginBottom:12}}>
              <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",fontSize:".85rem"}}>
                <span>Total: <strong>{students.length}</strong></span>
                <span style={{color:"#16a34a",fontWeight:600}}>Present: <strong>{presentCount}</strong></span>
                <span style={{color:"#dc2626",fontWeight:600}}>Absent: <strong>{absentCount}</strong></span>
                <span style={{color:"#d97706",fontWeight:600}}>Late: <strong>{lateCount}</strong></span>
                {unmarkedCount>0&&<span style={{color:"#7c3aed",fontWeight:600}}>Unmarked: <strong>{unmarkedCount}</strong></span>}
              </div>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                {students.length>=6&&<div style={{position:"relative"}}><Search size={14} style={{position:"absolute",left:8,top:"50%",transform:"translateY(-50%)",color:"var(--muted)"}}/><input placeholder="Search student…" value={query} onChange={e=>setQuery(e.target.value)} style={{paddingLeft:26,fontSize:".8rem",height:30,borderRadius:6}}/></div>}
                <button
                  type="button"
                  className="button button-secondary"
                  style={{borderColor:"#16a34a",color:"#16a34a",fontSize:".82rem",padding:"5px 12px",display:"inline-flex",alignItems:"center",gap:6}}
                  onClick={markAllPresent}
                >
                  <Check size={14}/> Mark all present
                </button>
              </div>
            </div>

            <div style={{display:"flex",flexDirection:"column",gap:8,maxHeight:380,overflowY:"auto",paddingRight:4}}>
              {filteredStudents.map((student,idx)=>{
                const currentStatus=roster[student.id]?.status;
                return (
                  <div
                    key={student.id}
                    style={{
                      display:"flex",
                      alignItems:"center",
                      justifyContent:"space-between",
                      flexWrap:"wrap",
                      gap:10,
                      padding:"10px 14px",
                      background:"#fff",
                      border:currentStatus?"1px solid var(--line)":"1px dashed #cbd5e1",
                      borderRadius:8,
                      boxShadow:"0 1px 2px rgba(0,0,0,0.03)"
                    }}
                  >
                    <div style={{minWidth:160}}>
                      <strong style={{fontSize:".92rem",display:"block",color:"var(--foreground)"}}>
                        {idx+1}. {String(student.name)}
                      </strong>
                      <small style={{color:"var(--muted)",fontSize:".78rem"}}>
                        {String(student.admission_number??"")}
                      </small>
                    </div>

                    <div style={{display:"flex",gap:6}}>
                      <button
                        type="button"
                        onClick={()=>setStudentStatus(student.id,"present")}
                        style={{
                          display:"inline-flex",
                          alignItems:"center",
                          gap:5,
                          padding:"6px 14px",
                          borderRadius:6,
                          fontSize:".82rem",
                          fontWeight:600,
                          cursor:"pointer",
                          border:currentStatus==="present"?"1px solid #16a34a":"1px solid #cbd5e1",
                          background:currentStatus==="present"?"#16a34a":"#fff",
                          color:currentStatus==="present"?"#fff":"#15803d",
                          boxShadow:currentStatus==="present"?"0 2px 4px rgba(22,163,74,0.25)":"none",
                          transition:"all 0.15s ease"
                        }}
                      >
                        <Check size={13}/> Present
                      </button>

                      <button
                        type="button"
                        onClick={()=>setStudentStatus(student.id,"absent")}
                        style={{
                          display:"inline-flex",
                          alignItems:"center",
                          gap:5,
                          padding:"6px 14px",
                          borderRadius:6,
                          fontSize:".82rem",
                          fontWeight:600,
                          cursor:"pointer",
                          border:currentStatus==="absent"?"1px solid #dc2626":"1px solid #cbd5e1",
                          background:currentStatus==="absent"?"#dc2626":"#fff",
                          color:currentStatus==="absent"?"#fff":"#b91c1c",
                          boxShadow:currentStatus==="absent"?"0 2px 4px rgba(220,38,38,0.25)":"none",
                          transition:"all 0.15s ease"
                        }}
                      >
                        <X size={13}/> Absent
                      </button>

                      <button
                        type="button"
                        onClick={()=>setStudentStatus(student.id,"late")}
                        style={{
                          display:"inline-flex",
                          alignItems:"center",
                          gap:5,
                          padding:"6px 14px",
                          borderRadius:6,
                          fontSize:".82rem",
                          fontWeight:600,
                          cursor:"pointer",
                          border:currentStatus==="late"?"1px solid #d97706":"1px solid #cbd5e1",
                          background:currentStatus==="late"?"#d97706":"#fff",
                          color:currentStatus==="late"?"#fff":"#b45309",
                          boxShadow:currentStatus==="late"?"0 2px 4px rgba(217,119,6,0.25)":"none",
                          transition:"all 0.15s ease"
                        }}
                      >
                        <Clock size={13}/> Late
                      </button>
                    </div>

                    <div style={{minWidth:140,flex:1,maxWidth:200}}>
                      <input
                        type="text"
                        placeholder="Remarks (optional)"
                        value={roster[student.id]?.remarks??""}
                        onChange={e=>setStudentRemarks(student.id,e.target.value)}
                        style={{width:"100%",fontSize:".8rem",padding:"5px 8px",height:32,borderRadius:6,border:"1px solid var(--line)"}}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{marginTop:12}}>
              <label style={{display:"flex",flexDirection:"column",gap:4,fontSize:".82rem",color:"var(--muted)"}}>
                Session notes / topic taught (optional):
                <input
                  type="text"
                  placeholder="e.g. Chapter 3 Trigonometry revision"
                  value={notes}
                  onChange={e=>setNotes(e.target.value)}
                  style={{height:34,fontSize:".85rem",borderRadius:6,border:"1px solid var(--line)",padding:"0 10px"}}
                />
              </label>
            </div>
          </div>
        ) : (
          <div style={{padding:"30px 20px",textAlign:"center",background:"#fafafa",border:"1px dashed var(--line)",borderRadius:8,color:"var(--muted)"}}>
            <p style={{margin:0,fontWeight:500}}>No students found in this batch.</p>
            <small style={{fontSize:".8rem"}}>Check that students are enrolled in this batch under Students &rarr; Batches.</small>
          </div>
        )
      ) : (
        <div style={{padding:"30px 20px",textAlign:"center",background:"#f8fafc",border:"1px dashed #cbd5e1",borderRadius:8,color:"#64748b"}}>
          <p style={{margin:0,fontWeight:600}}>Select a Class and Batch above to load students</p>
          <small style={{fontSize:".82rem"}}>Any staff member can manually choose any class and batch to mark attendance at any time without a fixed timetable.</small>
        </div>
      )}

      {notice&&<Notice type="error">{notice}</Notice>}

      <div className="form-actions" style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:8}}>
        <button type="button" className="button button-secondary" onClick={close} disabled={busy}>Cancel</button>
        <button
          type="button"
          className="button button-primary"
          onClick={submit}
          disabled={busy||!selectedBatch||students.length===0}
        >
          {busy?"Submitting...":entry?"Save corrections":"Submit Attendance"}
        </button>
      </div>
    </div>
  );
}

type PersonSession={status?:string;remarks?:string;attentiveness?:string;participation?:string;understanding?:string;observation?:string;completed_classwork?:boolean;needs_support?:boolean;follow_up?:boolean};
function SessionEditor({data,entry,run,close}:{data:Data;entry?:Item;run:RunCommand;close:()=>void}){
  const timezone=String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata");
  const todaysDate=dateKey(new Date(),timezone);
  const initialAssignmentId=String(entry?.staff_assignment_id??"");
  const initialAssignment=list(data,"staff_assignments").find(a=>a.id===initialAssignmentId);
  const initialBatchId=String(entry?.batch_id??initialAssignment?.batch_id??"");
  const initialBatch=list(data,"batches").find(b=>b.id===initialBatchId);
  const initialClassId=String(initialBatch?.class_id??list(data,"classes")[0]?.id??"");
  const initialSubjectId=String(initialAssignment?.subject_id??list(data,"subjects")[0]?.id??"");

  const [selectedClass,setSelectedClass]=useState(initialClassId);
  const [selectedBatch,setSelectedBatch]=useState(initialBatchId);
  const [selectedSubject,setSelectedSubject]=useState(initialSubjectId);
  const [day,setDay]=useState(String(entry?.date??todaysDate));
  const [duration,setDuration]=useState(Number(entry?.duration_minutes??list(data,"institution_settings")[0]?.class_minutes??45));
  const [notes,setNotes]=useState(String(entry?.notes??""));
  const [revision,setRevision]=useState(Boolean(entry?.revision));
  const zoned=(v:unknown)=>v?new Intl.DateTimeFormat("sv-SE",{timeZone:timezone,dateStyle:"short",timeStyle:"short",hourCycle:"h23"}).format(new Date(String(v))).replace(" ","T"):"";
  const [start,setStart]=useState(zoned(entry?.actual_start));
  const [end,setEnd]=useState(zoned(entry?.actual_end));
  const [topics,setTopics]=useState(list(data,"session_topics").filter(row=>row.session_id===entry?.id).map(row=>String(row.topic_id)));
  const [subtopics,setSubtopics]=useState(list(data,"session_subtopics").filter(row=>row.session_id===entry?.id).map(row=>String(row.subtopic_id)));
  const [roster,setRoster]=useState<Record<string,PersonSession>>(()=>{
    const rows:Record<string,PersonSession>={};
    for(const observation of list(data,"student_observations").filter(r=>r.session_id===entry?.id)){
      rows[String(observation.student_id)]={...observation,observation:String(observation.remarks??""),remarks:undefined};
    }
    for(const record of list(data,"attendance_records").filter(r=>r.session_id===entry?.id)){
      const id=String(record.student_id);
      rows[id]={...rows[id],status:String(record.status),remarks:String(record.remarks??"")};
    }
    return rows;
  });
  const [request]=useState(String(entry?.request_id??crypto.randomUUID()));
  const [query,setQuery]=useState("");
  const [observe,setObserve]=useState(false);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);

  const classBatches=list(data,"batches").filter(b=>!selectedClass||b.class_id===selectedClass);
  useEffect(()=>{
    if(selectedClass){
      const valid=classBatches.some(b=>b.id===selectedBatch);
      if(!valid)setSelectedBatch(classBatches[0]?.id??"");
    }
  },[selectedClass]);

  const students=eligibleRoster(data,selectedBatch,day);
  const curricula=list(data,"syllabi").filter(s=>s.class_id===selectedClass&&(!selectedSubject||s.subject_id===selectedSubject)).map(s=>s.id);
  const chapters=list(data,"chapters").filter(row=>curricula.includes(String(row.syllabus_id)));
  const chapterIds=new Set(chapters.map(r=>r.id));
  const eligibleTopics=list(data,"topics").filter(r=>chapterIds.has(String(r.chapter_id)));
  const change=(id:string,patch:PersonSession)=>setRoster(value=>({...value,[id]:{...value[id],...patch}}));
  const selectList=(list:string[],key:string)=>list.includes(key)?list.filter(v=>v!==key):[...list,key];

  async function save(status:"draft"|"completed"){
    setNotice("");setBusy(true);
    try{
      if(!selectedBatch||!day||!Number.isInteger(duration)||duration<1||duration>1440)throw new Error("Choose a class, batch, date, and valid duration.");
      if(status==="completed"&&students.some(s=>!roster[s.id]?.status))throw new Error("Mark attendance for every student before submitting.");
      if(Boolean(start)!==Boolean(end))throw new Error("Enter both actual start and end times.");
      const actual_start=start?localTime(start,timezone):null, actual_end=end?localTime(end,timezone):null;
      if(start&&(!actual_start||!actual_end||actual_end<=actual_start))throw new Error("The session must end after it starts.");
      const calculated=actual_start&&actual_end?Math.round((+new Date(actual_end)- +new Date(actual_start))/60000):duration;

      const assignment=list(data,"staff_assignments").find(
        a=>a.batch_id===selectedBatch&&(!selectedSubject||a.subject_id===selectedSubject)
      );

      await run({
        operation:"session",
        session:{
          staff_assignment_id:assignment?.id??null,
          batch_id:selectedBatch,
          subject_id:selectedSubject||null,
          date:day,
          duration_minutes:calculated,
          status,
          notes,
          revision,
          request_id:request,
          actual_start,
          actual_end
        },
        topics,
        subtopics,
        roster:students.map(student=>({student_id:student.id,...roster[student.id]})) as Extract<import("@/lib/command").Command,{operation:"session"}>["roster"]
      });
      close();
    }catch(error){setNotice((error as Error).message);}finally{setBusy(false);}
  }
  return <div className="record-form">
    <div className="form-grid">
      <label>Class<select value={selectedClass} onChange={e=>setSelectedClass(e.target.value)}><option value="">Select Class</option>{list(data,"classes").map(c=><option key={c.id} value={c.id}>{String(c.name)}</option>)}</select></label>
      <label>Batch<select value={selectedBatch} onChange={e=>setSelectedBatch(e.target.value)} disabled={!selectedClass}><option value="">Select Batch</option>{classBatches.map(b=><option key={b.id} value={b.id}>{String(b.name)}</option>)}</select></label>
      <label>Subject<select value={selectedSubject} onChange={e=>setSelectedSubject(e.target.value)}><option value="">All / Common Subject</option>{list(data,"subjects").map(s=><option key={s.id} value={s.id}>{String(s.name)}</option>)}</select></label>
      <label>Session date<input type="date" value={day} disabled={Boolean(entry?.status==="completed")} onChange={e=>setDay(e.target.value)}/></label>
      <label>Teaching minutes<input type="number" min="1" max="1440" value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label>
      <label>Actual start ({timezone})<input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Actual end ({timezone})<input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label>
    </div>
    {selectedBatch&&<div><div className="panel-head"><h2>Syllabus topics (Optional)</h2></div>{chapters.length?chapters.map(chapter=><details key={chapter.id} open><summary>{String(chapter.name)}</summary><div className="roster-picks">{eligibleTopics.filter(topic=>topic.chapter_id===chapter.id).map(topic=><div key={topic.id}><label><input type="checkbox" checked={topics.includes(topic.id)} onChange={()=>setTopics(value=>selectList(value,topic.id))}/>{String(topic.name)}</label>{list(data,"subtopics").filter(sub=>sub.topic_id===topic.id).map(sub=><label key={sub.id}><input type="checkbox" checked={subtopics.includes(sub.id)} onChange={()=>setSubtopics(value=>selectList(value,sub.id))}/>{String(sub.name)}</label>)}</div>)}</div></details>):<p style={{color:"var(--muted)",fontSize:".85rem"}}>No curriculum topics defined for this subject yet.</p>}</div>}
    <label className="checkbox-field"><input type="checkbox" checked={revision} onChange={e=>setRevision(e.target.checked)}/> Revision session</label>
    <label className="stack-field">Teaching notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} maxLength={8000}/></label>
    <div className="panel-head"><div><h2>Attendance roster</h2><p>{students.length} eligible students</p></div><button className="button button-secondary" disabled={!students.length} onClick={()=>setRoster(r=>Object.fromEntries(students.map(s=>[s.id,{...r[s.id],status:"present"}])))}>Mark all present</button></div>
    {!!students.length&&<div className="row-field"><input aria-label="Search roster" placeholder="Search roster…" value={query} onChange={e=>setQuery(e.target.value)}/><label className="checkbox-field"><input type="checkbox" checked={observe} onChange={e=>setObserve(e.target.checked)}/> Show observations</label><KindSelect name="Set attendance for all visible students" blank="Bulk status" options={attendanceStatuses} onChange={v=>{if(v)setRoster(previous=>({...previous,...Object.fromEntries(students.filter(s=>String(s.name).toLowerCase().includes(query.toLowerCase())).map(s=>[s.id,{...previous[s.id],status:v}]))}));}}/></div>}
    {observe&&students.length>0&&<div className="row-field">{([["attentiveness",attentiveness],["participation",participation],["understanding",understanding]] as const).map(([key,options])=><KindSelect key={key} name={"Bulk "+key} blank={"Bulk "+key} options={options} onChange={value=>{
      if(value)setRoster(old=>({...old,...Object.fromEntries(students.filter(student=>String(student.name).toLowerCase().includes(query.toLowerCase())).map(student=>[student.id,{...old[student.id],[key]:value}]))}));
    }}/>)}</div>}
    {!!students.length&&<div className="table-scroll roster-table"><table><thead><tr><th>Student</th><th>Attendance</th><th>Remarks</th>{observe&&<><th>Attentiveness</th><th>Participation</th><th>Understanding</th><th>Classwork</th><th>Support</th><th>Follow-up</th><th>Observation</th></>}</tr></thead><tbody>{students.filter(s=>String(s.name).toLowerCase().includes(query.toLowerCase())).map(s=><tr key={s.id}><td>{String(s.name)}</td>
      <td><KindSelect name={"Attendance for "+s.name} value={roster[s.id]?.status} options={attendanceStatuses} onChange={v=>change(s.id,{status:v||undefined})}/></td>
      <td><input aria-label={"Attendance remarks for "+s.name} value={roster[s.id]?.remarks??""} onChange={e=>change(s.id,{remarks:e.target.value})}/></td>
      {observe&&<>{([["attentiveness",attentiveness],["participation",participation],["understanding",understanding]] as const).map(([key,options])=><td key={key}><KindSelect name={key+" for "+s.name} value={roster[s.id]?.[key]} options={options} blank="Not recorded" onChange={v=>change(s.id,{[key]:v||undefined})}/></td>)}{(["completed_classwork","needs_support","follow_up"] as const).map(key=><td key={key}><input className="checkbox-field" type="checkbox" aria-label={key+" for "+s.name} checked={Boolean(roster[s.id]?.[key])} onChange={e=>change(s.id,{[key]:e.target.checked})}/></td>)}<td><input aria-label={"Observation for "+s.name} value={roster[s.id]?.observation??""} onChange={e=>change(s.id,{observation:e.target.value})}/></td></>}</tr>)}</tbody></table></div>}
    {observe&&<p>Observations reflect what the teacher recorded during the session.</p>}
    {notice&&<Notice type="error">{notice}</Notice>}
    <div className="form-actions"><button className="button button-secondary" onClick={close}>Cancel</button>{entry?.status!=="completed"&&<button className="button button-secondary" disabled={busy} onClick={()=>save("draft")}>Save draft</button>}<button className="button button-primary" disabled={busy} onClick={()=>save("completed")}>{entry?.status==="completed"?"Save corrections":"Submit session"}</button></div>
  </div>;
}
export function SessionsPage({data,attendance,run,create,editable=true}:{data:Data;attendance:boolean;run:RunCommand;create:boolean;editable?:boolean}){
  const [selected,setSelected]=useState<Item|true|null>(create&&editable?true:null);
  const [notice,setNotice]=useState("");
  const entries=list(data,attendance?"attendance_records":"class_sessions").filter(row=>!attendance||list(data,"class_sessions").some(s=>s.id===row.session_id&&s.status==="completed"));
  return <><PageHeading title={attendance?"Attendance":"Class sessions"} detail={attendance?"Select your class and batch manually to mark attendance anytime.":"Record teaching time, syllabus coverage, attendance, and observations."}>{editable&&<button className="button button-primary" onClick={()=>setSelected(true)}><ClipboardCheck size={16}/>{attendance?"Mark attendance":"Record session"}</button>}</PageHeading>
    {notice&&<Notice type="success">{notice}</Notice>}
    <RecordTable data={data} items={entries} columns={attendance?["student_id","session_id","status","remarks"]:["date","staff_assignment_id","duration_minutes","status","notes"]} renderAction={editable?row=><button className="text-link" onClick={()=>setSelected(attendance?list(data,"class_sessions").find(s=>s.id===row.session_id)??null:row)}>{attendance?"Correct attendance":"Open session"}</button>:undefined}/>
    {selected&&<Modal title={selected===true?(attendance?"Mark attendance":"Record class session"):(attendance?"Attendance details":"Class session details")} close={()=>setSelected(null)}>
      {attendance ? (
        <AttendanceEditor data={data} entry={selected===true?undefined:selected} run={run} close={()=>setSelected(null)}/>
      ) : (
        <SessionEditor data={data} entry={selected===true?undefined:selected} run={run} close={()=>setSelected(null)}/>
      )}
    </Modal>}
  </>;
}
export function WorkRoster({kind,parent,data,demo,run,close}:{kind:"marks"|"assignments";parent:Item;data:Data;demo:boolean;run:RunCommand;close:()=>void}){
  const marks=kind==="marks";
  const statuses=marks?scoreStatuses:workStatuses;
  const students=eligibleRoster(data,parent.staff_assignment_id,String(marks?parent.assessment_on:parent.assigned_on));
  const previous=list(data,marks?"assessment_scores":"assignment_submissions").filter(r=>r[marks?"assessment_id":"assignment_id"]===parent.id);
  const questions=marks?list(data,"assessment_questions").filter(row=>row.assessment_id===parent.id).sort((a,b)=>Number(a.question_number)-Number(b.question_number)):[];
  const [showQuestions,setShowQuestions]=useState(false);
  const [questionMarks,setQuestionMarks]=useState<Record<string,Record<string,string>>>(()=>Object.fromEntries(students.map(student=>{
    const score=previous.find(row=>row.student_id===student.id);
    return [student.id,Object.fromEntries(list(data,"assessment_question_scores").filter(row=>row.score_id===score?.id).map(row=>[String(row.question_id),String(row.marks)]))];
  })));
  const [rows,setRows]=useState<Record<string,{status:string;marks:string;feedback:string}>>(()=>Object.fromEntries(students.map(student=>{
    const row=previous.find(record=>record.student_id===student.id);
    return [student.id,{status:String(row?.status??(marks?"not_evaluated":"not_submitted")),marks:String(row?.marks??""),feedback:String(row?.feedback??"")}];
  })));
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  function change(id:string,field:"status"|"marks"|"feedback",value:string){
    setRows(prev=>({...prev,[id]:{...prev[id],[field]:value,...(marks&&field==="status"&&value!=="evaluated"?{marks:""}:{}),...(marks&&field==="marks"&&value?{status:"evaluated"}:{})}}));
  }
  async function save(draft:boolean){
    setBusy(true);setNotice("");
    try{
      const parsed=students.map(student=>{
        const row=rows[student.id], value=row.marks===""?null:Number(row.marks);
        if((marks&&row.status==="evaluated"&&value===null)||(value!==null&&(!Number.isFinite(value)||value<0||value>Number(parent.max_marks))))throw new Error("Check the marks for "+student.name+".");
        const question_marks:Record<string,number|null>={};
        let mapped=0;
        if(marks&&row.status==="evaluated")for(const question of questions){
          const raw=questionMarks[student.id]?.[question.id]??"";
          const score=raw===""?null:Number(raw);
          if(score!==null&&(!Number.isFinite(score)||score<0||score>Number(question.max_marks)))throw new Error("Check question "+question.question_number+" for "+student.name+".");
          if(score!==null)mapped+=score;
          question_marks[question.id]=score;
        }
        if(value!==null&&mapped>value)throw new Error("Mapped question marks exceed the total for "+student.name+".");
        return {...row,marks:value,student_id:student.id,...(marks?{question_marks}:{})};
      });
      await run({operation:"roster",kind,parent:parent.id,draft,rows:parsed});close();
    }catch(error){setNotice((error as Error).message);}finally{setBusy(false);}
  }
  async function importMarks(file?:File){
    if(!file)return;
    setNotice("");
    try{
      const sheet=await readSpreadsheet(file);
      const updates:typeof rows={};
      for(const line of sheet){
        const student=students.find(s=>s.id===line.student_id||s.admission_number===line.admission_number);
        if(!student)throw new Error("A spreadsheet row does not match an eligible admission number.");
        const raw=line.marks?.trim()??"";
        if(raw!==""&&(!Number.isFinite(Number(raw))||Number(raw)<0||Number(raw)>Number(parent.max_marks)))throw new Error("Invalid marks for "+student.name+".");
        const status=line.status|| (raw!==""?"evaluated":"not_evaluated");
        if(!(statuses as readonly string[]).includes(status))throw new Error("Invalid status for "+student.name+".");
        updates[student.id]={status,marks:raw,feedback:line.feedback??""};
      }
      setRows(value=>({...value,...updates}));
    }catch(error){setNotice((error as Error).message);}
  }
  return <Modal title={(marks?"Marks · ":"Submissions · ")+parent.title} close={close}>
    <div className="record-form">
    {!marks&&!demo&&<RecordFile type="assignment" id={parent.id} exists={Boolean(list(data,"assignments").find(row=>row.id===parent.id)?.attachment_path)}/>}
    <p>{parent.max_marks!=null?"Maximum score "+parent.max_marks+". ":""}{students.length} eligible students.</p>
    <div className="row-field">{marks?<label className="button button-secondary upload-label"><Upload size={15}/> Import scores<input aria-label="Import scores" type="file" accept=".csv,.xlsx" onChange={e=>void importMarks(e.target.files?.[0])}/></label>:<KindSelect name="Set all submission statuses" blank="Set all statuses" options={statuses} onChange={value=>{if(value)setRows(old=>Object.fromEntries(Object.entries(old).map(([id,row])=>[id,{...row,status:value}])));}}/>}</div>
    {questions.length>0&&<label className="checkbox-field"><input type="checkbox" checked={showQuestions} onChange={e=>setShowQuestions(e.target.checked)}/> Enter question marks</label>}
    {students.length?<div className="table-scroll roster-table"><table><thead><tr><th>Student</th><th>Status</th><th>Marks</th><th>Feedback</th>{showQuestions&&questions.map(q=><th key={q.id}>Q{String(q.question_number)} / {String(q.max_marks)}</th>)}</tr></thead><tbody>{students.map(s=><tr key={s.id}><td>{String(s.name)}</td><td><KindSelect name={"Status for "+s.name} options={statuses} value={rows[s.id]?.status} onChange={value=>{if(value)change(s.id,"status",value);}}/></td><td><input type="number" aria-label={"Marks for "+s.name} min="0" max={Number(parent.max_marks)} step="any" disabled={!parent.max_marks||rows[s.id].status==="absent"} value={rows[s.id]?.marks??""} onChange={e=>change(s.id,"marks",e.target.value)}/></td><td><input aria-label={"Feedback for "+s.name} value={rows[s.id]?.feedback??""} onChange={e=>change(s.id,"feedback",e.target.value)}/></td>{showQuestions&&questions.map(q=><td key={q.id}><input aria-label={"Question "+q.question_number+" marks for "+s.name} type="number" min="0" max={Number(q.max_marks)} step="any" disabled={rows[s.id].status!=="evaluated"} value={questionMarks[s.id]?.[q.id]??""} onChange={e=>setQuestionMarks(old=>({...old,[s.id]:{...old[s.id],[q.id]:e.target.value}}))}/></td>)}</tr>)}</tbody></table></div>:<Empty title="No eligible students"/>}
    {notice&&<Notice type="error">{notice}</Notice>}
    <div className="form-actions"><button className="button button-secondary" onClick={close}>Close</button>{marks&&!previous.some(row=>row.draft===false)&&<button className="button button-secondary" disabled={busy||!students.length} onClick={()=>save(true)}>Save draft</button>}<button className="button button-primary" disabled={busy||!students.length} onClick={()=>save(false)}>{marks?"Submit final marks":"Save submissions"}</button></div>
    </div>
  </Modal>;
}
