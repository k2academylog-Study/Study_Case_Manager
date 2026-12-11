import { modules, type ActorRole, type Role } from "./catalog";

const adminSpecial = /^(dashboard|syllabus-tracker|psychologists|guidance-reports|reporting|reports(?:\/(?:students|staff)\/[\da-f-]{36})?|analytics\/(students|staff|academic)|ai(?:\/(student-performance|assistant|communication|interventions|chapter-practice))?|(?:students|staff)\/(?:add|[\da-f-]{36}(?:\/edit)?))$/i;
const staffRoutes = new Set([
  "dashboard",
  "my-classes",
  "class-sessions",
  "attendance",
  "syllabus",
  "upload-marks",
  "school-marks",
  "student-observations",
  "student-performance",
  "guidance-reports",
  "calendar",
  "timetable",
  "ai/assistant",
  "notifications",
  "profile",
]);
export const psychologyRoutes = new Set([
  "psychology/dashboard",
  "psychology/students",
  "psychology/student-details",
  "psychology/assessment",
  "psychology/history",
  "psychology/stress",
  "psychology/guidance",
  "psychology/followups",
  "psychology/shared",
  "psychology/profile",
  "notifications",
]);

export function validRoute(portalRole: Role, route: string, actorRole?: ActorRole) {
  if (portalRole === "staff") {
    if (actorRole === "psychologist") return psychologyRoutes.has(route);
    if (actorRole === "staff") return staffRoutes.has(route);
    return staffRoutes.has(route) || psychologyRoutes.has(route);
  }
  return (
    adminSpecial.test(route) ||
    (Object.hasOwn(modules, route) &&
      !["my-classes", "assignments", "marks", "student-performance", "profile", "student-observations"].includes(route))
  );
}
