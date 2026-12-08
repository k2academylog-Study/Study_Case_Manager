"use client";
import { PageText } from "@/components/page-content";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Award } from "lucide-react";
const categories = ["All results", "CBSE Class 10", "CBSE Class 12", "JEE", "NEET", "Academic improvement"];
export function ResultsDirectory() {
  const [category, setCategory] = useState(categories[0]);
  return <><div className="filter-chips" role="group" aria-label="Filter results">{categories.map(value => <button key={value} aria-pressed={category === value} onClick={() => setCategory(value)}><PageText scope="catalogue.results" fallback={value} /></button>)}</div><div className="result-panel" aria-live="polite"><div className="result-icon"><Award size={40} strokeWidth={1.25} /></div><p className="eyebrow"><PageText scope="catalogue.results" fallback={category === "All results" ? "VERIFIED ACHIEVEMENTS" : category.toUpperCase()} /></p><h3><PageText field="results-directory.ResultsDirectory.10vk42u" fallback="Every achievement deserves" /><br /><PageText field="results-directory.ResultsDirectory.3xono0" fallback="a story told well." /></h3><p><PageText scope="catalogue.results" fallback={category === "All results" ? "Verified student results and approved improvement stories will be published here." : `Approved ${category} results will appear here when available.`} /> <PageText field="results-directory.ResultsDirectory.1cepfr1" fallback="Student names, photographs and scores are shared only with appropriate consent." /></p><Link className="text-link" href="/contact"><PageText field="results-directory.ResultsDirectory.hjxgo8" fallback="Ask the academy about results" /> <ArrowUpRight size={18} /></Link></div></>;
}
