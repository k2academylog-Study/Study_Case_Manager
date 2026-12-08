"use client";
import { PageText } from "@/components/page-content";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, BookOpen } from "lucide-react";
const subjects: Record<string, string> = {
  Tamil: "Language, expression and a deeper connection with the written word.",
  English: "Confident communication, thoughtful reading and clear expression.",
  Mathematics: "Conceptual understanding, logical reasoning and purposeful problem-solving.",
  Science: "Curiosity, observation and understanding the world through scientific thinking.",
  "Social Science": "Understanding people, places, history and the connections between them.",
  Physics: "Explore the principles behind motion, energy and the physical world.",
  Chemistry: "Connect ideas about matter, reactions and the patterns of chemistry.",
  Biology: "Build a clearer understanding of living systems and the science of life.",
  "Computer Science": "Computational thinking, structured logic and problem-solving through technology.",
};
export function FacultySubjects() {
  const [subject, setSubject] = useState("Mathematics");
  return <><div className="filter-chips faculty-chips" role="group" aria-label="Explore subject focus">{Object.keys(subjects).map(value => <button key={value} aria-pressed={subject === value} onClick={() => setSubject(value)}><PageText scope="catalogue.faculty" fallback={value} /></button>)}</div><div className="subject-spotlight" aria-live="polite"><BookOpen size={35} /><div><p className="eyebrow"><PageText field="faculty-subjects.FacultySubjects.1qa5cq3" fallback="SUBJECT FOCUS" /></p><h3><PageText scope="catalogue.faculty" fallback={subject} /></h3><p><PageText scope="catalogue.faculty" fallback={subjects[subject]} /></p></div><Link className="text-link" href="/admissions"><PageText field="faculty-subjects.FacultySubjects.3q12dt" fallback="Ask about teaching support" /> <ArrowUpRight size={18} /></Link></div></>;
}
