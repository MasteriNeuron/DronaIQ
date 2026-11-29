import type { MessageCategory } from "@/core/notifications/types";

/**
 * DronaIQ late-2026 India rate card, integer paise. Meta's direct cost INCLUDES 18% GST, stored in MILLI-paise
 * (1000 = 1 paisa) so fractions stay exact: utility Rs0.1357, marketing Rs1.0185. The customer wallet rate is 1.25x, rounded
 * to whole paise: utility 17p, marketing 127p. Service messages are billed like utility (post-allowance): the free 24h-window replies are never sent through the wallet-billed dispatcher. Override with WHATSAPP_RATES_JSON.
 */
export interface CategoryRate { providerMilliPaise: number; chargePaise: number }
export type RateCard = Record<MessageCategory, CategoryRate>;

export const DEFAULT_RATE_CARD: RateCard = {
  utility: { providerMilliPaise: 13_570, chargePaise: 17 },
  authentication: { providerMilliPaise: 13_570, chargePaise: 17 },
  marketing: { providerMilliPaise: 101_850, chargePaise: 127 },
  service: { providerMilliPaise: 13_570, chargePaise: 17 },
};

export interface MessageCost { providerPaise: number; chargePaise: number }

/** Provider cost rounds UP; the charge must never be below it, so a negative margin cannot be configured. */
export function messageCost(category: MessageCategory, card: RateCard = DEFAULT_RATE_CARD): MessageCost {
  const r = card[category];
  if (!Number.isInteger(r.providerMilliPaise) || !Number.isInteger(r.chargePaise) || r.providerMilliPaise < 0 || r.chargePaise < 0) throw new RangeError("invalid rate card");
  const providerPaise = Math.ceil(r.providerMilliPaise / 1000);
  if (r.chargePaise < providerPaise) throw new RangeError(`charge for ${category} is below Meta's cost`);
  return { providerPaise, chargePaise: r.chargePaise };
}

export function rateCardFromEnv(json: string | undefined): RateCard {
  if (!json) return DEFAULT_RATE_CARD;
  const o = JSON.parse(json) as Partial<RateCard>;
  const card = { ...DEFAULT_RATE_CARD, ...o };
  for (const k of Object.keys(card) as MessageCategory[]) messageCost(k, card); // fail fast on a bad card
  return card;
}
