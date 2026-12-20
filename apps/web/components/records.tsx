"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Resolver } from "react-hook-form";
import { ArrowUp, ArrowUpDown, Check, Copy, Download, KeyRound, Plus, Search, Trash2, TrendingUp, Upload, UserRoundPlus, UsersRound, X } from "lucide-react";
import { defaultSubjects, fieldsFor, heading, label, list, modules, parseStudentSubjects, referenceColumns, rowName, teacherSubjectOptions, type Data, type Field, type Item } from "@/lib/catalog";
import type { Command } from "@/lib/command";
import { academicDateTime, dateKey } from "@/lib/metrics";
import { formatAbsenceAlert, getStudentAbsenceAlerts } from "@/lib/attendance-streaks";
import { localTime, nextWorkingYmd, slotsForClass, timetableClassOptions, validateFixedTimetableSlot } from "@/lib/timetable-slots";
import { useScrollLock } from "@/lib/scroll-lock";
import { admissionSequence, prepareStudentImport, studentTemplate } from "@/lib/student-import";
import { downloadCsv, readSpreadsheet } from "@/lib/spreadsheet";
import { parseStandardNumber } from "@/lib/practice-mode";
import { schoolNameSuggestions } from "@/lib/exam-schedule";
import { Empty, Initials, Notice, PageHeading, Status } from "./ui";
import { StaffSubNav } from "./psychologist-admin";
import { Button } from "./ui/button";
import { StudentPromotionModal } from "./student-promotion";
import { EditStudentBatchModal } from "./edit-student-batch";
import { ExamScheduleForm } from "./exam-schedule-form";

