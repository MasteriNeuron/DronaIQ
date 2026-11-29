export type WalletType = "whatsapp_credits" | "voice_ai_minutes";

export class InsufficientBalanceError extends Error {
  constructor() { super("Insufficient wallet balance"); this.name = "InsufficientBalanceError"; }
}
export class WalletNotFoundError extends Error {
  constructor() { super("Wallet not found"); this.name = "WalletNotFoundError"; }
}

export interface WalletResult { ledgerId: string; balanceAfter: number; replayed: boolean }

type RpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>;
};

export interface WalletChange {
  tenantId: string;
  walletType: WalletType;
  amount: number;
  reason: string;
  idempotencyKey: string;
  reference?: string;
}

async function call(client: RpcClient, fn: "wallet_debit" | "wallet_credit", c: WalletChange): Promise<WalletResult> {
  if (!Number.isSafeInteger(c.amount) || c.amount <= 0) throw new RangeError("amount must be a positive integer");
  const { data, error } = await client.rpc(fn, {
    p_tenant_id: c.tenantId, p_wallet_type: c.walletType, p_amount: c.amount,
    p_reason: c.reason, p_idempotency_key: c.idempotencyKey, p_reference: c.reference ?? null,
  });
  if (error) {
    if (error.code === "P0402") throw new InsufficientBalanceError();
    if (error.code === "P0404") throw new WalletNotFoundError();
    throw new Error(`${fn} failed: ${error.message}`);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { ledger_id: string; balance_after: number | string; replayed: boolean };
  return { ledgerId: row.ledger_id, balanceAfter: Number(row.balance_after), replayed: row.replayed };
}

/** Debit before performing the metered action; throws InsufficientBalanceError rather than going negative. */
export const debitWallet = (client: RpcClient, c: WalletChange) => call(client, "wallet_debit", c);
export const creditWallet = (client: RpcClient, c: WalletChange) => call(client, "wallet_credit", c);
