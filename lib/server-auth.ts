import { getChatGPTUser, type ChatGPTUser } from "@/app/chatgpt-auth";
import { ensureSchema } from "@/db/runtime";

export type AppUser = ChatGPTUser & { isDemo: boolean };

export async function getAppUser(): Promise<AppUser | null> {
  const signedIn = await getChatGPTUser();
  if (signedIn) return { ...signedIn, isDemo: false };
  if (process.env.NODE_ENV !== "production") {
    return {
      userId: "demo-user",
      email: "kari@eksempel.no",
      displayName: "Kari Berg",
      fullName: "Kari Berg",
      isDemo: true,
    };
  }
  return null;
}

export async function ensureAppUser(user: AppUser): Promise<D1Database> {
  const database = await ensureSchema();
  await database
    .prepare(`INSERT INTO users (id, email, display_name)
      VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET email = excluded.email, display_name = excluded.display_name, updated_at = CURRENT_TIMESTAMP`)
    .bind(user.userId, user.email.toLowerCase(), user.displayName)
    .run();
  return database;
}

export async function requireMember(database: D1Database, userId: string, cellarId: string): Promise<void> {
  const membership = await database
    .prepare("SELECT 1 AS found FROM memberships WHERE cellar_id = ? AND user_id = ? LIMIT 1")
    .bind(cellarId, userId)
    .first();
  if (!membership) {
    const error = new Error("Du har ikke tilgang til dette vinskapet.");
    Object.assign(error, { status: 403 });
    throw error;
  }
}

export function jsonError(error: unknown): Response {
  const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 500;
  const message = error instanceof Error ? error.message : "Noe gikk galt. Prøv igjen.";
  return Response.json({ error: status >= 500 ? "Noe gikk galt. Prøv igjen." : message }, { status });
}
