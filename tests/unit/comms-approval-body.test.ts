import { describe, expect, it } from "vitest";
import { approvalBody } from "../../lib/comms/approvalBody";
import { templateInput } from "../../lib/modules/comms/service";

const sms = { id: "9f4d1245-8905-4632-909a-94065baf9494", channel: "sms" as const, templateKey: "qa_fee_reminder", name: "QA Fee Reminder", category: "utility", dltTemplateId: "1107160000000000001", dltSenderId: "DRONAQ", whatsappTemplateName: null, language: "en", body: "Dear parent {#var#}", variables: [{ key: "student_name" }] };

describe("template approval body", () => {
  it("leaves out empty fields so the API accepts it", () => {
    const body = approvalBody(sms, "approved");
    expect(body).not.toHaveProperty("whatsapp_template_name");
    expect(templateInput.safeParse({ ...body, id: sms.id }).success).toBe(true);
  });
  it("works for a WhatsApp template too", () => {
    const wa = { ...sms, channel: "whatsapp" as const, dltTemplateId: null, dltSenderId: null, whatsappTemplateName: "fee_reminder" };
    expect(templateInput.safeParse({ ...approvalBody(wa, "approved"), id: wa.id }).success).toBe(true);
  });
});
