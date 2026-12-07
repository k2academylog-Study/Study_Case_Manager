import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { Fragment } from "react";
import type { Report } from "./report";

const s = StyleSheet.create({
  page: { paddingTop: 47, paddingHorizontal: 43, paddingBottom: 66, fontFamily: "Helvetica", fontSize: 9, color: "#1b2037" },
  academicHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 17, borderBottomWidth: 1, borderBottomColor: "#dbe4f0" },
  academicIdentity: { flexDirection: "row", alignItems: "center", flex: 1, paddingRight: 12 },
  academicTitle: { fontSize: 23, fontFamily: "Helvetica-Bold", marginBottom: 16, color: "#102448", lineHeight: 1.18 },
  academicInfo: { flexDirection: "row", flexWrap: "wrap", paddingVertical: 12, paddingHorizontal: 15, backgroundColor: "#f4f7fc", borderRadius: 6, borderWidth: 0.6, borderColor: "#dce6f4", marginBottom: 21 },
  academicInfoItem: { width: "50%", paddingVertical: 5, paddingRight: 11 },
  academicEyebrow: { color: "#dc2626", fontFamily: "Helvetica-Bold", fontSize: 8, letterSpacing: 1.2, marginTop: 24, marginBottom: 8 },
  section: { marginTop: 17, marginBottom: 8, fontSize: 11, fontFamily: "Helvetica-Bold", color: "#123477" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#e2e8f5" },
  header: { backgroundColor: "#eaf2ff", fontFamily: "Helvetica-Bold", color: "#123477" },
  cell: { flex: 1, paddingVertical: 7, paddingHorizontal: 6, lineHeight: 1.35, fontSize: 8.5 },
  denseCell: { paddingVertical: 6, paddingHorizontal: 4, fontSize: 7.4, lineHeight: 1.3 },
  kpis: { flexDirection: "row", flexWrap: "wrap", marginBottom: 7, gap: 8 },
  kpi: { width: "31.7%", minHeight: 58, paddingVertical: 10, paddingHorizontal: 11, backgroundColor: "#f4f7fc", borderRadius: 5, borderWidth: 0.6, borderColor: "#dce6f4" },
  kpiVal: { fontSize: 15, fontFamily: "Helvetica-Bold", color: "#123477", marginBottom: 5 },
  kpiLabel: { color: "#5d6b83", fontSize: 8.5, lineHeight: 1.3 },
  academicAnswer: { marginTop: 9, paddingTop: 12, paddingBottom: 7, paddingHorizontal: 15, backgroundColor: "#f8fbff", borderLeftWidth: 2, borderLeftColor: "#1d4ed8" },
  academicAnswerLabel: { color: "#123477", fontSize: 9, fontFamily: "Helvetica-Bold", marginBottom: 7 },
  academicAnswerBody: { color: "#27374f", fontSize: 9.5, lineHeight: 1.5 },
  chart: { flexDirection: "row", gap: 5, alignItems: "flex-end", height: 65, marginTop: 5 },
  bar: { flex: 1, alignItems: "center" },
  barFill: { backgroundColor: "#2563eb", width: 19, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  chartLabel: { fontSize: 7, marginTop: 2 },
  footer: { position: "absolute", bottom: 27, left: 43, right: 43, paddingTop: 10, borderTopWidth: 0.7, borderTopColor: "#dce6f4", flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: "#66758f" },
  signature: { position: "absolute", bottom: 55, left: 43, right: 43, color: "#66758f", fontSize: 8.5 },
  guidancePage: { paddingTop: 47, paddingHorizontal: 43, paddingBottom: 66, fontFamily: "Helvetica", fontSize: 10, color: "#17233b" },
  guidanceTopRule: { position: "absolute", top: 0, left: 0, right: 0, height: 7, backgroundColor: "#1d4ed8" },
  guidanceHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: "#dbe4f0" },
  guidanceIdentity: { flexDirection: "row", alignItems: "center", flex: 1, paddingRight: 12 },
  guidanceLogo: { width: 43, height: 43, objectFit: "contain", marginRight: 11 },
  guidanceBrand: { fontFamily: "Helvetica-Bold", fontSize: 12, color: "#123477", lineHeight: 1.25 },
  guidanceBrandSub: { fontSize: 8, color: "#66758f", marginTop: 3, letterSpacing: 1 },
  guidanceAudience: { maxWidth: 170, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: "#eff6ff", borderRadius: 4, color: "#1e40af", fontSize: 7.5, fontFamily: "Helvetica-Bold", textAlign: "right", lineHeight: 1.4 },
  guidanceIntro: { paddingTop: 25, paddingBottom: 19 },
  guidanceEyebrow: { color: "#dc2626", fontFamily: "Helvetica-Bold", fontSize: 8, letterSpacing: 1.2, marginBottom: 8 },
  guidanceTitle: { color: "#102448", fontFamily: "Helvetica-Bold", fontSize: 23, lineHeight: 1.16 },
  guidanceMeta: { flexDirection: "row", flexWrap: "wrap", paddingVertical: 13, paddingHorizontal: 16, backgroundColor: "#f4f7fc", borderRadius: 6, borderWidth: 0.6, borderColor: "#dce6f4" },
  guidanceMetaItem: { width: "50%", paddingVertical: 6, paddingRight: 12 },
  guidanceMetaLabel: { color: "#62728d", fontSize: 7.5, fontFamily: "Helvetica-Bold", letterSpacing: 0.7, marginBottom: 4 },
  guidanceMetaValue: { color: "#17233b", fontSize: 10, lineHeight: 1.3 },
  guidanceNotice: { marginTop: 17, paddingVertical: 10, paddingHorizontal: 14, borderLeftWidth: 3, borderLeftColor: "#dc2626", backgroundColor: "#fff8f8" },
  guidanceNoticeText: { color: "#743436", fontSize: 8.5, lineHeight: 1.4 },
  guidanceSectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 26, marginBottom: 12 },
  guidanceSectionTitle: { color: "#123477", fontSize: 9, fontFamily: "Helvetica-Bold", letterSpacing: 1 },
  guidanceSectionRule: { marginLeft: 13, flex: 1, borderBottomWidth: 1, borderBottomColor: "#dce6f4" },
  guidanceBlock: { marginBottom: 11, paddingVertical: 14, paddingHorizontal: 17, backgroundColor: "#ffffff", borderWidth: 0.7, borderColor: "#dce6f4", borderRadius: 6 },
  guidanceSingleBlock: { paddingVertical: 21, paddingHorizontal: 22, backgroundColor: "#f8fbff", borderLeftWidth: 3, borderLeftColor: "#1d4ed8" },
  guidanceBlockNumber: { color: "#dc2626", fontFamily: "Helvetica-Bold", fontSize: 8, letterSpacing: 1, marginBottom: 6 },
  guidanceBlockTitle: { color: "#123477", fontFamily: "Helvetica-Bold", fontSize: 11.5, lineHeight: 1.25, marginBottom: 9 },
  guidanceBlockBody: { color: "#27374f", fontSize: 10, lineHeight: 1.55 },
  guidanceSingleBody: { fontSize: 11, lineHeight: 1.65 },
  guidanceEmpty: { color: "#62728d", fontSize: 10, lineHeight: 1.5 },
  guidanceFooter: { position: "absolute", bottom: 27, left: 43, right: 43, paddingTop: 10, borderTopWidth: 0.7, borderTopColor: "#dce6f4", flexDirection: "row", justifyContent: "space-between", color: "#66758f", fontSize: 8 },
});

