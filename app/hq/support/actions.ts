"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { TICKET_STATUSES } from "@/lib/eklavya/config";
import { getStore } from "@/lib/eklavya/store";
import type { FormState } from "@/components/admin/ActionForm";

/** Move an Eklavya ticket to a new status. Platform admins only. */
export async function setTicketStatusAction(_: FormState, f: FormData): Promise<FormState> {
  await requireHqPermission("hq:support.reply");
  const p = z.object({ id: z.string().uuid(), status: z.enum(TICKET_STATUSES) }).safeParse({ id: f.get("id"), status: f.get("status") });
  if (!p.success) return { ok: false, message: "Choose a valid status." };
  const store = getStore();
  if (!store || !(await store.setTicketStatus(p.data.id, p.data.status))) return { ok: false, message: "Could not update the ticket." };
  revalidatePath("/hq/support");
  return { ok: true, message: `Marked ${p.data.status}.` };
}
