import { describe, expect, it } from "vitest";
import { parseCommand } from "../../lib/command";
import { demoData } from "../../lib/demo";
import { applyDemo } from "../../lib/demo-command";

describe("student promotion workflow", () => {
  it("validates promote command schema", () => {
    const studentId = crypto.randomUUID();
    const targetClassId = crypto.randomUUID();
    const targetBatchId = crypto.randomUUID();

    const validCommand = {
      operation: "promote",
      academic_year_id: crypto.randomUUID(),
      promotions: [
        {
          student_id: studentId,
          action: "promote",
          target_class_id: targetClassId,
          target_batch_id: targetBatchId,
          target_batch_name: "A"
        },
        {
          student_id: crypto.randomUUID(),
          action: "graduate"
        },
        {
          student_id: crypto.randomUUID(),
          action: "retain"
        }
      ]
    };

    const parsed = parseCommand(validCommand);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.operation === "promote") {
      expect(parsed.data.promotions).toHaveLength(3);
      expect(parsed.data.promotions[0].action).toBe("promote");
      expect(parsed.data.promotions[1].action).toBe("graduate");
      expect(parsed.data.promotions[2].action).toBe("retain");
    }
  });

  it("applies promotion in demo mode without changing other data", () => {
    const data = demoData("2026-11-27");
    const student = data.students[0];
    const initialBatchId = student.batch_id;
    const initialName = student.name;
    const initialAdmissionNumber = student.admission_number;
    const initialBirthDate = student.birth_date;

    const targetClassId = "class-new-grade";
    const targetBatchId = "batch-new-grade";

    const updated = applyDemo(data, {
      operation: "promote",
      promotions: [
        {
          student_id: student.id,
          action: "promote",
          target_class_id: targetClassId,
          target_batch_id: targetBatchId,
          target_batch_name: "A"
        }
      ]
    });

    const promotedStudent = updated.students.find(s => s.id === student.id);
    expect(promotedStudent).toBeDefined();
    // Batch is updated
    expect(promotedStudent?.batch_id).toBe(targetBatchId);
    expect(promotedStudent?.batch_id).not.toBe(initialBatchId);
    // Other fields remain strictly identical
    expect(promotedStudent?.name).toBe(initialName);
    expect(promotedStudent?.admission_number).toBe(initialAdmissionNumber);
    expect(promotedStudent?.birth_date).toBe(initialBirthDate);
    expect(promotedStudent?.academic_status).toBe("enrolled");
    expect(promotedStudent?.active).toBe(true);
  });

  it("handles graduation properly in promotion", () => {
    const data = demoData("2026-11-27");
    const student = data.students[0];

    const updated = applyDemo(data, {
      operation: "promote",
      promotions: [
        {
          student_id: student.id,
          action: "graduate"
        }
      ]
    });

    const graduatedStudent = updated.students.find(s => s.id === student.id);
    expect(graduatedStudent?.academic_status).toBe("graduated");
    expect(graduatedStudent?.active).toBe(false);
  });
});
