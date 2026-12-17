export async function readSpreadsheet(file:File){
  if(file.size>3_000_000)throw new Error("Use a CSV or Excel file under 3 MB.");
  const {Workbook}=await import("exceljs");
  const workbook=new Workbook();
  let worksheet;
  if(file.name.toLowerCase().endsWith(".xlsx")){
    await workbook.xlsx.load(await file.arrayBuffer());
    worksheet=workbook.worksheets[0];
  }else if(file.name.toLowerCase().endsWith(".csv")){
    return parseCsv(await file.text());
  }else throw new Error("Select a CSV or XLSX spreadsheet.");
  if(!worksheet)return [];
  if(worksheet.rowCount>2001 || worksheet.columnCount>80)throw new Error("The spreadsheet is too large.");
  const headers:Array<string>=[];
  worksheet.getRow(1).eachCell((cell,index)=>{headers[index]=cell.text.trim().toLowerCase().replace(/^\ufeff/,"");});
  const rows:Record<string,string>[]=[];
  worksheet.eachRow((row,i)=>{
    if(i===1)return;
    const values:Record<string,string>={};
    row.eachCell({includeEmpty:true},(cell,index)=>{const header=headers[index];if(header)values[header]=cell.value instanceof Date?cell.value.toISOString().slice(0,10):cell.text;});
    rows.push(values);
  });
  return rows;
}
function parseCsv(input:string){
  const rows:string[][]=[]; let row:string[]=[]; let value=""; let quoted=false;
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted && c==='"' && input[i+1]==='"'){value+='"';i++;}
    else if(c==='"')quoted=!quoted;
    else if(!quoted && (c===","||c==="\n")){
      row.push(value.replace(/\r$/,""));value="";
      if(c==="\n"){rows.push(row);row=[];}
    }else value+=c;
  }
  if(quoted)throw new Error("A quoted CSV field is incomplete.");
  if(value.length||row.length)rows.push([...row,value.replace(/\r$/,"")]);
  const [first,...rest]=rows;
  if(!first)return [];
  const headers=first.map(key=>key.trim().toLowerCase().replace(/^\ufeff/,""));
  return rest.filter(r=>r.some(Boolean)).map(r=>Object.fromEntries(headers.flatMap((key,i)=>key?[[key,r[i]??""]]:[])));
}
export function downloadCsv(title:string, columns:string[], rows:unknown[][]){
  const encode=(value:unknown)=>'"'+String(value??"").replace(/^[\s]*[=+@-]/,match=>"'"+match).replaceAll('"','""')+'"';
  const content=[columns,...rows].map(row=>row.map(encode).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([content],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=title+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export function parseChapterImportRows(rows:Record<string,string>[], startingPosition=1){
  if(!rows.length)throw new Error("No chapter rows found in the file.");
  if(rows.length>300)throw new Error("Import between 1 and 300 chapters at a time.");
  return rows.map((row,index)=>{
    const rawName=row.name??row["chapter name"]??row.chapter_name??row.chapter??row.title??"";
    const name=String(rawName).trim();
    if(!name)throw new Error(`Row ${index+2}: Chapter name is required.`);
    const rawPos=row.position??row.order??row["chapter position"]??row.chapter_position??row.number??row.no??row["#"]??"";
    const posText=String(rawPos).trim();
    const position=posText?Number(posText):startingPosition+index;
    if(!Number.isInteger(position)||position<1)throw new Error(`Row ${index+2}: Chapter position must be a whole number starting from 1.`);
    return {name,position};
  });
}

export interface SyllabusImportRow {
  chapterName: string;
  chapterPosition: number;
  topicName: string | null;
  topicDescription: string | null;
  estimatedMinutes: number;
  weight: number;
  subtopicName: string | null;
  subtopicMinutes: number;
  subtopicDescription: string | null;
}

export const syllabusImportTemplateColumns = [
  "chapter",
  "chapter_order",
  "topic",
  "estimated_minutes",
  "weight",
  "topic_description",
  "subtopic",
  "subtopic_minutes",
  "subtopic_description",
] as const;

export function syllabusImportTemplateRows(): unknown[][] {
  return [
    ["Chapter 1: Foundations", 1, "Core Principles", 45, 1, "Overview and key definitions", "Basic Terminology", 20, "Essential terms and notation"],
    ["Chapter 1: Foundations", 1, "Core Principles", 45, 1, "", "Worked Examples", 25, "Guided practice problems"],
    ["Chapter 1: Foundations", 1, "Applications", 40, 2, "Problem-solving strategies", "", "", ""],
    ["Chapter 2: Core Concepts", 2, "Laws & Formulas", 50, 1, "Derivations and standard formulas", "", "", ""],
  ];
}

export function parseSyllabusImportRows(
  rows: Record<string, string>[],
  startingPosition = 1,
  existingChapters: Array<Record<string, unknown>> = [],
): SyllabusImportRow[] {
  const nonEmpty = rows.filter(row => Object.values(row).some(v => String(v ?? "").trim()));
  if (!nonEmpty.length) throw new Error("No syllabus rows found in the file.");
  if (nonEmpty.length > 300) throw new Error("Import between 1 and 300 syllabus rows at a time.");

  const chapterPositions = new Map<string, number>();
  for (const ch of existingChapters) {
    const key = String(ch.name ?? "").trim().toLowerCase();
    const pos = Number(ch.position ?? 0);
    if (key && Number.isInteger(pos) && pos >= 1 && !chapterPositions.has(key)) {
      chapterPositions.set(key, pos);
    }
  }
  let nextAutoPosition = Math.max(1, startingPosition);

  return nonEmpty.map((row, index) => {
    const rowLabel = `Row ${index + 2}`;
    const rawChapter = row.chapter ?? row["chapter name"] ?? row.chapter_name ?? row.name ?? row.title ?? "";
    const chapterName = String(rawChapter).trim();
    if (!chapterName) throw new Error(`${rowLabel}: Chapter name is required.`);

    const chapterKey = chapterName.toLowerCase();
    const rawOrder =
      row.chapter_order ?? row["chapter order"] ?? row.position ?? row.order ??
      row["chapter position"] ?? row.chapter_position ?? row.number ?? row.no ?? row["#"] ?? "";
    const orderText = String(rawOrder).trim();

    let chapterPosition: number;
    if (orderText) {
      chapterPosition = Number(orderText);
      if (!Number.isInteger(chapterPosition) || chapterPosition < 1 || chapterPosition > 1000) {
        throw new Error(`${rowLabel}: Chapter order must be a whole number between 1 and 1000.`);
      }
      if (!chapterPositions.has(chapterKey)) {
        chapterPositions.set(chapterKey, chapterPosition);
        if (chapterPosition >= nextAutoPosition) nextAutoPosition = chapterPosition + 1;
      }
    } else if (chapterPositions.has(chapterKey)) {
      chapterPosition = chapterPositions.get(chapterKey)!;
    } else {
      chapterPosition = nextAutoPosition++;
      chapterPositions.set(chapterKey, chapterPosition);
    }

    const rawTopic = row.topic ?? row["topic name"] ?? row.topic_name ?? "";
    const topicName = String(rawTopic).trim() || null;

    const rawSubtopic = row.subtopic ?? row["subtopic name"] ?? row.subtopic_name ?? "";
    const subtopicName = String(rawSubtopic).trim() || null;

    if (subtopicName && !topicName) {
      throw new Error(`${rowLabel}: Topic name is required whenever a subtopic is entered.`);
    }

    const rawMinutes =
      row.estimated_minutes ?? row["estimated minutes"] ?? row.topic_minutes ?? row["topic minutes"] ?? row.minutes ?? "";
    const minutesText = String(rawMinutes).trim();
    const estimatedMinutes = minutesText ? Number(minutesText) : 45;
    if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 10000) {
      throw new Error(`${rowLabel}: Estimated minutes must be a whole number starting from 1.`);
    }

    const rawWeight = row.weight ?? row.topic_weight ?? row["topic weight"] ?? "";
    const weightText = String(rawWeight).trim();
    const weight = weightText ? Number(weightText) : 1;
    if (!Number.isFinite(weight) || weight < 1 || weight > 1000) {
      throw new Error(`${rowLabel}: Weight must be a number of at least 1.`);
    }

    const rawSubMinutes =
      row.subtopic_minutes ?? row["subtopic minutes"] ?? row.subtopic_estimated_minutes ?? "";
    const subMinutesText = String(rawSubMinutes).trim();
    const subtopicMinutes = subMinutesText ? Number(subMinutesText) : 15;
    if (!Number.isInteger(subtopicMinutes) || subtopicMinutes < 1 || subtopicMinutes > 10000) {
      throw new Error(`${rowLabel}: Subtopic minutes must be a whole number starting from 1.`);
    }

    const rawTopicDesc = row.topic_description ?? row["topic description"] ?? row.description ?? "";
    const topicDescription = String(rawTopicDesc).trim() || null;

    const rawSubDesc = row.subtopic_description ?? row["subtopic description"] ?? "";
    const subtopicDescription = String(rawSubDesc).trim() || null;

    return {
      chapterName,
      chapterPosition,
      topicName,
      topicDescription,
      estimatedMinutes,
      weight,
      subtopicName,
      subtopicMinutes,
      subtopicDescription,
    };
  });
}
