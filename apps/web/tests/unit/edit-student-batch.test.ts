import { describe, expect, it } from "vitest";
import { parseCommand } from "../../lib/command";
import { applyDemo } from "../../lib/demo-command";
import type { Data } from "../../lib/catalog";

const BATCH_8A = "00000000-0000-4000-8000-000000000101";
const BATCH_11B = "00000000-0000-4000-8000-000000000102";
const STU_1 = "00000000-0000-4000-8000-000000000201";
const STU_2 = "00000000-0000-4000-8000-000000000202";
const STU_3 = "00000000-0000-4000-8000-000000000203";

describe("assign-batch-students command", () => {
  it("validates batchId and non-empty studentIds list via parseCommand", () => {
    const ok = parseCommand({
      operation: "assign-batch-students",
      batchId: BATCH_8A,
      studentIds: [STU_1, STU_2],
    });
    expect(ok.success).toBe(true);

    const emptyStudents = parseCommand({
      operation: "assign-batch-students",
      batchId: BATCH_8A,
      studentIds: [],
    });
    expect(emptyStudents.success).toBe(false);
  });

  it("assigns selected students into the chosen class and batch in demo state without touching unselected students", () => {
    const mockData: Data = {
      classes: [
        { id: "cls-8", name: "Class 8" },
        { id: "cls-11", name: "Class 11" },
      ],
      batches: [
        { id: BATCH_8A, name: "A", class_id: "cls-8" },
        { id: BATCH_11B, name: "B", class_id: "cls-11" },
      ],
      students: [
        { id: STU_1, name: "Aarav", batch_id: null, class_id: "cls-8", academic_status: "enrolled", active: true },
        { id: STU_2, name: "Diya", batch_id: BATCH_11B, class_id: "cls-11", academic_status: "enrolled", active: true },
        { id: STU_3, name: "Kabir", batch_id: BATCH_11B, class_id: "cls-11", academic_status: "enrolled", active: true },
      ],
    };

    const next = applyDemo(mockData, {
      operation: "assign-batch-students",
      batchId: BATCH_8A,
      studentIds: [STU_1, STU_2],
    });

    const aarav = next.students.find(s => s.id === STU_1);
    const diya = next.students.find(s => s.id === STU_2);
    const kabir = next.students.find(s => s.id === STU_3);

    expect(aarav?.batch_id).toBe(BATCH_8A);
    expect(diya?.batch_id).toBe(BATCH_8A);
    expect(diya?.class_id).toBe("cls-8");
    expect(kabir?.batch_id).toBe(BATCH_11B);
  });
});
