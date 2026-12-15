import { describe, expect, it } from "vitest";
import {
  hasTamilSubjectAccess,
  translateStaffTextToTamil,
  transliterateEnglishToTamil,
} from "../../lib/tamil-i18n";

describe("hasTamilSubjectAccess", () => {
  const subjects = [
    { id: "sub-tam", name: "Tamil", code: "TAM" },
    { id: "sub-phy", name: "Physics", code: "PHY" },
  ];

  it("returns true for staff assigned to Tamil subject", () => {
    expect(
      hasTamilSubjectAccess({
        role: "staff",
        staffId: "staff-1",
        assignments: [{ staff_id: "staff-1", subject_id: "sub-tam" }],
        subjects,
      })
    ).toBe(true);
  });

  it("returns false for staff without Tamil subject assignment", () => {
    expect(
      hasTamilSubjectAccess({
        role: "staff",
        staffId: "staff-2",
        assignments: [
          { staff_id: "staff-1", subject_id: "sub-tam" },
          { staff_id: "staff-2", subject_id: "sub-phy" },
        ],
        subjects,
      })
    ).toBe(false);
  });

  it("returns true when Tamil is in staff handled_subjects even without staff_assignments", () => {
    expect(
      hasTamilSubjectAccess({
        role: "staff",
        staffId: "staff-3",
        staffList: [
          { id: "staff-1", name: "Other Staff", handled_subjects: "Physics" },
          { id: "staff-3", name: "Tamil Teacher", handled_subjects: "Tamil" },
        ],
        assignments: [],
        subjects,
      })
    ).toBe(true);
  });

  it("ignores inactive Tamil assignments", () => {
    expect(
      hasTamilSubjectAccess({
        role: "staff",
        staffId: "staff-2",
        staffList: [{ id: "staff-2", name: "Physics Staff", handled_subjects: "Physics" }],
        assignments: [{ staff_id: "staff-2", subject_id: "sub-tam", active: false }],
        subjects,
      })
    ).toBe(false);
  });

  it("returns false for admin or psychologist roles", () => {
    expect(
      hasTamilSubjectAccess({
        role: "admin",
        staffId: null,
        assignments: [{ staff_id: "staff-1", subject_id: "sub-tam" }],
        subjects,
      })
    ).toBe(false);
  });
});

describe("Tamil translation and student name transliteration", () => {
  it("translates portal UI labels and dynamic academic patterns", () => {
    expect(translateStaffTextToTamil("Staff portal")).toBe("ஆசிரியர் தளம்");
    expect(translateStaffTextToTamil("Attendance")).toBe("வருகைப் பதிவு");
    expect(translateStaffTextToTamil("Practice Mode")).toBe("பயிற்சி முறை");
    expect(translateStaffTextToTamil("Class 10")).toBe("வகுப்பு 10");
    expect(translateStaffTextToTamil("Section A")).toBe("பிரிவு A");
    expect(translateStaffTextToTamil("1–5 of 12 records")).toBe("12 பதிவுகளில் 1–5");
    expect(translateStaffTextToTamil("12.5% syllabus")).toBe("12.5% பாடத்திட்டம்");
  });

  it("transliterates student names into Tamil while preserving codes and emails", () => {
    const hassan = transliterateEnglishToTamil("Hassan");
    const karthik = transliterateEnglishToTamil("Karthik");
    const priya = transliterateEnglishToTamil("Priya");

    expect(hassan).toMatch(/[\u0B80-\u0BFF]/);
    expect(karthik).toMatch(/[\u0B80-\u0BFF]/);
    expect(priya).toMatch(/[\u0B80-\u0BFF]/);
    expect(translateStaffTextToTamil("staff@k2academy.in")).toBe("staff@k2academy.in");
    expect(translateStaffTextToTamil("ADM-001")).toBe("ADM-001");
  });
});
