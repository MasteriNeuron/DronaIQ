import "server-only";
import { failClosedPorts, type AdmissionsPorts } from "./ports";

/**
 * The live wiring. Modules 25 (documents), 11 (fees), 3 (students) and 18 (messages) have not published their contracts to this module yet, so
 * every edge is the fail-closed adapter: files cannot be attached, no order is created, no student is created and nothing is sent. Each module
 * replaces its adapter here, and only here, when its contract exists.
 */
export const runtimePorts = (): AdmissionsPorts => failClosedPorts();
