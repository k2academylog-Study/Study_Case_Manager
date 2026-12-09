"use client";
import { scmFetch, scmJson } from "@/lib/scm-browser";
import { scmPath } from "@/lib/scm-path";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Notice } from "./ui";

export function RecordFile({type,id,exists,editable=true,version}:{type:"student"|"staff"|"institution"|"assignment";id:string;exists:boolean;editable?:boolean;version?:string}){
  const router=useRouter();
  const [busy,setBusy]=useState(false);
  const [rev,setRev]=useState(0);
  const [status,setStatus]=useState<{error?:string;success?:string}>({});
  const attachment=type==="assignment";
  const name=attachment?"attachment":type==="institution"?"logo":"profile photo";
  const path=scmPath("/api/files?type="+type+"&id="+id);
  const hasFile=exists||rev>0;
  const previewUrl=path+"&v="+encodeURIComponent((version??"")+":"+rev);
  async function upload(file:File|undefined){
    if(!file)return;
    setBusy(true);setStatus({});
    try{
      const data=new FormData();
      data.set("type",type);data.set("id",id);data.set("file",file);
      const response=await scmFetch("/api/files",{method:"POST",body:data});
      const result=await scmJson<{error?:string}>(response,"File upload failed.");
      if(!response.ok)throw new Error(result.error);
      setRev(value=>value+1);
      setStatus({success:name.charAt(0).toUpperCase()+name.slice(1)+" saved."});router.refresh();
    }catch(error){setStatus({error:(error as Error).message});}
    finally{setBusy(false);}
  }
  return <div className="row-field" style={{alignItems:"center"}}>
    {hasFile&&type==="institution"&&<img src={previewUrl} alt="Institution logo" style={{width:44,height:44,objectFit:"contain",borderRadius:10,border:"1px solid var(--line)",background:"#fff",padding:4}}/>}
    {hasFile&&<a className="button button-secondary" href={previewUrl} target="_blank" rel="noreferrer">View {name}</a>}
    {editable&&<label className="button button-secondary upload-label"><Upload size={15}/>{busy?"Uploading…":(hasFile?"Replace ":"Upload ")+name}<input type="file" disabled={busy} aria-label={"Upload "+name} accept={attachment?".pdf,.png,.jpg,.jpeg,.webp":type==="institution"?".png,.jpg,.jpeg":".png,.jpg,.jpeg,.webp"} onChange={e=>{void upload(e.target.files?.[0]);e.target.value="";}}/></label>}
    {status.error&&<Notice type="error">{status.error}</Notice>}
    {status.success&&<Notice type="success">{status.success}</Notice>}
  </div>;
}
