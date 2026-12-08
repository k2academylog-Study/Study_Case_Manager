export function isNeonAdmin(user: unknown) {
  if (!user || typeof user !== "object" || !("role" in user) || typeof user.role !== "string") return false;
  return user.role.split(",").map(role => role.trim()).includes("admin");
}