export type RunCommand=(command:Command)=>Promise<unknown>;
export function Modal({title,children,close,style}:{title:string;children:ReactNode;close:()=>void;style?:React.CSSProperties}){
  const ref=useRef<HTMLDialogElement>(null);
  useScrollLock(true);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className="modal" aria-label={title} style={style} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current){const r=ref.current?.getBoundingClientRect();if(r&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))close();}}}><div className="panel-head modal-head"><h2>{title}</h2><button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={close}><X size={20}/></button></div><div className="modal-body">{children}</div></dialog>;
}
export function StaffInvite({staff,base,run,entry,autoOpen=false,onClose}:{staff:Item[];base:string;run:RunCommand;entry?:Item;autoOpen?:boolean;onClose?:()=>void}){
  const [open,setOpen]=useState(autoOpen);
  const [selected,setSelected]=useState(entry?.id??"");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [tempPassword,setTempPassword]=useState("");
  const [recipientEmail,setRecipientEmail]=useState("");
  const [recipientName,setRecipientName]=useState("");
  const [copied,setCopied]=useState(false);
  const recipient=entry??staff.find(row=>row.id===selected);
  const eligible=staff.filter(row=>row.active&&row.email);
  const handleClose=()=>{
    setOpen(false);
    setTempPassword("");
    onClose?.();
  };
  async function generate(){
    if(!recipient?.active||!recipient.email||busy)return;
    setBusy(true);setError("");setCopied(false);
    try{
      const response=await run({operation:"invite",id:recipient.id,connectExisting:true}) as {
        temporaryPassword?:string;
        email?:string;
        name?:string;
      } | undefined;
      if(response?.temporaryPassword){
        setTempPassword(response.temporaryPassword);
        setRecipientEmail(response.email || String(recipient.email));
        setRecipientName(response.name || String(recipient.name));
      }else{
        setError("Could not generate credentials. Try again.");
      }
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  return <>
    {!autoOpen&&<button type="button" className="button button-secondary" onClick={()=>{setOpen(true);setError("");setSelected(entry?.id??"");setTempPassword("");setCopied(false);}}><KeyRound size={16}/> Staff login credentials</button>}
    {open&&<Modal title="Staff login credentials" close={handleClose}>
      {tempPassword?<div className="panel-stack">
        <Notice type="success">{"Temporary password generated for " + recipientEmail}</Notice>
        <div style={{background:"var(--surface)",border:"1px solid var(--line)",borderRadius:12,padding:16,display:"grid",gap:12}}>
          <div>
            <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Staff Member</span>
            <strong style={{fontSize:".95rem"}}>{recipientName}</strong>
          </div>
          <div>
            <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Staff Email (Username)</span>
            <strong style={{fontSize:".95rem"}}>{recipientEmail}</strong>
          </div>
          <div>
            <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Temporary Password</span>
            <div style={{display:"flex",gap:8,alignItems:"center",marginTop:5}}>
              <input type="text" readOnly value={tempPassword} style={{fontFamily:"monospace",fontWeight:700,letterSpacing:1,flex:1,padding:"8px 12px",borderRadius:8,border:"1px solid var(--line)",background:"#fff"}} onClick={e=>(e.target as HTMLInputElement).select()}/>
              <button type="button" className="button button-primary" onClick={()=>{navigator.clipboard?.writeText(tempPassword);setCopied(true);setTimeout(()=>setCopied(false),2500);}}>
                {copied?<Check size={16}/>:<Copy size={16}/>} {copied?"Copied!":"Copy"}
              </button>
            </div>
          </div>
        </div>
        <div style={{background:"var(--cobalt-soft)",border:"1px solid var(--cobalt-line)",borderRadius:8,padding:"10px 14px",fontSize:".85rem",color:"var(--cobalt-dark)"}}>
          <strong>First-time login requirement:</strong>
          <p style={{margin:"4px 0 0",color:"var(--cobalt-dark)",fontSize:".82rem"}}>
            When this staff member logs in at <strong>/staff/login</strong> with this temporary password, the system will immediately require them to set their own permanent password before accessing the portal.
          </p>
        </div>
        <div className="form-actions" style={{marginTop:8}}>
          <button type="button" className="button button-secondary" onClick={handleClose}>Done</button>
        </div>
      </div>:
      entry&&(!entry.active||!entry.email)?<><p>Staff credentials require an active staff record with an email address.</p><Link className="button button-secondary" href={base+"/staff/"+entry.id+"/edit"}>Edit staff profile</Link></>:
      !entry&&!eligible.length?<><p>Add an active staff member with an email address to create their login.</p><Link className="button button-primary" href={base+"/staff/add"}>Add staff member</Link></>:
      <div className="panel-stack">
        {!entry&&<label>Staff member<select value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setError("");}}><option value="">Select a staff member</option>{eligible.map(row=><option key={row.id} value={row.id}>{String(row.name)} ({String(row.email)})</option>)}</select></label>}
        {recipient&&<p>Generate a temporary login password for <strong>{String(recipient.name)}</strong> (<code>{String(recipient.email)}</code>)?<br/><small style={{color:"var(--muted)",marginTop:6,display:"block"}}>The staff member can sign in directly at /staff/login using this temporary password and will be prompted to create their own permanent password on first login.</small></p>}
        {error&&<Notice type="error">{error}</Notice>}
        <button type="button" className="button button-primary" disabled={!recipient||busy} onClick={generate}><KeyRound size={16}/> {busy?"Generating…":"Generate temporary password"}</button>
      </div>}
    </Modal>}
  </>;
}
const defaultChoice:Record<string,string>={academic_status:"enrolled",employment_status:"employed",status:"scheduled"};
export function generateAdmissionNumber(data?: Data): string {
  return admissionSequence(data ?? {})();
}
function defaultValues(fields:Field[],entry:Item|undefined,timezone:string,data?:Data,defaults?:Record<string,unknown>,module?:string){
  const defaultDay=nextWorkingYmd(dateKey(new Date(),timezone));
  return Object.fromEntries(fields.map(field=>{
    const preset=defaults?.[field.key];
    const value=entry?.[field.key]??preset;
    if(field.kind==="checkbox")return [field.key,value??["active","enabled"].includes(field.key)];
    if(field.kind==="number")return [field.key,value??(field.required?0:null)];
    if(field.kind==="weekdays")return [field.key,value??[1,2,3,4,5,6]];
    if(field.kind==="date")return [field.key,value??(field.required||field.key==="admission_date"?dateKey(new Date(),timezone):null)];
    if(field.kind==="datetime" && value){
      if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return [field.key,value];
      const local=new Intl.DateTimeFormat("sv-SE",{timeZone:timezone,dateStyle:"short",timeStyle:"short",hourCycle:"h23"}).format(new Date(String(value))).replace(" ","T");
      return [field.key,local];
    }
    if(module==="timetable"&&field.kind==="datetime"&&!value){
      const classId=defaults?.class_id;
      const className=data && list(data,"classes").find(c=>c.id===classId)?.name;
      const slot=slotsForClass(className ?? classId)[0];
      return [field.key,defaultDay+"T"+(field.key==="ends_at"?slot.endTime:slot.startTime)];
    }
    if(field.source==="academic_years" && !value && data){
      const today=dateKey(new Date(),timezone);
      const active=list(data,"academic_years").find(r=>String(r.starts_on)<=today && String(r.ends_on)>=today) ?? list(data,"academic_years")[0];
      if(active)return [field.key,active.id];
    }
    if(field.key==="admission_number" && (!value || value==="") && (!entry || !entry.id)){
      return [field.key, generateAdmissionNumber(data)];
    }
    if(field.key==="class_id" && data){
      const batchIdFromAssignment = module==="timetable" && entry?.staff_assignment_id
        ? list(data,"staff_assignments").find(a=>a.id===entry.staff_assignment_id)?.batch_id
        : null;
      const targetBatchId = entry?.batch_id ?? batchIdFromAssignment;
      const batchClass = entry?.class_id ?? (targetBatchId ? list(data,"batches").find(b=>b.id===targetBatchId)?.class_id : null);
      if(batchClass) return [field.key, batchClass];
      if(module==="timetable") return [field.key, value ?? null];
      return [field.key, value ?? list(data,"classes")[0]?.id ?? null];
    }
    if(field.key==="stream"){
      const parsed=entry?.stream?parseStudentSubjects(entry.stream):[];
      return [field.key, value ?? (parsed.length?parsed.join(", "):entry?.stream ?? "Common (All Subjects)")];
    }
    if(field.key==="handled_subjects"){
      return [field.key, value ?? (entry?.handled_subjects ?? "")];
    }
    return [field.key,value??(field.options?.includes(defaultChoice[field.key])?defaultChoice[field.key]:field.options?.[0])??null];
  }));
}
export { localTime } from "@/lib/timetable-slots";
function importValue(field:Field,value:string|undefined,data:Data){
  if(field.kind==="checkbox")return value?["yes","true","1","active"].includes(value.toLowerCase()):field.key==="active";
  if(!value && field.options)return field.options.includes(defaultChoice[field.key])?defaultChoice[field.key]:field.options[0];
  if(!value && field.key==="admission_date")return dateKey(new Date(),String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata"));
  if(!value)return null;
  if(field.kind==="number")return Number(value);
  if(field.source){
    const source=field.source;
    if(list(data,source).some(row=>row.id===value))return value;
    const matching=list(data,source).filter(row=>rowName(data,source,row.id).toLowerCase()===value.toLowerCase()||String(row[field.labelKey??"name"]??"").toLowerCase()===value.toLowerCase());
    if(matching.length!==1)throw new Error("Use an unambiguous "+field.label+" name or record ID.");
    return matching[0].id;
  }
  return field.options?value.trim().toLowerCase().replaceAll(" ","_"):value.trim();
}
function SubjectMultiPicker({
  fieldLabel,
  hint,
  emptyMessage,
  placeholder,
  selected,
  available,
  onChange,
  error,
  required,
  allowCustom = true,
}: {
  fieldLabel: string;
  hint: string;
  emptyMessage: string;
  placeholder: string;
  selected: string[];
  available: string[];
  onChange: (next: string[]) => void;
  error?: string;
  required?: boolean;
  allowCustom?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const toggle = (sub: string) => {
    const trimmed = sub.trim();
    if (!trimmed) return;
    if (!allowCustom && !available.some(option => option.toLowerCase() === trimmed.toLowerCase())) return;
    const exists = selected.some(s => s.toLowerCase() === trimmed.toLowerCase());
    onChange(
      exists ? selected.filter(s => s.toLowerCase() !== trimmed.toLowerCase()) : [...selected, trimmed]
    );
  };
  const allAvailable = Array.from(new Set(allowCustom ? [...available, ...selected] : available));
  const filterText = filter.trim().toLowerCase();
  const teacherAliases: Record<string, string[]> = {
    Mathematics: ["maths"],
    "Social Science": ["social"],
    "Computer Science": ["computer", "cs"],
  };
  const matchesFilter = (subject: string) =>
    subject.toLowerCase().includes(filterText) ||
    (!allowCustom && (teacherAliases[subject] ?? []).some(alias => alias.includes(filterText)));
  const filtered = filterText
    ? allAvailable.filter(matchesFilter)
    : allAvailable;

  return (
    <div style={{ gridColumn: "1/-1", display: "flex", flexDirection: "column", gap: 8, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 4 }}>
        <span style={{ fontWeight: 600, fontSize: ".92rem", color: "var(--foreground)" }}>
          {fieldLabel}{required && <span aria-hidden="true"> *</span>}{" "}
          <small style={{ fontWeight: 400, color: "var(--muted)" }}>{hint}</small>
        </span>
        <span style={{ fontSize: ".8rem", color: "var(--cobalt-dark)", fontWeight: 600 }}>
          {selected.length} selected
        </span>
      </div>

      {selected.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 10px", background: "var(--cobalt-soft)", border: "1px solid var(--cobalt-line)", borderRadius: 8, alignItems: "center" }}>
          {selected.map(sub => (
            <span key={sub} style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "var(--cobalt)", color: "#fff", padding: "4px 9px", borderRadius: 999, fontSize: ".8rem", fontWeight: 500 }}>
              {sub}
              <button
                type="button"
                onClick={() => onChange(selected.filter(s => s !== sub))}
                title={`Remove ${sub}`}
                style={{ background: "transparent", border: 0, color: "#fff", cursor: "pointer", padding: 0, display: "inline-flex", alignItems: "center" }}
              >
                <X size={13} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => onChange([])}
            style={{ background: "transparent", border: 0, color: "var(--cobalt-dark)", textDecoration: "underline", cursor: "pointer", fontSize: ".75rem", padding: "2px 6px", marginLeft: "auto" }}
          >
            Clear all
          </button>
        </div>
      ) : (
        <div style={{ padding: "8px 12px", background: "#fafafa", border: "1px dashed var(--line)", borderRadius: 8, color: "var(--muted)", fontSize: ".82rem" }}>
          {emptyMessage}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1 }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
          <input
            type="text"
            placeholder={placeholder}
            value={filter}
            onChange={e => setFilter(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") {
                e.preventDefault();
                const match = allAvailable.find(subject =>
                  subject.toLowerCase() === filter.trim().toLowerCase() ||
                  (!allowCustom && (teacherAliases[subject] ?? []).includes(filter.trim().toLowerCase()))
                );
                if (filter.trim() && (allowCustom || match)) {
                  toggle(match ?? filter.trim());
                  setFilter("");
                }
              }
            }}
            style={{ paddingLeft: 30, width: "100%", fontSize: ".85rem", height: 36, borderRadius: 6, border: "1px solid var(--line)" }}
          />
        </div>
        {allowCustom && filter.trim() && !allAvailable.some(s => s.toLowerCase() === filterText) && (
          <button
            type="button"
            className="button button-secondary"
            style={{ padding: "6px 12px", height: 36, fontSize: ".82rem", whiteSpace: "nowrap" }}
            onClick={() => {
              toggle(filter.trim());
              setFilter("");
            }}
          >
            <Plus size={14} /> Add &quot;{filter.trim()}&quot;
          </button>
        )}
      </div>

      <div role="group" aria-label={`${fieldLabel} options`} style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 160, overflowY: "auto", padding: 6, border: "1px solid var(--line)", borderRadius: 8, background: "#fff" }}>
        {filtered.map(sub => {
          const isSelected = selected.some(s => s.toLowerCase() === sub.toLowerCase());
          return (
            <button
              key={sub}
              type="button"
              onClick={() => toggle(sub)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: ".8rem",
                fontWeight: isSelected ? 600 : 400,
                border: isSelected ? "1px solid var(--cobalt)" : "1px solid var(--line)",
                background: isSelected ? "var(--cobalt-tint)" : "#fff",
                color: isSelected ? "var(--cobalt-dark)" : "var(--foreground)",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {isSelected ? <Check size={12} style={{ strokeWidth: 3 }} /> : <Plus size={12} style={{ color: "var(--muted)" }} />}
              {sub}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p style={{ margin: "6px 8px", fontSize: ".82rem", color: "var(--muted)" }}>
            {allowCustom ? "No matching subject. Press Enter or click Add to add this subject." : "No matching subject in the teacher list."}
          </p>
        )}
      </div>

      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

function formatSubjectListCell(value: unknown) {
  if (!value) return "—";
  const items = String(value).split(",").map(s => s.trim()).filter(Boolean);
  if (items.length <= 2) return items.join(", ");
  return (
    <span title={String(value)}>
      {items.slice(0, 2).join(", ")}{" "}
      <span style={{ fontSize: ".75rem", color: "var(--cobalt-dark)", fontWeight: 600 }}>+{items.length - 2} more</span>
    </span>
  );
}

export function RecordForm({module,entry,defaults,data,run,onDone,cancel}:{module:string;entry?:Item;defaults?:Record<string,unknown>;data:Data;run:RunCommand;onDone:()=>void;cancel:()=>void}){
  const spec=modules[module];
  const fields=spec.fields??[];
  const schoolNamesId=useId();
  const schools=useMemo(()=>module==="students"?schoolNameSuggestions(data):[],[data,module]);
  const timezone=String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata");
  const {register,handleSubmit,formState:{errors,isSubmitting},setValue,watch}=useForm<Record<string,unknown>>({
    defaultValues:defaultValues(fields,entry,timezone,data,defaults,module),
    resolver:zodResolver(fieldsFor(fields),undefined,{raw:true}) as Resolver<Record<string,unknown>>,
  });
  const [error,setError]=useState("");
  const [confirmDelete,setConfirmDelete]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [weeks,setWeeks]=useState(1);
  const [optionFilters,setOptionFilters]=useState<Record<string,string>>({});
  const [generatedCredentials,setGeneratedCredentials]=useState<{email:string;password:string;name:string}|null>(null);
  const [copied,setCopied]=useState(false);
  const id=useRef(entry?.id??"");
  const [selectedSubjects,setSelectedSubjects]=useState<string[]>(()=>{
    if(module==="staff"){
      const raw=entry?.handled_subjects;
      if(typeof raw==="string"&&raw.trim()){
        return raw.split(",").map(s=>s.trim()).filter(Boolean);
      }
    }
    return [];
  });
  const [selectedStudentSubjects,setSelectedStudentSubjects]=useState<string[]>(()=>{
    if(module==="students"){
      return parseStudentSubjects(entry?.stream);
    }
    return [];
  });
  const selectedClassId=watch("class_id");
  const selectedClassObj=list(data,"classes").find(c=>c.id===selectedClassId);
  const selectedClassName=String(selectedClassObj?.name??"");
  const timetableClass=selectedClassName || (String(selectedClassId).startsWith("class:") ? selectedClassId : "");
  function adjustTimetableSlot(classId: string) {
    const className=list(data,"classes").find(c=>c.id===classId)?.name ?? (classId.startsWith("class:") ? classId : "");
    const slots=slotsForClass(className);
    const start=String(watch("starts_at")??"");
    const end=String(watch("ends_at")??"");
    const old=slotsForClass().find(s=>s.startTime===start.slice(11,16)&&s.endTime===end.slice(11,16));
    if (!old || slots.includes(old)) return;
    const next=slots.find(s=>(s.startMinutes<720)===(old.startMinutes<720))!;
    setValue("starts_at",start.slice(0,11)+next.startTime);
    setValue("ends_at",start.slice(0,11)+next.endTime);
    setError("");
  }
  const isSenior=(parseStandardNumber(selectedClassName) ?? 0)>=11;
  async function submit(values:Record<string,unknown>){
    setError("");
    try{
      if(!id.current)id.current=crypto.randomUUID();
      if(module==="students"){
        const classObj=list(data,"classes").find(c=>c.id===values.class_id);
        const senior=(parseStandardNumber(classObj?.name) ?? 0)>=11;
        if(!senior){
          values.stream="Common (All Subjects)";
        }else if(selectedStudentSubjects.length===0){
          setError("Please select at least one subject for Class 11/12 (e.g. Physics, Chemistry, Mathematics, Computer Science).");
          return;
        }else{
          values.stream=selectedStudentSubjects.join(", ");
        }
      }
      if(module==="staff"){
        values.handled_subjects = selectedSubjects.length > 0 ? selectedSubjects.join(", ") : null;
      }
      if(module==="timetable"&&values.status!=="cancelled"){
        const slotError=validateFixedTimetableSlot(values.starts_at,values.ends_at,timezone,timetableClass);
        if(slotError){
          setError(slotError);
          return;
        }
      }
      const res=await run({operation:"save",module,id:id.current,values,create:!entry,weeks}) as {temporaryPassword?:string;email?:string;name?:string}|undefined;
      if(module==="staff"&&res?.temporaryPassword){
        setGeneratedCredentials({
          email:res.email || String(values.email),
          password:res.temporaryPassword,
          name:res.name || String(values.name || "Staff Member"),
        });
        return;
      }
      onDone();
    }catch(error){setError((error as Error).message);}
  }
  function choices(field:Field){
    let rows=list(data,field.source??"");
    const assignmentId=watch("staff_assignment_id");
    if(field.source==="staff_assignments"){
      rows=rows.filter(row=>row.active!==false||row.id===entry?.staff_assignment_id);
      if(module==="timetable"){
        const classId=watch("class_id");
        if(typeof classId==="string"&&classId){
          const classBatchIds=new Set(list(data,"batches").filter(b=>b.class_id===classId).map(b=>b.id));
          rows=rows.filter(row=>classBatchIds.has(String(row.batch_id))||row.id===entry?.staff_assignment_id);
        }
      }
    }
    if(field.source==="batches"&&module==="students"){
      const classId=watch("class_id");
      if(classId)rows=rows.filter(row=>row.class_id===classId);
    }
    if(field.source==="topics"&&assignmentId){
      const a=list(data,"staff_assignments").find(row=>row.id===assignmentId);
      const batch=list(data,"batches").find(row=>row.id===a?.batch_id);
      const curricula=list(data,"syllabi").filter(row=>row.class_id===batch?.class_id&&row.academic_year_id===batch?.academic_year_id&&row.subject_id===a?.subject_id).map(row=>row.id);
      const chapters=list(data,"chapters").filter(row=>curricula.includes(String(row.syllabus_id))).map(row=>row.id);
      rows=rows.filter(row=>chapters.includes(String(row.chapter_id)));
    }
    if(field.source==="subtopics"&&watch("topic_id"))rows=rows.filter(row=>row.topic_id===watch("topic_id"));
    const lookup=optionFilters[field.key]?.trim().toLowerCase();
    return lookup ? rows.filter(row=>row.id===watch(field.key)||rowName(data,field.source!,row.id).toLowerCase().includes(lookup)) : rows;
  }
  return <form className="record-form" onSubmit={handleSubmit(submit)} noValidate><div className="form-grid">{fields.map(field=>{
    if(module==="students"&&field.key==="stream"){
      if(!isSenior){
        return <div key="stream-common-info" style={{gridColumn:"1/-1",background:"#f0fdf4",border:"1px solid #bbf7d0",borderRadius:8,padding:"12px 14px",marginTop:4,marginBottom:6}}>
          <div style={{display:"flex",alignItems:"center",gap:8,fontWeight:600,color:"#166534",fontSize:".9rem"}}>
            <Check size={18} style={{color:"#16a34a"}}/>
            <span>Class 6–10 Curriculum: Common Subjects</span>
          </div>
          <p style={{margin:"4px 0 0",color:"#15803d",fontSize:".82rem"}}>
            All subjects are common for Class 6 to 10 (Mathematics, English, Science, Social Science, Language). No individual subject selection required.
          </p>
        </div>;
      }
      const catalogSubjects=list(data,"subjects").map(s=>String(s.name??"")).filter(Boolean);
      const seniorAvailable=Array.from(new Set([...defaultSubjects,...catalogSubjects]));
      return (
        <div key="stream" style={{gridColumn:"1/-1"}}>
          <SubjectMultiPicker
            fieldLabel="Subjects (Class 11 & 12)"
            hint="(Select each subject individually, e.g. Physics, Chemistry, Mathematics, Computer Science)"
            emptyMessage="No subjects selected yet. Click each subject below (e.g. Physics, Chemistry, Mathematics, Computer Science)."
            placeholder="Search or add subject (e.g. Physics, Chemistry, Maths, Computer Science)..."
            selected={selectedStudentSubjects}
            available={seniorAvailable}
            required
            onChange={next=>{
              setSelectedStudentSubjects(next);
              setValue("stream",next.length>0?next.join(", "):"",{shouldValidate:true});
            }}
            error={errors.stream?String(errors.stream?.message??"Select at least one subject."):undefined}
          />
          <input type="hidden" {...register("stream")} value={selectedStudentSubjects.join(", ")}/>
        </div>
      );
    }
    if(module==="staff"&&field.key==="handled_subjects"){
      return (
        <div key={field.key} style={{gridColumn:"1/-1"}}>
          <SubjectMultiPicker
            fieldLabel={field.label}
            hint="(Select multiple subjects handled by this staff)"
            emptyMessage="No subjects selected yet. Choose from the subjects below."
            placeholder="Search the teacher subject list..."
            selected={selectedSubjects}
            available={[...teacherSubjectOptions]}
            allowCustom={false}
            onChange={next=>{
              setSelectedSubjects(next);
              setValue("handled_subjects",next.length>0?next.join(", "):"",{shouldValidate:true});
            }}
            error={errors.handled_subjects?String(errors.handled_subjects.message):undefined}
          />
          <input type="hidden" {...register("handled_subjects")} value={selectedSubjects.join(", ")}/>
        </div>
      );
    }
    if(field.kind==="weekdays"){
      const days=watch(field.key) as number[];
      return <fieldset className="stack-field" key={field.key}><legend>{field.label}</legend><div className="roster-picks">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((day,i)=><label key={day}><input type="checkbox" checked={days.includes(i+1)} onChange={()=>setValue(field.key,days.includes(i+1)?days.filter(n=>n!==i+1):[...days,i+1].sort(),{shouldValidate:true})}/>{day}</label>)}</div>{errors[field.key]&&<span className="field-error">Select at least one working day.</span>}</fieldset>;
    }
    const props=register(field.key,{setValueAs:value=>{
      if(value===""||value==null)return null;
      if(field.kind==="number")return Number(value);
      if(field.kind==="datetime"&&typeof value==="string"&&!value.endsWith("Z"))return localTime(value,timezone);
      return value;
    }});
    const isTimetableClass = module==="timetable" && field.key==="class_id";
    const classChoices = isTimetableClass ? timetableClassOptions(list(data,"classes")) : [];
    const defaultSelectVal = field.key==="class_id" && defaults?.class_id != null
      ? String(defaults.class_id)
      : String(entry?.[field.key]??(field.source==="academic_years"?(list(data,"academic_years").find(r=>String(r.starts_on)<=dateKey(new Date(),timezone)&&String(r.ends_on)>=dateKey(new Date(),timezone))?.id??list(data,"academic_years")[0]?.id):undefined)??(field.options?.includes(defaultChoice[field.key])?defaultChoice[field.key]:field.options?.[0])??"");
    return <label key={field.key} className={field.kind==="checkbox"?"checkbox-field":""}>{field.kind==="checkbox"&&<input type="checkbox" {...props}/>}<span>{field.label}{field.required&&<span aria-hidden="true"> *</span>}{field.kind==="datetime"&&<small> ({timezone})</small>}</span>
      {field.source&&!isTimetableClass&&list(data,field.source).length>=20&&<input aria-label={"Filter "+field.label.toLowerCase()+" options"} placeholder={"Search "+field.label.toLowerCase()+"?"} value={optionFilters[field.key]??""} onChange={e=>setOptionFilters(previous=>({...previous,[field.key]:e.target.value}))}/>}
      {field.kind==="checkbox"?null:field.options||field.source?<select {...props} defaultValue={defaultSelectVal} onChange={event=>{
        props.onChange(event);
        if(field.key==="staff_assignment_id"&&module==="syllabus"){setValue("topic_id",null);setValue("subtopic_id",null);}
        if(field.key==="topic_id"&&module==="syllabus")setValue("subtopic_id",null);
        if(field.key==="class_id"&&module==="timetable"){
          const nextClassId=event.target.value;
          adjustTimetableSlot(nextClassId);
          const currentAsgn=watch("staff_assignment_id");
          if(currentAsgn){
            const asgn=list(data,"staff_assignments").find(a=>a.id===currentAsgn);
            const asgnBatch=list(data,"batches").find(b=>b.id===asgn?.batch_id);
            if(!nextClassId || (asgnBatch&&asgnBatch.class_id!==nextClassId))setValue("staff_assignment_id",null);
          }
        }
        if(field.key==="staff_assignment_id"&&module==="timetable"){
          const nextAsgnId=event.target.value;
          if(nextAsgnId && !watch("class_id")){
            const asgn=list(data,"staff_assignments").find(a=>a.id===nextAsgnId);
            const asgnBatch=list(data,"batches").find(b=>b.id===asgn?.batch_id);
            if(asgnBatch?.class_id){setValue("class_id",asgnBatch.class_id);adjustTimetableSlot(String(asgnBatch.class_id));}
          }
        }
        if(field.key==="class_id"&&module==="students"){
          setValue("batch_id",null);
          const targetClass=list(data,"classes").find(c=>c.id===event.target.value);
          const targetIsSenior=/\b(11|12)\b/.test(String(targetClass?.name??""));
          if(!targetIsSenior){
            setValue("stream","Common (All Subjects)");
          }else{
            setValue("stream",selectedStudentSubjects.join(", "));
          }
        }
      }}><option value="">{isTimetableClass?"Select class":module==="students"&&field.key==="batch_id"?"Assign later":field.required?(choices(field).length===0?"No "+field.label.toLowerCase()+" found":"Select "+field.label.toLowerCase()):"None"}</option>{isTimetableClass?classChoices.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>):<>
        {field.options?.map(option=><option key={option} value={option}>{label(option)}</option>)}
        {field.source&&choices(field).map(row=><option key={row.id} value={row.id}>{rowName(data,field.source!,row.id)}</option>)}
      </>}</select>:
      field.kind==="textarea"?<textarea {...props}/>:<input type={field.kind==="datetime"?"datetime-local":field.kind==="phone"?"tel":field.kind??"text"} {...props} min={field.min} step="any" list={field.key==="school_name"&&schools.length?schoolNamesId:undefined}/>}
      {field.key==="school_name"&&schools.length>0&&<datalist id={schoolNamesId}>{schools.map(school=><option key={school} value={school}/>)}</datalist>}
      {field.key==="admission_number"&&!entry&&<small style={{color:"var(--cobalt-dark)",marginTop:4,display:"block",fontSize:".78rem"}}>✨ Auto-generated admission number</small>}
      {!isTimetableClass&&field.source&&choices(field).length===0&&<small style={{color:"var(--cobalt-dark)",marginTop:4,display:"block",fontSize:".78rem"}}>No {field.label.toLowerCase()} available. {module==="timetable"&&field.key==="staff_assignment_id"?"You can still save without selecting one, or ":""}<Link href={field.source==="academic_years"?"/admin/academic-years":"/admin/"+field.source.replaceAll("_","-")} style={{textDecoration:"underline",fontWeight:700}}>Add {field.label.toLowerCase()} &rarr;</Link></small>}
      {errors[field.key]&&<span className="field-error">{errors[field.key]?.message&&String(errors[field.key]?.message).includes("expected string")?`${field.label} is required.`:String(errors[field.key]?.message??"Check this value.")}</span>}
    </label>;
  })}
  {module==="timetable"&&!!selectedClassId&&(()=>{
    const rawStart=String(watch("starts_at")??"");
    const rawEnd=String(watch("ends_at")??"");
    const datePart=/^\d{4}-\d{2}-\d{2}/.test(rawStart)?rawStart.slice(0,10):nextWorkingYmd(dateKey(new Date(),timezone));
    const safeDay=nextWorkingYmd(datePart);
    const startTimePart=rawStart.includes("T")?rawStart.split("T")[1]?.slice(0,5):"";
    const endTimePart=rawEnd.includes("T")?rawEnd.split("T")[1]?.slice(0,5):"";
    return <div className="timetable-slot-picker" style={{gridColumn:"1 / -1"}}>
      <div className="timetable-slot-picker-head">
        <strong>Fixed Schedule Slots (Monday – Saturday)</strong>
        <small>Available slots for {String(timetableClass).replace(/^class:/,"")}</small>
      </div>
      <div className="timetable-slot-buttons">
        {slotsForClass(timetableClass).map(slot=>{
          const active=startTimePart===slot.startTime&&endTimePart===slot.endTime;
          return <button key={slot.key} type="button" className={"timetable-slot-btn "+(active?"active":"")} onClick={()=>{
            setValue("starts_at",`${safeDay}T${slot.startTime}`,{shouldValidate:true,shouldDirty:true});
            setValue("ends_at",`${safeDay}T${slot.endTime}`,{shouldValidate:true,shouldDirty:true});
            setError("");
          }}>{slot.shortLabel}{!timetableClass && ` · Classes ${slot.grades}`}</button>;
        })}
      </div>
    </div>;
  })()}
  {module==="timetable"&&!entry&&<label>Weekly occurrences<input type="number" min="1" max="52" value={weeks} onChange={e=>setWeeks(Number(e.target.value))}/></label>}
  </div>{error&&<Notice type="error">{error}</Notice>}<div className="form-actions">
    {entry&&<button type="button" className="button button-secondary" style={{color:"#dc2626",borderColor:"#fecaca",marginRight:"auto"}} onClick={()=>setConfirmDelete(true)} disabled={isSubmitting||deleting}><Trash2 size={15}/> Delete {module==="staff"?"staff member":module==="students"?"student":"record"}</button>}
    <button className="button button-secondary" type="button" onClick={cancel}>Cancel</button><Button type="submit" disabled={isSubmitting||deleting}>{isSubmitting?"Saving…":"Save record"}</Button></div>
  {confirmDelete&&<Modal title={"Delete "+(module==="staff"?"staff member":module==="students"?"student":"record")} close={()=>setConfirmDelete(false)}>
    <div className="delete-confirm-box">
      <p>Are you sure you want to delete <strong>{String(entry?.name??entry?.title??"this record")}</strong>?</p>
      {module==="staff"&&<small style={{color:"#b91c1c",display:"block",marginTop:8}}>Warning: This will permanently remove this staff member and all associated teaching assignments.</small>}
      <div className="form-actions" style={{marginTop:20}}>
        <button className="button button-secondary" type="button" onClick={()=>setConfirmDelete(false)} disabled={deleting}>Cancel</button>
        <button className="button button-primary" style={{background:"#dc2626",borderColor:"#dc2626"}} disabled={deleting} onClick={async ()=>{
          setDeleting(true);
          try{
            await run({operation:"delete",module,id:entry!.id});
            onDone();
          }catch(err){setError((err as Error).message);setDeleting(false);setConfirmDelete(false);}
        }}>{deleting?"Deleting…":"Confirm delete"}</button>
      </div>
    </div>
  </Modal>}
  {generatedCredentials&&<Modal title="Staff credentials generated" close={onDone}>
    <div className="panel-stack">
      <Notice type="success">{"Temporary password generated for " + generatedCredentials.email}</Notice>
      <div style={{background:"var(--surface)",border:"1px solid var(--line)",borderRadius:12,padding:16,display:"grid",gap:12}}>
        <div>
          <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Staff Member</span>
          <strong style={{fontSize:".95rem"}}>{generatedCredentials.name}</strong>
        </div>
        <div>
          <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Staff Email (Username)</span>
          <strong style={{fontSize:".95rem"}}>{generatedCredentials.email}</strong>
        </div>
        <div>
          <span style={{fontSize:".8rem",color:"var(--muted)",display:"block",fontWeight:600}}>Temporary Password</span>
          <div style={{display:"flex",gap:8,alignItems:"center",marginTop:5}}>
            <input type="text" readOnly value={generatedCredentials.password} style={{fontFamily:"monospace",fontWeight:700,letterSpacing:1,flex:1,padding:"8px 12px",borderRadius:8,border:"1px solid var(--line)",background:"#fff"}} onClick={e=>(e.target as HTMLInputElement).select()}/>
            <button type="button" className="button button-primary" onClick={()=>{navigator.clipboard?.writeText(generatedCredentials.password);setCopied(true);setTimeout(()=>setCopied(false),2500);}}>
              {copied?<Check size={16}/>:<Copy size={16}/>} {copied?"Copied!":"Copy"}
            </button>
          </div>
        </div>
      </div>
      <div style={{background:"var(--cobalt-soft)",border:"1px solid var(--cobalt-line)",borderRadius:8,padding:"10px 14px",fontSize:".85rem",color:"var(--cobalt-dark)"}}>
        <strong>First-time login requirement:</strong>
        <p style={{margin:"4px 0 0",color:"var(--cobalt-dark)",fontSize:".82rem"}}>
          When this staff member logs in at <strong>/staff/login</strong> with this temporary password, the system will immediately require them to set their own permanent password before accessing the portal.
        </p>
      </div>
      <div className="form-actions" style={{marginTop:8}}>
        <button type="button" className="button button-secondary" onClick={onDone}>Done</button>
      </div>
    </div>
  </Modal>}
  </form>;
}
export function recordValue(data:Data,row:Item,column:string){
  const value=row[column];
  if(column==="class_id"){
    const classId=value??(row.batch_id?list(data,"batches").find(b=>b.id===row.batch_id)?.class_id:null);
    return rowName(data,"classes",classId);
  }
  if(column==="stream"){
    const classId=row.class_id??(row.batch_id?list(data,"batches").find(b=>b.id===row.batch_id)?.class_id:null);
    const className=String(list(data,"classes").find(c=>c.id===classId)?.name??"");
    const isSenior=/\b(11|12)\b/.test(className);
    if(!isSenior)return "Common";
    return formatSubjectListCell(parseStudentSubjects(value).join(", "));
  }
  if(column==="handled_subjects"){
    return formatSubjectListCell(value);
  }
  if(referenceColumns[column])return rowName(data,referenceColumns[column],value);
  if(column==="attentive")return value ? <span style={{display:"inline-flex",alignItems:"center",gap:4,color:"#1d4ed8",fontWeight:600,fontSize:".8rem",background:"#eff6ff",padding:"2px 8px",borderRadius:6,border:"1px solid #bfdbfe"}}>Attentive</span> : <span style={{color:"#94a3b8",fontSize:".8rem"}}>No</span>;
  if(column==="assignment_submitted")return value ? <span style={{display:"inline-flex",alignItems:"center",gap:4,color:"var(--cobalt)",fontWeight:600,fontSize:".8rem",background:"var(--cobalt-soft)",padding:"2px 8px",borderRadius:6,border:"1px solid var(--cobalt-line)"}}>Submitted</span> : <span style={{color:"#94a3b8",fontSize:".8rem"}}>No</span>;
  if(column==="active")return <Status value={value?"active":"inactive"}/>;
  if(column==="status"||column.endsWith("_status"))return <Status value={value}/>;
  if(column==="completion"&&value!=null)return String(value)+"%";
  if(column.endsWith("_at")&&typeof value==="string")return academicDateTime(value,String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata"));
  return label(value);
}
export type TableSelection={
  selectedIds:string[];
  onToggle:(id:string)=>void;
  onToggleAll:(ids:string[])=>void;
  onDeleteSelected?:()=>void;
};
export function RecordTable({data,items,columns,renderAction,person,filter=true,selection}:{data:Data;items:Item[];columns:string[];renderAction?:(row:Item)=>ReactNode;person?:boolean;filter?:boolean;selection?:TableSelection}){
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [sort,setSort]=useState<{column:string;dir:"asc"|"desc"}|null>(null);
  const absenceAlerts=useMemo(()=>(person?getStudentAbsenceAlerts(data):new Map()),[data,person]);
  function renderPerson(row:Item){
    const isStudentRow="admission_number" in row || "batch_id" in row;
    const alert=isStudentRow?absenceAlerts.get(String(row.id)):undefined;
    const meta=alert?formatAbsenceAlert(alert):null;
    return <span className="person-cell"><Initials name={String(row.name)}/><span className={meta?"absence-alert-name":undefined} title={meta?.title}>{String(row.name)}</span></span>;
  }
  function cellText(row:Item,column:string){
    const rawVal=column==="class_id"?(row[column]??list(data,"batches").find(b=>b.id===row.batch_id)?.class_id):column==="stream"?(row.stream??(row.batch_id&&!/\b(11|12)\b/.test(String(list(data,"classes").find(c=>c.id===list(data,"batches").find(b=>b.id===row.batch_id)?.class_id)?.name??""))?"Common":"")):column==="handled_subjects"?(row.handled_subjects??""):row[column];
    return referenceColumns[column]?rowName(data,referenceColumns[column],rawVal):label(rawVal);
  }
  const matches=items.filter(row=>columns.some(column=>cellText(row,column).toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const sorted=sort?matches.slice().sort((a,b)=>{
    const cmp=cellText(a,sort.column).localeCompare(cellText(b,sort.column),undefined,{numeric:true,sensitivity:"base"});
    return sort.dir==="asc"?cmp:-cmp;
  }):matches;
  const pages=Math.max(1,Math.ceil(sorted.length/20));
  const shown=Math.min(page,pages-1);
  const visibleRows=sorted.slice(shown*20,shown*20+20);
  const visibleIds=visibleRows.map(row=>String(row.id));
  const allVisibleSelected=Boolean(selection&&visibleIds.length>0&&visibleIds.every(id=>selection.selectedIds.includes(id)));
  const primaryCol=columns[0]??"id";
  const detailCols=columns.slice(1);
  function toggleSort(column:string){
    setPage(0);
    setSort(prev=>!prev||prev.column!==column?{column,dir:"asc"}:prev.dir==="asc"?{column,dir:"desc"}:null);
  }
  return <div className="panel record-list">{(filter||(selection&&selection.selectedIds.length>0))&&<div className="table-toolbar">{filter&&<><label className="search-field"><Search size={16}/><input aria-label="Search records" value={query} placeholder="Search records…" onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>{query&&<button type="button" className="button button-ghost" onClick={()=>{setQuery("");setPage(0);}}>Clear</button>}</>}{selection&&selection.selectedIds.length>0&&selection.onDeleteSelected&&<button type="button" className="button button-primary" style={{marginLeft:"auto",background:"#dc2626",borderColor:"#dc2626"}} onClick={selection.onDeleteSelected}><Trash2 size={15}/> Delete selected ({selection.selectedIds.length})</button>}</div>}
    {sorted.length?<><div className="table-scroll"><table><thead><tr>{selection&&<th style={{width:42}}><input type="checkbox" aria-label="Select all visible records" checked={allVisibleSelected} onChange={()=>selection.onToggleAll(visibleIds)}/></th>}{columns.map(key=>{
      const active=sort?.column===key;
      return <th key={key} aria-sort={active?(sort.dir==="asc"?"ascending":"descending"):"none"}><button type="button" className="th-sort" onClick={()=>toggleSort(key)}><span>{heading(key)}</span>{active?<ArrowUp size={13} style={{transform:sort.dir==="desc"?"rotate(180deg)":"rotate(0deg)"}}/>:<ArrowUpDown size={13} style={{opacity:0.45}}/>}</button></th>;
    })}{renderAction&&<th>Actions</th>}</tr></thead><tbody>{visibleRows.map(row=>{const rowId=String(row.id);const isStudentRow=person&&("admission_number" in row||"batch_id" in row);const rowAlert=isStudentRow?absenceAlerts.get(rowId):undefined;return <tr key={row.id} className={rowAlert?"absence-alert-row":undefined}>{selection&&<td><input type="checkbox" aria-label={`Select record ${rowId}`} checked={selection.selectedIds.includes(rowId)} onChange={()=>selection.onToggle(rowId)}/></td>}{columns.map(key=><td key={key}>{person&&key==="name"?renderPerson(row):recordValue(data,row,key)}</td>)}{renderAction&&<td><div className="row-field">{renderAction(row)}</div></td>}</tr>;})}</tbody></table></div>
    <div className="record-cards">{visibleRows.map(row=>{const rowId=String(row.id);const isStudentRow=person&&("admission_number" in row||"batch_id" in row);const rowAlert=isStudentRow?absenceAlerts.get(rowId):undefined;return <article className={"record-card"+(rowAlert?" absence-alert-row":"")} key={row.id}>
      <div className="record-card-top">{person&&primaryCol==="name"?renderPerson(row):<strong>{recordValue(data,row,primaryCol)}</strong>}{selection&&<input type="checkbox" aria-label={`Select record ${rowId}`} checked={selection.selectedIds.includes(rowId)} onChange={()=>selection.onToggle(rowId)}/>}</div>
      {detailCols.length>0&&<dl className="record-card-grid">{detailCols.map(key=><div key={key}><dt>{heading(key)}</dt><dd>{recordValue(data,row,key)}</dd></div>)}</dl>}
      {renderAction&&<div className="record-card-actions">{renderAction(row)}</div>}
    </article>;})}</div>
    <div className="table-pagination"><span>{shown*20+1}–{Math.min((shown+1)*20,sorted.length)} of {sorted.length} records</span><div><button type="button" className="button button-ghost" onClick={()=>setPage(shown-1)} disabled={shown===0}>Previous</button><button type="button" className="button button-ghost" onClick={()=>setPage(shown+1)} disabled={shown+1===pages}>Next</button></div></div></>:<Empty title={query?"No matching records":"No records yet"} text={query?"Try a different search.":"Add records to start tracking this area."}/>}
  </div>;
}
export function ModulePage({module,data,base,editable,run,create=false,openRoster,openTopics,staffId,userName}:{module:string;data:Data;base:string;editable:boolean;run:RunCommand;create?:boolean;openRoster?:(row:Item)=>void;openTopics?:(row:Item)=>void;staffId?:string|null;userName?:string}){
  const spec=modules[module];
  const [editing,setEditing]=useState<Item|true|null>(create&&editable?true:null);
  const [deletingItem,setDeletingItem]=useState<Item|null>(null);
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [bulkDeleting,setBulkDeleting]=useState(false);
  const [credentialsStaff,setCredentialsStaff]=useState<Item|null>(null);
  const [promoting,setPromoting]=useState(false);
  const [editingStudentBatch,setEditingStudentBatch]=useState<{classId?:string;batchId?:string}|null>(null);
  const [notice,setNotice]=useState<{error?:string;success?:string}>({});
  const [busy,setBusy]=useState(false);
  const [batch,setBatch]=useState("");
  const [state,setState]=useState("");
  const rawItems=module==="exam-schedule"
    ?list(data,spec.table).toSorted((a,b)=>String(a.exam_on).localeCompare(String(b.exam_on)) || String(a.exam_time??"").localeCompare(String(b.exam_time??"")))
    :list(data,spec.table);
  const allItems=module==="profile"
    ?rawItems.filter(row=>staffId?String(row.id)===String(staffId):userName?row.name===userName||row.email===userName:false)
    :rawItems;
  const statusColumn=spec.columns.find(c=>["status","academic_status","employment_status"].includes(c));
  const states=statusColumn?[...new Set(allItems.map(row=>String(row[statusColumn]??"")).filter(Boolean))].sort():[];
  const items=allItems.filter(row=>(!batch||row.batch_id===batch)&&(!state||row[statusColumn??""]===state));
  const profile=["students","staff"].includes(module);
  const importable=["students","staff","chapters","topics","subtopics"].includes(module);
  const supportsBatchDelete=editable&&module==="teaching-assignments";
  const activeSelectedIds=supportsBatchDelete?selectedIds.filter(id=>items.some(row=>String(row.id)===id)):[];
  const selectionProps:TableSelection|undefined=supportsBatchDelete?{
    selectedIds:activeSelectedIds,
    onToggle:id=>setSelectedIds(prev=>prev.includes(id)?prev.filter(item=>item!==id):[...prev,id]),
    onToggleAll:visibleIds=>setSelectedIds(prev=>{
      const allSelected=visibleIds.length>0&&visibleIds.every(id=>prev.includes(id));
      return allSelected?prev.filter(id=>!visibleIds.includes(id)):[...new Set([...prev,...visibleIds])];
    }),
    onDeleteSelected:()=>{setNotice({});setBulkDeleting(true);},
  }:undefined;
  const [pendingImport,setPendingImport]=useState<ReturnType<typeof prepareStudentImport>|null>(null);
  async function saveImport(rows:Record<string,unknown>[]){
    await run({operation:"import",module:module as "students"|"staff"|"topics"|"subtopics",rows});
    setNotice({success:rows.length+" records imported."});
  }
  async function importRows(file?:File){
    if(!file)return;
    setBusy(true);setNotice({});
    try{
      const source=await readSpreadsheet(file);
      const sheet=source.filter(row=>Object.values(row).some(v=>String(v??"").trim()));
      if(!sheet.length || sheet.length>300)throw new Error("Import between 1 and 300 rows.");
      if(module==="students" && !("class_id" in sheet[0])){
        const today=dateKey(new Date(),String(list(data,"institution_settings")[0]?.timezone??"Asia/Kolkata"));
        const plan=prepareStudentImport(sheet,data,today);
        if(plan.choices.length)setPendingImport(plan);
        else await saveImport(plan.rows);
        return;
      }
      const rows=sheet.map(row=>Object.fromEntries((spec.fields??[]).map(field=>{
        const raw=row[field.key] ?? row[field.label.toLowerCase()];
        if(!raw && field.key==="estimated_minutes") return [field.key, module==="subtopics" ? 15 : 45];
        if(!raw && (field.key==="weight" || field.key==="position")) return [field.key, 1];
        return [field.key,importValue(field,raw,data)];
      })));
      await saveImport(rows);
    }catch(error){setNotice({error:(error as Error).message});}finally{setBusy(false);}
  }
  const templateRowsForModule = (): unknown[][] => {
    if (module === "chapters") {
      const sylName = String(list(data, "syllabi")[0]?.name ?? "Physics Curriculum - Class 11");
      return [["Chapter 1: Foundations", sylName, 1]];
    }
    if (module === "topics") {
      const chName = String(list(data, "chapters")[0]?.name ?? "Chapter 1: Foundations");
      return [["Core Principles", chName, "Key concepts and formulas", 45, 1]];
    }
    if (module === "subtopics") {
      const topName = String(list(data, "topics")[0]?.name ?? "Core Principles");
      return [["Basic Terminology", topName, "Definitions and units", 15]];
    }
    return [];
  };
  const syllabusTabs=module==="syllabus"&&base.endsWith("/admin");
  return <>
    <PageHeading title={spec.title} detail={spec.detail}>
      {module==="staff"&&editable&&<StaffInvite staff={allItems} base={base} run={run}/>}
      {editable&&importable&&<><button type="button" className="button button-ghost" onClick={()=>downloadCsv(module+"-template",module==="students"?studentTemplate:(spec.fields??[]).map(f=>f.key),templateRowsForModule())}>CSV template</button><label className="button button-secondary upload-label"><Upload size={15}/>{busy?"Importing…":"Import"}<input aria-label={"Import "+module} disabled={busy} type="file" accept=".csv,.xlsx" onChange={e=>{void importRows(e.target.files?.[0]);e.target.value="";}}/></label></>}
      {profile&&<button className="button button-secondary" onClick={()=>downloadCsv(module,spec.columns,items.map(row=>spec.columns.map(key=>row[key])))}><Download size={15}/> Export</button>}
      {module === "students" && editable && base.endsWith("/admin") && (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setPromoting(true)}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, borderColor: "var(--cobalt-bright)", color: "var(--cobalt)", fontWeight: 700 }}
        >
          <TrendingUp size={16} /> Promote
        </button>
      )}
      {module === "batches" && editable && base.endsWith("/admin") && (
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setEditingStudentBatch({})}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, borderColor: "var(--cobalt-bright)", color: "var(--cobalt)", fontWeight: 700 }}
        >
          <UsersRound size={16} /> Edit student batch
        </button>
      )}
      {editable&&spec.fields&&(profile?<Link className="button button-primary" href={base+"/"+module+"/add"}><Plus size={16}/> Add {module==="students"?"student":"staff member"}</Link>:<button className="button button-primary" onClick={()=>setEditing(true)}><Plus size={16}/> {module==="notifications"?"Publish update":module==="settings"?"Create settings":module==="exam-schedule"?"Add exams":"Add record"}</button>)}
    </PageHeading>
    {pendingImport&&<Modal title="Choose student batches" close={()=>{if(!busy)setPendingImport(null);}}>
      <form className="panel-stack" onSubmit={async event=>{
        event.preventDefault();
        const form=new FormData(event.currentTarget);
        setBusy(true);
        try{
          await saveImport(pendingImport.rows.map(row=>({...row,batch_id:row.batch_id || form.get(row.class_id) || null})));
        }catch(error){setNotice({error:(error as Error).message});}
        finally{setBusy(false);setPendingImport(null);}
      }}>
        <p>Select a batch for each class or leave it unassigned.</p>
        {pendingImport.choices.map(({group,batches,count})=><label key={group.id}>
          {String(group.name)} ({count} {count===1?"student":"students"})
          <select name={group.id} defaultValue="">
            <option value="">Assign later</option>
            {batches.map(b=><option key={b.id} value={b.id}>{String(b.name)} - {rowName(data,"academic_years",b.academic_year_id)}</option>)}
          </select>
        </label>)}
        <button className="button button-primary" disabled={busy}>{busy?"Importing...":"Import "+pendingImport.rows.length+" students"}</button>
      </form>
    </Modal>}
    {syllabusTabs&&<div className="section-tabs">{["curricula","chapters","topics","subtopics","syllabus-targets"].map(key=><Link key={key} href={base+"/"+key}>{modules[key].title}</Link>)}</div>}
    {base.endsWith("/admin")&&(module==="staff"||module==="staff-permissions")&&<StaffSubNav base={base} active={module==="staff"?"staff":"permissions"}/>}
    {module==="settings"&&<div className="section-tabs">{["academic-years","academic-terms","class-subjects","teaching-assignments","staff-permissions","report-templates"].map(key=><Link key={key} href={base+"/"+key}>{modules[key].title}</Link>)}</div>}
    {notice.error&&<Notice type="error">{notice.error}</Notice>}{notice.success&&<Notice type="success">{notice.success}</Notice>}
    {(states.length>1||spec.columns.includes("batch_id"))&&<div className="filter-bar">
      {spec.columns.includes("batch_id")&&<select aria-label="Filter by batch" value={batch} onChange={e=>setBatch(e.target.value)}><option value="">All batches</option>{list(data,"batches").map(row=><option key={row.id} value={row.id}>{rowName(data,"batches",row.id)}</option>)}</select>}
      {states.length>1&&<select aria-label="Filter by status" value={state} onChange={e=>setState(e.target.value)}><option value="">All statuses</option>{states.map(value=><option key={value} value={value}>{label(value)}</option>)}</select>}
    </div>}
    <RecordTable data={data} items={items} columns={spec.columns} person={profile||module==="student-performance"} selection={selectionProps} renderAction={profile||editable&&spec.fields||openRoster?row=><>
      {module==="notifications"&&Boolean(row.staff_message_audience)&&<span className="tag">In-app message</span>}
      {profile&&<Link className="text-link" href={base+"/"+module+"/"+row.id}>View</Link>}
      {openTopics&&<button className="text-link" onClick={()=>openTopics(row)}>Topics</button>}
      {openRoster&&<button className="text-link" onClick={()=>openRoster(row)}>{module==="assignments"?"Submissions":module==="student-performance"?"View performance":"Enter marks"}</button>}
      {editable&&module==="batches"&&base.endsWith("/admin")&&<button type="button" className="text-link" onClick={()=>setEditingStudentBatch({classId:row.class_id?String(row.class_id):undefined,batchId:String(row.id)})}>Edit student batch</button>}
      {editable&&spec.fields&&!(module==="notifications"&&row.staff_message_audience)&&(profile?<Link className="text-link" href={base+"/"+module+"/"+row.id+"/edit"}>Edit</Link>:<button className="text-link" onClick={()=>setEditing(row)}>Edit</button>)}
      {profile&&module==="staff"&&row.email&&<button type="button" className="text-link" onClick={()=>setCredentialsStaff(row)}>Login credentials</button>}
      {editable&&spec.fields&&!(module==="notifications"&&row.staff_message_audience)&&<button type="button" className="text-link" style={{color:"#dc2626"}} onClick={()=>setDeletingItem(row)}>Delete</button>}
    </>:undefined}/>
    {credentialsStaff&&<StaffInvite staff={allItems} base={base} entry={credentialsStaff} run={run} autoOpen onClose={()=>setCredentialsStaff(null)}/>}
    {editing&&<Modal title={module==="exam-schedule"?(editing===true?"Add exams":"Edit exam"):editing===true?"Add "+spec.title.toLowerCase().replace(/s$/,""):"Edit record"} close={()=>setEditing(null)}>
      {module==="exam-schedule"
        ? <ExamScheduleForm entry={editing===true?undefined:editing} data={data} base={base} run={run} cancel={()=>setEditing(null)} onDone={count=>{
          setEditing(null);setNotice({success:count===1?"Exam saved.":`${count} exams saved.`});
        }}/>
        : <RecordForm module={module} entry={editing===true?undefined:editing} data={data} run={run} cancel={()=>setEditing(null)} onDone={()=>{setEditing(null);setNotice({success:"Record saved."});}}/>}
    </Modal>}
    {deletingItem&&<Modal title={"Delete "+(module==="students"?"student":module==="staff"?"staff member":module==="teaching-assignments"?"teaching assignment":"record")} close={()=>setDeletingItem(null)}>
      <div className="delete-confirm-box">
        <p>Are you sure you want to delete <strong>{module==="teaching-assignments"?rowName(data,"staff_assignments",deletingItem.id):String(deletingItem.name??deletingItem.title??"this record")}</strong>?</p>
        {module==="staff"&&<small style={{color:"#b91c1c",display:"block",marginTop:8}}>Warning: This will permanently remove this staff member and all associated teaching assignments.</small>}
        {module==="batches"&&<small style={{color:"#b91c1c",display:"block",marginTop:8}}>Note: Students currently in this batch will be unassigned (not deleted), while teaching assignments, schedules, and sessions for this batch will be removed.</small>}
        {module==="students"&&<small style={{color:"#b91c1c",display:"block",marginTop:8}}>Warning: This will permanently remove this student profile along with their attendance, marks, submissions, and linked portal records.</small>}
        {module==="teaching-assignments"&&<small style={{color:"#b91c1c",display:"block",marginTop:8}}>Warning: This will also remove linked timetable entries, class sessions, assessments, assignments, and syllabus progress for this assignment.</small>}
        {notice.error&&<div style={{marginTop:12}}><Notice type="error">{notice.error}</Notice></div>}
        <div className="form-actions" style={{marginTop:20}}>
          <button className="button button-secondary" type="button" onClick={()=>setDeletingItem(null)} disabled={busy}>Cancel</button>
          <button className="button button-primary" style={{background:"#dc2626",borderColor:"#dc2626"}} disabled={busy} onClick={async ()=>{
            setBusy(true);setNotice({});
            try{
              await run({operation:"delete",module,id:deletingItem.id});
              setDeletingItem(null);
              setSelectedIds(prev=>prev.filter(id=>id!==String(deletingItem.id)));
              setNotice({success:"Record deleted successfully."});
            }catch(err){setNotice({error:(err as Error).message});}finally{setBusy(false);}
          }}>{busy?"Deleting…":"Confirm delete"}</button>
        </div>
      </div>
    </Modal>}
    {bulkDeleting&&activeSelectedIds.length>0&&<Modal title={`Delete ${activeSelectedIds.length} teaching assignments`} close={()=>setBulkDeleting(false)}>
      <div className="delete-confirm-box">
        <p>Are you sure you want to permanently delete <strong>{activeSelectedIds.length} selected {activeSelectedIds.length===1?"teaching assignment":"teaching assignments"}</strong>?</p>
        <small style={{color:"#b91c1c",display:"block",marginTop:8}}>Warning: This will also remove linked timetable entries, class sessions, assessments, assignments, and syllabus progress for these assignments.</small>
        {notice.error&&<div style={{marginTop:12}}><Notice type="error">{notice.error}</Notice></div>}
        <div className="form-actions" style={{marginTop:20}}>
          <button className="button button-secondary" type="button" onClick={()=>setBulkDeleting(false)} disabled={busy}>Cancel</button>
          <button className="button button-primary" style={{background:"#dc2626",borderColor:"#dc2626"}} disabled={busy} onClick={async ()=>{
            setBusy(true);setNotice({});
            try{
              const count=activeSelectedIds.length;
              await run({operation:"delete-batch",module:"teaching-assignments",ids:activeSelectedIds});
              setSelectedIds([]);
              setBulkDeleting(false);
              setNotice({success:`${count} teaching ${count===1?"assignment":"assignments"} deleted successfully.`});
            }catch(err){setNotice({error:(err as Error).message});}finally{setBusy(false);}
          }}>{busy?"Deleting…":"Confirm delete"}</button>
        </div>
      </div>
    </Modal>}
    {promoting && (
      <StudentPromotionModal
        data={data}
        run={run}
        close={() => setPromoting(false)}
        onSuccess={(msg) => {
          setPromoting(false);
          setNotice({ success: msg });
        }}
      />
    )}
    {editingStudentBatch && (
      <EditStudentBatchModal
        data={data}
        run={run}
        initialClassId={editingStudentBatch.classId}
        initialBatchId={editingStudentBatch.batchId}
        close={() => setEditingStudentBatch(null)}
        onSuccess={(msg) => {
          setEditingStudentBatch(null);
          setNotice({ success: msg });
        }}
      />
    )}
  </>;
}
