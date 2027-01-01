/** The body for changing a template's approval. Empty (null) optional fields are left out: the API accepts a value or nothing, not null. */
export interface ApprovalTemplate {
  id: string;
  channel: "sms" | "whatsapp";
  templateKey?: string | null;
  name: string;
  category: string;
  dltTemplateId?: string | null;
  dltSenderId?: string | null;
  whatsappTemplateName?: string | null;
  language: string;
  body: string;
  variables?: readonly { key: string }[] | null;
}

export function approvalBody(template: ApprovalTemplate, approval_status: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    channel: template.channel === "sms" ? "sms_dlt" : "whatsapp",
    template_key: template.templateKey ?? "",
    name: template.name,
    category: template.category,
    language_code: template.language,
    body_template: template.body,
    variable_keys: template.variables?.map((v) => v.key) ?? [],
    approval_status,
  };
  if (template.dltTemplateId) body.dlt_template_id = template.dltTemplateId;
  if (template.dltSenderId) body.sender_id = template.dltSenderId;
  if (template.whatsappTemplateName) body.whatsapp_template_name = template.whatsappTemplateName;
  return body;
}
