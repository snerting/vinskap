export const CELLAR_WRITE_ROLES = ["owner", "member"] as const;
export const SHARE_ACCESS_ROLES = ["member", "viewer"] as const;

export type CellarRole = (typeof CELLAR_WRITE_ROLES)[number] | "viewer";
export type ShareAccessRole = (typeof SHARE_ACCESS_ROLES)[number];

export function isShareAccessRole(value: unknown): value is ShareAccessRole {
  return typeof value === "string" && SHARE_ACCESS_ROLES.includes(value as ShareAccessRole);
}

export function canEditCellar(role: string | null | undefined): boolean {
  return CELLAR_WRITE_ROLES.includes(role as (typeof CELLAR_WRITE_ROLES)[number]);
}

export function canManageCellarAccess(role: string | null | undefined): boolean {
  return role === "owner";
}

export function accessRoleLabel(role: string | null | undefined): string {
  if (role === "owner") return "Eier";
  return role === "viewer" ? "Kun visning" : "Kan administrere";
}
