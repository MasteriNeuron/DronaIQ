import { createHash, randomUUID } from "node:crypto";

export type SignatureProviderCategory = "dsc" | "pki" | "esign" | "mock_local";

export interface SignatureRequest {
  tenantId: string;
  certificateId: string;
  artifactSha256: string;
  signerUserId: string;
  signerRole: string;
  reason?: string;
}

export interface SignatureResult {
  status: "signed" | "failed";
  providerKey: string;
  providerCategory: SignatureProviderCategory;
  providerReference: string | null;
  signedAt: string | null;
  artifactSha256: string;
  isMock: boolean;
  validationMetadata: Record<string, unknown>;
  failureReason: string | null;
}

export interface SignatureProvider {
  readonly key: string;
  readonly category: SignatureProviderCategory;
  readonly isMock: boolean;
  sign(request: SignatureRequest): Promise<SignatureResult>;
}

/**
 * Default production-safe fail-closed adapter when no real DSC/PKI/eSign provider
 * is configured. Never fabricates signatures.
 */
export function createUnconfiguredSignatureProvider(): SignatureProvider {
  return {
    key: "unconfigured",
    category: "esign",
    isMock: false,
    async sign(request) {
      return {
        status: "failed",
        providerKey: "unconfigured",
        providerCategory: "esign",
        providerReference: null,
        signedAt: null,
        artifactSha256: request.artifactSha256,
        isMock: false,
        validationMetadata: { configured: false },
        failureReason: "No live DSC/PKI/eSign provider is configured for this environment.",
      };
    },
  };
}

/**
 * Controlled local test double for development & automated testing.
 * Explicitly tagged `isMock: true` and `providerCategory: "mock_local"` so it can
 * never be misrepresented as a legally valid DSC/PKI/eSign signature.
 */
export function createLocalMockSignatureProvider(opts: { shouldFail?: boolean; failureReason?: string } = {}): SignatureProvider {
  return {
    key: "local_mock_signer",
    category: "mock_local",
    isMock: true,
    async sign(request) {
      if (opts.shouldFail) {
        return {
          status: "failed",
          providerKey: "local_mock_signer",
          providerCategory: "mock_local",
          providerReference: null,
          signedAt: null,
          artifactSha256: request.artifactSha256,
          isMock: true,
          validationMetadata: { mock: true, simulated_failure: true },
          failureReason: opts.failureReason ?? "Simulated signing provider timeout/failure.",
        };
      }
      const ref = `MOCK-SIG-${randomUUID().slice(0, 12).toUpperCase()}`;
      const proof = createHash("sha256")
        .update(`${ref}:${request.tenantId}:${request.certificateId}:${request.artifactSha256}`)
        .digest("hex");
      return {
        status: "signed",
        providerKey: "local_mock_signer",
        providerCategory: "mock_local",
        providerReference: ref,
        signedAt: new Date().toISOString(),
        artifactSha256: request.artifactSha256,
        isMock: true,
        validationMetadata: {
          mock: true,
          legal_dsc_valid: false,
          mock_digest: proof,
          notice: "Local test signature only; not a legal DSC/eSign certificate.",
        },
        failureReason: null,
      };
    },
  };
}
