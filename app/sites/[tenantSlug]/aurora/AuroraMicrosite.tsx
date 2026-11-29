"use client";

import { PublicSchoolMicrosite, type AdmissionsInquiryPayload, type AdmissionsInquiryResult, type PublicSchoolMicrositeProps } from "@/components/public-site";

/** Client wrapper: posts the admissions inquiry to this school's own public endpoint. The school comes from the URL slug on the server. */
export function AuroraMicrosite(props: Omit<PublicSchoolMicrositeProps, "onSubmitInquiry" | "enableLegacyEnquiryPost"> & { tenantSlug: string; sample?: boolean }) {
  const { tenantSlug, sample, ...rest } = props;
  const submit = async (payload: AdmissionsInquiryPayload): Promise<AdmissionsInquiryResult> => {
    // the built-in sample school is not a real school: nothing is sent or stored
    if (sample) return { submitted: false, message: "This is a sample school website, so your inquiry was not sent. On a real school site it goes to the admissions desk." };
    const res = await fetch(`/api/public/${encodeURIComponent(tenantSlug)}/enquiry`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, website: "" }) });
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) throw new Error(res.status === 429 ? "Too many inquiries from this connection. Please try again later." : body.message ?? "Please check the details and try again.");
    return { submitted: true, message: body.message ?? "Your admission inquiry has been received." };
  };
  return <PublicSchoolMicrosite {...rest} showPublicChatbot={!sample && rest.showPublicChatbot !== false} onSubmitInquiry={submit} />;
}
