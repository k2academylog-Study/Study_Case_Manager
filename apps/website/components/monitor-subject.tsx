"use client";
import { contentFieldId } from "@/lib/page-content-values";
import { PageText, usePageValue } from "./page-content";

export function MonitorSubject({ subject, score, index }: { subject: string; score: string; index: number }) {
  const value = usePageValue();
  const percent = value(contentFieldId("catalogue.monitoring", score), score);
  return <div><span><PageText scope="catalogue.monitoring" fallback={subject} /></span><i><b className={`subject-bar-${index}`} style={{ width: percent }} /></i><small>{percent}</small></div>;
}
