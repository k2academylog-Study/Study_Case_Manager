"use client";
import { callScmAi } from "@/lib/scm-browser";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ClipboardCheck, Plus, Send, Sparkles } from "lucide-react";
import { label, list, rowName, type Data, type Item, type Role } from "@/lib/catalog";
import { scope, type Filters } from "@/lib/metrics";
import { RecordTable, type RunCommand } from "./records";
import { FilterBar } from "./dashboard";
import { AnimatedCard, AnimatedCounter, SkeletonLoader } from "./motion";
import { Empty, Notice, PageHeading } from "./ui";
import { InAppStaffMessages } from "./staff-messages";

function AgentHeader({title,description,integrated,link,children}:{title:string;description:string;integrated:boolean;link?:string;children?:React.ReactNode}){
  return <><PageHeading title={title} detail={description}>{children}</PageHeading>{!integrated&&<div style={{marginBottom:14}}><Notice>The AI service is awaiting configuration.{link&&<> <Link href={link} className="text-link">Review settings</Link></>}</Notice></div>}</>;
}
type Finding={student_id:string;summary:string;recommendations:string[];evidence_keys:string[]};
type Analysis={id?:string;analyzed:number;average_attendance:number|null;average_assessment:number|null;findings:Finding[];missing:string[];evidence:Record<string,Record<string,unknown>>};
function normalizeAnalysis(raw:unknown,id?:string):Analysis|null{
  let parsed=raw;
  if(typeof parsed==="string"){
    try{parsed=JSON.parse(parsed);}catch{return null;}
  }
  if(!parsed||typeof parsed!=="object")return null;
  const obj=parsed as Record<string,unknown>;
  const rawFindings=Array.isArray(obj.findings)?obj.findings:[];
  const findings:Finding[]=rawFindings
    .filter((item):item is Record<string,unknown>=>Boolean(item)&&typeof item==="object"&&typeof (item as Record<string,unknown>).student_id==="string")
    .map(item=>({
      student_id:String(item.student_id),
      summary:String(item.summary??""),
      recommendations:Array.isArray(item.recommendations)?item.recommendations.map(String):[],
      evidence_keys:Array.isArray(item.evidence_keys)?item.evidence_keys.map(String):[],
    }));
  const evidence=obj.evidence&&typeof obj.evidence==="object"&&!Array.isArray(obj.evidence)
    ?(obj.evidence as Record<string,Record<string,unknown>>)
    :{};
  return {
    id:typeof obj.id==="string"?obj.id:id,
    analyzed:typeof obj.analyzed==="number"?obj.analyzed:Number(obj.analyzed??0),
    average_attendance:obj.average_attendance===null||obj.average_attendance===undefined?null:Number(obj.average_attendance),
    average_assessment:obj.average_assessment===null||obj.average_assessment===undefined?null:Number(obj.average_assessment),
    findings,
    missing:Array.isArray(obj.missing)?obj.missing.map(String):[],
    evidence,
  };
}
function formatEvidenceValue(value:unknown):string{
  if(Array.isArray(value))return value.map(item=>typeof item==="object"&&item!==null?JSON.stringify(item):String(item)).join(", ");
  if(value&&typeof value==="object"){
    return Object.entries(value as Record<string,unknown>).map(([k,v])=>`${label(k)}: ${label(v)}`).join(", ");
  }
  return label(value);
}
export function PerformanceAgent({data,base,enabled,demo,accountId}:{data:Data;base:string;enabled:boolean;demo:boolean;accountId?:string}){
  const [filters,setFilters]=useState<Filters>({});
  const [student,setStudent]=useState("");
  const [analysis,setAnalysis]=useState<Analysis|null>(null);
  const [savedRows,setSavedRows]=useState(()=>list(data,"ai_analysis_results"));
  const [busy,setBusy]=useState(false);
  const [runStatus,setRunStatus]=useState<"idle"|"submitting"|"queued"|"processing"|"completed"|"failed">("idle");
  const [error,setError]=useState("");
  const analysisRef=useRef<HTMLDivElement>(null);
  const scopedStudents=useMemo(
    ()=>scope(data,{classId:filters.classId,batchId:filters.batchId,subjectId:filters.subjectId}).students
      .filter(r=>r.active!==false)
      .slice()
      .sort((a,b)=>String(a.name).localeCompare(String(b.name))),
    [data,filters.classId,filters.batchId,filters.subjectId]
  );
  useEffect(()=>{
    if(student&&!scopedStudents.some(row=>String(row.id)===student))setStudent("");
  },[scopedStudents,student]);
  function recordSaved(runId:string,nextResult:Analysis){
    const id=nextResult.id??runId;
    setSavedRows(prev=>prev.some(r=>r.id===id||r.run_id===runId)?prev:[{id,created_at:new Date().toISOString(),run_id:runId,result:nextResult},...prev]);
  }
  function showAnalysis(next:Analysis|null){
    setAnalysis(next);
    if(next)requestAnimationFrame(()=>analysisRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
  }
  async function openSaved(row:Item){
    setError("");
    const parsed=normalizeAnalysis(row.result,String(row.id));
    if(parsed){showAnalysis(parsed);return;}
    try{
      const fetched=await callScmAi<{result:unknown}>("performance/results/"+row.id,"admin",accountId);
      const loaded=normalizeAnalysis(fetched.result,String(row.id));
      if(!loaded)throw new Error("This saved analysis report is empty or unavailable.");
      showAnalysis(loaded);
    }catch(err){setError((err as Error).message||"Could not open this analysis report.");}
  }
  async function analyze(){
    setBusy(true);setError("");setRunStatus("submitting");
    try{
      const response=await callScmAi<{run_id:string;status:string;result?:unknown}>("performance/analyze","admin",accountId,{request_id:crypto.randomUUID(),class_id:filters.classId,batch_id:filters.batchId,subject_id:filters.subjectId,student_id:student||undefined,from_date:filters.from,to_date:filters.to});
      const inlineAnalysis=normalizeAnalysis(response.result);
      if(inlineAnalysis){setRunStatus("completed");showAnalysis(inlineAnalysis);recordSaved(response.run_id,inlineAnalysis);return;}
      setRunStatus(response.status==="queued"?"queued":"processing");
      for(let attempt=0;attempt<30;attempt++){
        await new Promise(resolve=>setTimeout(resolve,1500));
        const next=await callScmAi<{status:string;details?:{result_id?:string;error?:string}}>("runs/"+response.run_id,"admin",accountId);
        if(next.status==="failed"){setRunStatus("failed");throw new Error(next.details?.error??"The analysis failed.");}
        if(next.status==="queued")setRunStatus("queued");
        else if(next.status==="running"||next.status==="processing")setRunStatus("processing");
        if(next.details?.result_id){
          const result=await callScmAi<{result:unknown}>("performance/results/"+next.details.result_id,"admin",accountId);
          const loaded=normalizeAnalysis(result.result,next.details.result_id);
          if(!loaded){setRunStatus("failed");throw new Error("The saved analysis response was invalid.");}
          setRunStatus("completed");
          showAnalysis(loaded);recordSaved(response.run_id,loaded);return;
        }
      }
      throw new Error("The analysis is still processing. Check the saved analyses list.");
    }catch(err){setRunStatus("failed");setError((err as Error).message);}finally{setBusy(false);}
  }
  const runStatusLabel:Record<typeof runStatus,string>={idle:"",submitting:"Request received",queued:"Queued",processing:"Processing analysis",completed:"Analysis completed",failed:"Failed"};
  return <><AgentHeader title="Student performance analysis" description="Review academic evidence and prepare student support plans." integrated={enabled} link={demo?undefined:base+"/settings"}><button className="button button-primary" disabled={!enabled||busy} onClick={analyze}><Sparkles size={16}/>{busy?"Analyzing…":"Run AI analysis"}</button></AgentHeader>
  {runStatus!=="idle"&&<div style={{marginBottom:12}}><span className={"ai-status-pill "+(runStatus==="completed"?"good":runStatus==="failed"?"bad":"")} role="status"><span className="ai-status-dot" aria-hidden="true"/>{runStatusLabel[runStatus]}</span></div>}
  <div className="module-hero"><span className="feature-icon cobalt"><Activity size={21}/></span><div><h2>Evidence-based academic review</h2><p>Use attendance, assessment trends, and assignment data alongside teacher observations.</p></div></div>
  <FilterBar data={data} filters={filters} setFilters={setFilters} showStaff={false}/>
  <div className="padded-panel panel"><label className="stack-field">Student scope<select value={student} onChange={e=>setStudent(e.target.value)}><option value="">{scopedStudents.length ? `All eligible students (${scopedStudents.length})` : "No students in selected scope"}</option>{scopedStudents.map(row=><option key={row.id} value={row.id}>{String(row.name)}{row.admission_number ? ` · ${String(row.admission_number)}` : ""}</option>)}</select></label></div>
  {error&&<Notice type="error">{error}</Notice>}
  <div ref={analysisRef}/>
  {busy&&!analysis?<SkeletonLoader variant="ai" label="Processing student performance analysis"/>:analysis?<><div className="report-kpis"><div><span>Students analyzed</span><strong><AnimatedCounter value={analysis.analyzed}/></strong></div><div><span>Average attendance</span><strong><AnimatedCounter value={analysis.average_attendance} suffix="%"/></strong></div><div><span>Average assessment</span><strong><AnimatedCounter value={analysis.average_assessment} suffix="%"/></strong></div><div><span>Review findings</span><strong><AnimatedCounter value={analysis.findings.length}/></strong></div></div>{analysis.missing.length>0&&<Notice>Missing data · {analysis.missing.join(", ")}</Notice>}
    <div className="panel-stack">{analysis.findings.map((finding,idx)=><AnimatedCard index={idx} key={finding.student_id}><section className="panel padded-panel"><div className="panel-head"><div><h2>{rowName(data,"students",finding.student_id)}</h2><p>{finding.summary}</p></div></div><ul style={{listStyle:"disc",marginLeft:20}}>{finding.recommendations.map(item=><li key={item}>{item}</li>)}</ul><details style={{margin:"10px 0"}}><summary>Supporting academic records</summary><dl className="details-grid">{Object.entries(analysis.evidence[finding.student_id]??{}).map(([key,value])=><div key={key}><dt>{label(key)}</dt><dd>{formatEvidenceValue(value)}</dd></div>)}</dl></details><div className="row-field"><Link className="button button-secondary" href={base+"/ai/interventions?create=1"}><ClipboardCheck size={16}/> Create intervention plan</Link><Link className="button button-secondary" href={base+"/ai/communication?student="+finding.student_id}>Notify subject teachers</Link><Link className="button button-ghost" href={base+"/reports/students/"+finding.student_id}>Download report</Link></div></section></AnimatedCard>)}</div>{!analysis.findings.length&&<div className="panel"><Empty title="No findings for this scope"/></div>}</>:<section className="panel"><Empty title="No analysis selected" text="Select a scope and run an analysis, or open a result from the history."/></section>}
  <section style={{marginTop:15}}><div className="panel-head"><h2>Saved analyses</h2></div><RecordTable data={data} items={savedRows} columns={["created_at","run_id"]} renderAction={row=><button type="button" className="text-link" onClick={()=>void openSaved(row)}>Open analysis</button>}/></section></>;
}
type Dataset={tool:string;count:number;records:Record<string,unknown>[]};
type Message={id?:string;role:"user"|"assistant";body:string;sources?:{tool:string;count:number}[];links?:{label:string;path:string}[];datasets?:Dataset[];follow_up?:string[]};
function ResultTables({datasets}:{datasets:Dataset[]}){
  return <>{datasets.map((set,i)=>{
    const keys=[...new Set(set.records.flatMap(row=>Object.keys(row)))].slice(0,10);
    return <details key={set.tool+i} className="tool-result"><summary>{label(set.tool)} ? {set.count} records</summary><div className="table-scroll"><table><thead><tr>{keys.map(key=><th key={key}>{label(key)}</th>)}</tr></thead><tbody>{set.records.map((row,index)=><tr key={index}>{keys.map(key=><td key={key}>{Array.isArray(row[key])?(row[key] as unknown[]).map(label).join(", "):typeof row[key]==="object"&&row[key]!==null?Object.entries(row[key] as Record<string,unknown>).map(([name,value])=>name+" "+label(value)).join(", "):label(row[key])}</td>)}</tr>)}</tbody></table></div></details>;
  })}</>;
}
type Conversation={id:string;title:string;messages?:Message[]};
export function AssistantAgent({enabled,base,role,accountId}:{enabled:boolean;base:string;role:Role;accountId?:string}){
  const hasHistory=role==="admin";
  const [conversation,setConversation]=useState<string>();
  const [history,setHistory]=useState<Conversation[]>([]);
  const [messages,setMessages]=useState<Message[]>([]);
  const [prompt,setPrompt]=useState("");
  const [search,setSearch]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [showHistory,setShowHistory]=useState(false);
  useEffect(()=>{
    if(!enabled||!hasHistory)return;
    let current=true;
    callScmAi<{items:Conversation[]}>("assistant/conversations",role,accountId)
      .then(result=>{if(current)setHistory(result.items);})
      .catch(error=>{if(current)setError(error.message);});
    return ()=>{current=false;};
  },[enabled,role,accountId,hasHistory]);
  async function send(text:string){
    if(!text.trim()||busy||!enabled)return;
    setBusy(true);setError("");setPrompt("");setMessages(old=>[...old,{role:"user",body:text}]);
    try{
      const result=await callScmAi<{conversation_id:string;title:string;message:Message}>("assistant/chat",role,accountId,{request_id:crypto.randomUUID(),conversation_id:conversation,question:text});
      setConversation(result.conversation_id);setMessages(old=>[...old,result.message]);
      if(hasHistory)setHistory(old=>old.some(item=>item.id===result.conversation_id)?old:[{id:result.conversation_id,title:result.title},...old]);
    }catch(err){setError((err as Error).message);setMessages(old=>old.slice(0,-1));setPrompt(text);}finally{setBusy(false);}
  }
  async function open(id:string){
    setError("");
    try{const result=await callScmAi<Conversation>("assistant/conversations/"+id,role,accountId);setConversation(id);setMessages(result.messages??[]);setShowHistory(false);}
    catch(err){setError((err as Error).message);}
  }
  function newChat(){
    setConversation(undefined);
    setMessages([]);
    setError("");
    setShowHistory(false);
    if(!hasHistory)setPrompt("");
  }
  const suggestions=role==="admin"?["Which classes have low attendance?","Show syllabus progress by subject.","Who has pending attendance records?"]:["What classes are scheduled for me tomorrow?","Show my syllabus progress.","Which assignments are pending?"];
  return <><AgentHeader title="Academic assistant" description="Ask questions about authorized academic records." integrated={enabled}>
      {!hasHistory&&<button type="button" className="button button-primary" disabled={busy} onClick={newChat}><Plus size={16}/> New chat</button>}
    </AgentHeader>
    <div className={hasHistory?"chat-layout":undefined}>
      {hasHistory&&<>
      <div className="chat-history-mobile-bar">
        <button type="button" className="button button-secondary" aria-expanded={showHistory} onClick={()=>setShowHistory(v=>!v)}>
          {showHistory?"Hide conversations":`Conversations (${history.length})`}
        </button>
        <button type="button" className="button button-primary" disabled={busy} onClick={newChat}>
          <Plus size={16}/> New chat
        </button>
      </div>
      <aside className={"panel padded-panel chat-history "+(showHistory?"chat-history-open":"")}><h2>Conversations</h2><button type="button" className="button button-primary" disabled={busy} onClick={newChat}><Plus size={16}/> New conversation</button><input aria-label="Search conversations" placeholder="Search history…" value={search} onChange={e=>setSearch(e.target.value)}/>{history.filter(item=>item.title.toLowerCase().includes(search.toLowerCase())).map(item=><button type="button" disabled={busy} className={"button "+(item.id===conversation?"button-primary":"button-secondary")} key={item.id} onClick={()=>open(item.id)}>{item.title}</button>)}</aside>
      </>}
    <section className="panel padded-panel chat-main"><div className="message-list" aria-live="polite">{messages.length?messages.map((message,i)=><div className={"message "+message.role} key={message.id??i}><strong>{message.role==="user"?"You":"Academic assistant"}</strong><div>{message.body}</div>{message.datasets&&<ResultTables datasets={message.datasets}/>}
    {message.follow_up?.length?<div className="section-tabs" style={{marginTop:8,marginBottom:2}}>{message.follow_up.filter(Boolean).map((suggestion,index)=><button type="button" key={index} onClick={()=>setPrompt(suggestion.slice(0,4000))} disabled={busy}>{suggestion}</button>)}</div>:null}{message.sources?.map(source=><small key={source.tool} style={{marginRight:9}}>{label(source.tool)} · {source.count} records</small>)}{message.links?.filter(link=>/^\/(reports|ai)\//.test(link.path)).map(link=><Link className="text-link" key={link.path} href={base+link.path}>{link.label}</Link>)}</div>):<><div className="module-hero"><span className="feature-icon cobalt"><Sparkles size={21}/></span><div><h2>What would you like to know?</h2><p>Ask about attendance, results, teaching schedules, or syllabus progress.</p></div></div><div className="section-tabs">{suggestions.map(item=><button type="button" key={item} disabled={!enabled} onClick={()=>setPrompt(item)}>{item}</button>)}</div></>}{busy&&<div className="message" role="status" aria-label="Retrieving academic records"><strong>Academic assistant</strong><div className="typing-dots" aria-hidden="true"><i/><i/><i/></div></div>}</div>
    {error&&<Notice type="error">{error}</Notice>}
    <form className="record-form" onSubmit={e=>{e.preventDefault();void send(prompt);}}><label className="stack-field">Your question<textarea placeholder="Ask about your academic workspace…" maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={!enabled} required/></label><div className="form-actions"><button className="button button-primary" disabled={!enabled||busy||!prompt.trim()}><Send size={16}/>{busy?"Retrieving records…":"Send question"}</button></div></form></section></div></>;
}

export function CommunicationAgent({ data, base, run, studentId, recipientId }: {
  data: Data;
  base: string;
  run: RunCommand;
  studentId?: string;
  recipientId?: string;
}) {
  const student = list(data, "students").find(row => row.id === studentId);
  const initialStaffIds = student
    ? [...new Set(list(data, "staff_assignments")
        .filter(assignment => assignment.active === true && assignment.batch_id === student.batch_id)
        .map(assignment => String(assignment.staff_id)))]
    : recipientId ? [recipientId] : [];

  return (
    <>
      <PageHeading title="Communication & notifications" detail="Send staff messages through the website." />
      <InAppStaffMessages key={`${studentId ?? ""}:${recipientId ?? ""}`} data={data} base={base} run={run} initialStaffIds={initialStaffIds} />
    </>
  );
}
