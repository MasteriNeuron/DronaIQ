import "server-only";
import type { Rpc } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPushSender } from "@/lib/modules/push/send";
import { vapidFromEnv } from "@/lib/modules/push/send";
import { emailAdapterFromEnv, pushAdapter, type ChannelAdapter } from "./adapters";
import { createProviderAdapters } from "./provider-adapters";

/** Adapters that are actually configured. A channel without one is simply not claimed, so its messages wait (fail-closed, nothing is dropped). */
export function getOutboxAdapters(db: Rpc): ChannelAdapter[] {
  const list: Array<ChannelAdapter | null> = [...createProviderAdapters(db), emailAdapterFromEnv(), pushAdapter(createPushSender(createAdminClient(), { vapid: vapidFromEnv() }))];
  return list.filter((a): a is ChannelAdapter => a !== null);
}
