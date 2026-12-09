import type { Channel } from "./types";

/**
 * Decides which channels to try, in order, for one parent and one event. Pure.
 *
 * Cost order: web push and in-app are free; WhatsApp utility messages are billed per message; SMS is billed and needs a DLT template.
 * Most parents use WhatsApp, so for time-critical events it goes out alongside the free channels, not after them.
 */
export type Urgency = "routine" | "important" | "critical";

export interface ParentChannelState {
  pushSubscribed: boolean;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  whatsappAvailable: boolean; // school has the add-on, balance and a provider
  smsAvailable: boolean;      // DLT registered and a provider configured
}

export interface ChannelPlan {
  /** Sent together, right away. */
  primary: Channel[];
  /** Tried only if every primary channel fails or is unavailable. */
  fallback: Channel[];
}

type PlanChannel = Extract<Channel, "whatsapp" | "sms" | "in_app">;

export function planChannels(urgency: Urgency, s: ParentChannelState): ChannelPlan {
  const wa = s.whatsappOptIn && s.whatsappAvailable;
  const sms = s.smsOptIn && s.smsAvailable;
  const primary: PlanChannel[] = ["in_app"]; // the notification centre is always written; push rides on it
  const fallback: PlanChannel[] = [];

  if (urgency === "routine") {
    // Free first. WhatsApp only when the parent has no push subscription, so a digest does not cost a rupee per message.
    if (!s.pushSubscribed && wa) primary.push("whatsapp");
    else if (!s.pushSubscribed && sms) primary.push("sms");
  } else if (urgency === "important") {
    if (wa) primary.push("whatsapp");
    if (sms) (wa ? fallback : primary).push("sms");
  } else {
    // critical (bus is two stops away, child not at school, emergency): every working channel at once
    if (wa) primary.push("whatsapp");
    if (sms) primary.push("sms");
  }
  return { primary, fallback };
}
