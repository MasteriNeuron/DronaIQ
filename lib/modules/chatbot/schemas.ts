import { z } from "zod";
import { isValidStorageKey } from "@/lib/modules/homework/engine";

export const KNOWLEDGE_CATEGORIES = [
  "handbook",
  "uniform",
  "transport",
  "admissions",
  "exam_policy",
  "fee_policy",
  "holiday_notice",
  "circular",
  "general",
] as const;
export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export const KNOWLEDGE_AUDIENCES = [
  "public",
  "students_parents",
  "staff_only",
] as const;
export type KnowledgeAudience = (typeof KNOWLEDGE_AUDIENCES)[number];

export const CHATBOT_LANGUAGES = ["en", "hi"] as const;
export type ChatbotLanguage = (typeof CHATBOT_LANGUAGES)[number];

const dateYmd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date");

const storageKeyField = z
  .string()
  .trim()
  .refine((v) => isValidStorageKey(v), {
    message: "source_storage_key must be a safe internal B2 object key (no URLs or path traversal)",
  })
  .nullable()
  .optional();

export const createKnowledgeDocSchema = z.object({
  title: z.string().trim().min(1).max(240),
  title_hi: z.string().trim().max(240).nullable().optional(),
  category: z.enum(KNOWLEDGE_CATEGORIES),
  audience: z.enum(KNOWLEDGE_AUDIENCES),
  source_storage_key: storageKeyField,
  raw_content: z.string().trim().min(5).max(100_000),
  expires_on: dateYmd.nullable().optional(),
  embedding_per_chunk: z.array(z.array(z.number()).max(4096)).optional(),
});

export const patchKnowledgeDocSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  title_hi: z.string().trim().max(240).nullable().optional(),
  category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
  audience: z.enum(KNOWLEDGE_AUDIENCES).optional(),
  source_storage_key: storageKeyField,
  raw_content: z.string().trim().min(5).max(100_000).optional(),
  status: z.enum(["active", "archived"]).optional(),
  expires_on: dateYmd.nullable().optional(),
});

export const publicAskSchema = z.object({
  tenant_slug: z.string().trim().min(2).max(100),
  session_id: z.string().uuid().optional(),
  question: z.string().trim().min(2).max(2000),
  language: z.enum(CHATBOT_LANGUAGES).default("en"),
});

export const authenticatedAskSchema = z.object({
  session_id: z.string().uuid().optional(),
  question: z.string().trim().min(2).max(2000),
  language: z.enum(CHATBOT_LANGUAGES).default("en"),
  student_id: z.string().uuid().optional(),
});
