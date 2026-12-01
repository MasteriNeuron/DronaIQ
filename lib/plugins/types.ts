export type PluginTier = "core" | "addon";

/** What a plugin declares to the platform: what it needs, what it lets people do, and which domain events it emits. */
export interface DronaPluginManifest {
  /** Stable identifier, e.g. `core.sis`. Core plugins are namespaced `core.`; add-ons use the entitlement key. */
  key: string;
  name: string;
  /** Core plugins are always enabled for every school; add-ons need a `tenant_entitlements` row. */
  tier: PluginTier;
  /** Other plugin keys that must be enabled for this one to work. */
  dependencies: string[];
  /** Permission keys (see lib/auth/rbac.ts) this plugin introduces. */
  permissions: string[];
  /** Domain-event types this plugin writes to the outbox. */
  emitsEvents: string[];
  /** A core plugin that is sold as part of a plan: the add-on entitlement the school must hold (see lib/plans/catalog.ts). */
  requires?: string;
}
