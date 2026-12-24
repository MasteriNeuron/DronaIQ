import { z } from "zod";
import { utmInput } from "@/lib/modules/site-publishing/schemas";

/** What the editor sends to describe a form. The database validates it again and is the authority; this only gives friendlier errors. */
export const formField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  label: z.string().trim().min(1).max(120),
  type: z.enum(["text", "phone", "email", "select", "textarea", "checkbox", "date"]),
  required: z.boolean().optional(),
  max: z.number().int().min(1).max(2000).optional(),
  pattern: z.string().max(120).optional(),
  options: z.array(z.string().min(1).max(80)).min(2).max(30).optional(),
}).strict();

export const consentStatement = z.object({
  kind: z.enum(["data_processing", "marketing", "communication"]),
  required: z.boolean(),
  text: z.string().trim().min(20).max(1000),
}).strict();

export const saveFormInput = z.object({
  form_key: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
  name: z.string().trim().min(1).max(80),
  purpose: z.enum(["admission_enquiry", "application"]),
  fields: z.array(formField).min(1).max(30),
  consents: z.array(consentStatement).min(1).max(3),
}).strict();

export const campaignInput = z.object({
  key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/),
  name: z.string().trim().min(1).max(80),
  channel: z.enum(["search", "social", "email", "offline", "referral", "other"]).default("other"),
  active: z.boolean().default(true),
  starts_on: z.string().date().nullish(),
  ends_on: z.string().date().nullish(),
}).strict();

export const reportRange = z.object({ from: z.string().date(), to: z.string().date() });

/** A public post to a published form. Answers are checked against the published version in the database. */
export const publicSubmission = z.object({
  fields: z.record(z.string(), z.union([z.string().max(2000), z.boolean(), z.null()])),
  consents: z.array(z.object({ kind: z.enum(["data_processing", "marketing", "communication"]), granted: z.boolean() }).strict()).max(3).default([]),
  utm: utmInput.default({}),
  attribution: z.object({
    landing_page: z.string().regex(/^[a-z0-9/_-]{0,120}$/).optional(),
    click_id_kind: z.enum(["gclid", "fbclid", "msclkid", "ttclid"]).optional(),
    entry_referrer_host: z.string().regex(/^[a-z0-9.-]{1,120}$/).optional(),
  }).strict().default({}),
  page: z.string().regex(/^[a-z0-9/_-]{0,120}$/).optional(),
  dwell_ms: z.number().int().min(0).max(86_400_000).optional(),
  website: z.string().max(200).optional(), // trap field: real people leave it empty
}).strict();
export type PublicSubmission = z.infer<typeof publicSubmission>;
