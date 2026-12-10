/** creator_drive_folders + creator_drive_checks (migration 0155). Server only, read only. */
import type { DriveFolder } from "./creator-raws";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SERVICE_ROLE =
  (process.env.DM_INTERNAL_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY) ?? "";

async function sb<T>(path: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Supabase ${res.status} (${path.split("?")[0]}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

export async function listDriveRaws(): Promise<{ folders: DriveFolder[]; checked_at: string | null }> {
  const [folders, checks] = await Promise.all([
    sb<DriveFolder[]>("creator_drive_folders?select=folder_id,folder_name,file_count,latest_at,checked_at&limit=2000"),
    sb<{ last_ok_at: string | null }[]>("creator_drive_checks?select=last_ok_at&id=eq.raws"),
  ]);
  return { folders, checked_at: checks[0]?.last_ok_at ?? null };
}