const isLongAnswer = (value: string) => value.length > 220 || value.split("\n").length > 3;

export function AcademicPdf({ report, demo = false }: { report: Report; demo?: boolean }) {
  return (
    <Document title={report.title} author={report.institution}>
      <Page size="A4" style={s.page}>
        <View style={s.guidanceTopRule} fixed />
        <View style={s.academicHeader} wrap={false}>
          <View style={s.academicIdentity}>
            {report.logo && <Image src={report.logo} style={s.guidanceLogo} />}
            <View>
              <Text style={s.guidanceBrand}>{report.institution}</Text>
              <Text style={s.guidanceBrandSub}>STUDY CASE MANAGER</Text>
            </View>
          </View>
          <Text style={s.guidanceAudience}>{demo ? "DEMONSTRATION REPORT" : "ACADEMIC REPORT"}</Text>
        </View>
        <Text style={s.academicEyebrow}>ACADEMIC PERFORMANCE</Text>
        <Text style={s.academicTitle}>{report.title}</Text>
        <View style={s.academicInfo} wrap={false}>
          {report.person && <View style={s.academicInfoItem}>
            <Text style={s.guidanceMetaLabel}>REPORT SUBJECT</Text>
            <Text style={s.guidanceMetaValue}>{report.person}</Text>
          </View>}
          <View style={s.academicInfoItem}>
            <Text style={s.guidanceMetaLabel}>ACADEMIC YEAR</Text>
            <Text style={s.guidanceMetaValue}>{report.academicYear}</Text>
          </View>
          <View style={s.academicInfoItem}>
            <Text style={s.guidanceMetaLabel}>REPORTING PERIOD</Text>
            <Text style={s.guidanceMetaValue}>{report.period}</Text>
          </View>
          <View style={s.academicInfoItem}>
            <Text style={s.guidanceMetaLabel}>GENERATED</Text>
            <Text style={s.guidanceMetaValue}>{report.generated}</Text>
          </View>
        </View>
        <View style={s.kpis}>
          {report.metrics.map(([label, value]) => (
            <View style={s.kpi} key={label} wrap={false}>
              <Text style={s.kpiVal}>{value}</Text>
              <Text style={s.kpiLabel}>{label}</Text>
            </View>
          ))}
        </View>
        {report.trend.some(point => point.Attendance !== null) && (
          <View wrap={false}>
            <Text style={s.section}>Weekly attendance</Text>
            <View style={s.chart}>
              {report.trend.map(row => (
                <View key={row.date} style={s.bar}>
                  <Text style={s.chartLabel}>{row.Attendance === null ? "" : row.Attendance + "%"}</Text>
                  <View style={{ ...s.barFill, height: Math.max(0, (row.Attendance ?? 0) * 0.41) }} />
                  <Text style={s.chartLabel}>{row.date}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
        {report.sections.map(section => (
          <View key={section.title}>
            <Text style={s.section} minPresenceAhead={26}>
              {section.title}
            </Text>
            <View style={[s.row, s.header]} wrap={false}>
              {section.headers.map(item => (
                <Text key={item} style={[s.cell, ...(section.headers.length > 5 ? [s.denseCell] : [])]}>
                  {item}
                </Text>
              ))}
            </View>
            {section.rows.length ? (
              section.rows.map((row, i) => (
                <Fragment key={i}>
                  <View style={s.row} wrap={false}>
                    {row.map((cell, j) => (
                      <Text style={[s.cell, ...(section.headers.length > 5 ? [s.denseCell] : [])]} key={j}>
                        {isLongAnswer(cell) ? "Full response below" : cell}
                      </Text>
                    ))}
                  </View>
                  {row.map((cell, j) => isLongAnswer(cell) && (
                    <View style={s.academicAnswer} key={j}>
                      <Text style={s.academicAnswerLabel} minPresenceAhead={28}>
                        {section.headers[j] ?? "Response"}{section.rows.length > 1 ? ` · Entry ${i + 1}` : ""}
                      </Text>
                      <Text style={s.academicAnswerBody}>{cell}</Text>
                    </View>
                  ))}
                </Fragment>
              ))
            ) : (
              <Text style={s.cell}>No records for this period.</Text>
            )}
          </View>
        ))}
        <Text style={s.signature} fixed render={({ pageNumber, totalPages }) =>
          pageNumber === totalPages ? `${report.signature ?? "Authorized signature"} __________________________` : ""
        } />
        <View style={s.footer} fixed>
          <Text>Generated {report.generated}  |  Confidential academic report</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export type ScopedGuidancePdfData = {
  institution: string;
  logo?: string;
  audienceLabel: string;
  title: string;
  studentName: string;
  studentId: string;
  classBatch: string;
  reportDate: string;
  psychologistName: string;
  psychologistDesignation: string;
  generatedAt: string;
  confidentialityNotice: string;
  blocks: { heading: string; body: string }[];
};

export function ScopedGuidancePdf({ doc }: { doc: ScopedGuidancePdfData }) {
  const blocks = doc.blocks.filter(block => block.body.trim());
  const singleBlock = blocks.length === 1;
  return (
    <Document title={doc.title} author={doc.institution}>
      <Page size="A4" style={s.guidancePage}>
        <View style={s.guidanceTopRule} fixed />
        <View style={s.guidanceHeader} wrap={false}>
          <View style={s.guidanceIdentity}>
            {doc.logo && <Image src={doc.logo} style={s.guidanceLogo} />}
            <View>
              <Text style={s.guidanceBrand}>{doc.institution}</Text>
              <Text style={s.guidanceBrandSub}>STUDY CASE MANAGER</Text>
            </View>
          </View>
          <Text style={s.guidanceAudience}>{doc.audienceLabel}</Text>
        </View>

        <View style={s.guidanceIntro} wrap={false}>
          <Text style={s.guidanceEyebrow}>STUDENT GUIDANCE / ASSESSMENT</Text>
          <Text style={s.guidanceTitle}>{doc.title}</Text>
        </View>

        <View style={s.guidanceMeta} wrap={false}>
          <View style={s.guidanceMetaItem}>
            <Text style={s.guidanceMetaLabel}>STUDENT</Text>
            <Text style={s.guidanceMetaValue}>{doc.studentName}</Text>
          </View>
          <View style={s.guidanceMetaItem}>
            <Text style={s.guidanceMetaLabel}>STUDENT ID / CLASS</Text>
            <Text style={s.guidanceMetaValue}>{doc.studentId}  |  {doc.classBatch}</Text>
          </View>
          <View style={s.guidanceMetaItem}>
            <Text style={s.guidanceMetaLabel}>REPORT DATE</Text>
            <Text style={s.guidanceMetaValue}>{doc.reportDate}</Text>
          </View>
          <View style={s.guidanceMetaItem}>
            <Text style={s.guidanceMetaLabel}>PREPARED BY</Text>
            <Text style={s.guidanceMetaValue}>{doc.psychologistName}{doc.psychologistDesignation ? `, ${doc.psychologistDesignation}` : ""}</Text>
          </View>
        </View>

        <View style={s.guidanceNotice} wrap={false}>
          <Text style={s.guidanceNoticeText}>{doc.confidentialityNotice}</Text>
        </View>

        <View style={s.guidanceSectionHeader} minPresenceAhead={40}>
          <Text style={s.guidanceSectionTitle}>{singleBlock ? "REPORT RESPONSE" : "REPORT DETAILS"}</Text>
          <View style={s.guidanceSectionRule} />
        </View>

        {blocks.length ? blocks.map((block, idx) => (
          <View style={[s.guidanceBlock, ...(singleBlock ? [s.guidanceSingleBlock] : [])]} key={idx}>
            {!singleBlock && <Text style={s.guidanceBlockNumber}>SECTION {String(idx + 1).padStart(2, "0")}</Text>}
            <Text style={s.guidanceBlockTitle} minPresenceAhead={32}>{block.heading}</Text>
            <Text style={[s.guidanceBlockBody, ...(singleBlock ? [s.guidanceSingleBody] : [])]}>{block.body}</Text>
          </View>
        )) : (
          <View style={s.guidanceBlock}>
            <Text style={s.guidanceEmpty}>No response has been recorded for this report.</Text>
          </View>
        )}

        <View style={s.guidanceFooter} fixed>
          <Text>Generated {doc.generatedAt}  |  {doc.audienceLabel}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
