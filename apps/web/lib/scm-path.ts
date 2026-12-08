export const SCM_BASE_PATH = "/scm";
export const SCM_SCOPE = `${SCM_BASE_PATH}/`;

/** Raw browser URLs need the prefix; Next Link/router already add basePath. */
export function scmPath(path = "/") {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  if (path === SCM_BASE_PATH || path.startsWith(SCM_SCOPE) || path.startsWith(`${SCM_BASE_PATH}?`)) return path;
  return SCM_BASE_PATH + path;
}

export function stripScmPath(path: string) {
  if (path === SCM_BASE_PATH) return "/";
  return path.startsWith(SCM_SCOPE) ? path.slice(SCM_BASE_PATH.length) : path;
}

export function scmAbsoluteUrl(path: string, origin: string) {
  return new URL(scmPath(path), origin).toString();
}
