import { describe, expect, it } from "vitest";
import { dashboardRange, dashboardWindow, enquiryDistribution, enquiryTrend, indiaDate, percentageChange } from "../../lib/dashboard-data";

describe("website dashboard reporting", () => {
  it("uses India calendar days across UTC midnight and month boundaries", () => {
    const window = dashboardWindow(7, new Date("2026-12-31T20:00:00Z"));
    expect(indiaDate(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(window.dates).toEqual(["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(window.start.toISOString()).toBe("2026-12-25T18:30:00.000Z");
    expect(window.end.toISOString()).toBe("2027-01-01T18:30:00.000Z");
    expect(window.start.getTime() - window.previousStart.getTime()).toBe(7 * 86400000);
  });
  it("fills quiet days with zero and keeps reported counts intact", () => {
    expect(enquiryTrend(["2026-12-06", "2026-12-07", "2026-12-08"], [{ date: "2026-12-07", count: 5 }])).toEqual([{ date: "2026-12-06", count: 0 }, { date: "2026-12-07", count: 5 }, { date: "2026-12-08", count: 0 }]);
    expect(enquiryDistribution([]).every(row => row.count === 0)).toBe(true);
    const distribution = enquiryDistribution([{ programme: "jee", count: 3 }, { programme: "general", count: 2 }, { programme: "legacy-course", count: 1 }]);
    expect(distribution.reduce((sum, row) => sum + row.count, 0)).toBe(6);
    expect(distribution.find(row => row.slug === "jee")!.count).toBe(3);
  });
  it("does not invent a growth percentage when the previous period is empty", () => {
    expect(percentageChange(12, 0)).toBeNull();
    expect(percentageChange(0, 0)).toBeNull();
    expect(percentageChange(15, 10)).toBe(50);
    expect(percentageChange(0, 10)).toBe(-100);
  });
  it("only accepts supported reporting ranges", () => {
    expect(dashboardRange("7")).toBe(7);
    expect(dashboardRange("90")).toBe(90);
    for (const value of [undefined, "0", "-30", "999999", "all"]) expect(dashboardRange(value)).toBe(30);
  });
});
