import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";

/**
 * Every role portal needs a signed-in user. A signed-out visitor goes to sign-in (and is then routed to the right
 * portal by role) instead of seeing an empty dashboard whose data calls all fail. Each page still checks its own role.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  if (!(await getAuthenticatedUser())) redirect("/login");
  return <>{children}</>;
}
