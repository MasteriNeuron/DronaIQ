import { portalFetchJson } from "@/lib/portal/api";
import type {
  CreateKnowledgeDocInput,
  SchoolKnowledgeDoc,
  UpdateKnowledgeDocInput,
} from "./types";

export async function listKnowledgeDocuments(
  signal?: AbortSignal,
): Promise<SchoolKnowledgeDoc[]> {
  const res = await portalFetchJson<{ items: SchoolKnowledgeDoc[] }>(
    "/api/v1/chatbot/knowledge",
    { signal },
  );
  return res.items ?? [];
}

export async function createKnowledgeDocument(
  input: CreateKnowledgeDocInput,
): Promise<SchoolKnowledgeDoc> {
  return portalFetchJson<SchoolKnowledgeDoc>("/api/v1/chatbot/knowledge", {
    method: "POST",
    body: input,
  });
}

export async function updateKnowledgeDocument(
  id: string,
  input: UpdateKnowledgeDocInput,
): Promise<SchoolKnowledgeDoc> {
  return portalFetchJson<SchoolKnowledgeDoc>(
    `/api/v1/chatbot/knowledge/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: input,
    },
  );
}

export async function archiveKnowledgeDocument(
  id: string,
): Promise<{ archived: boolean; id: string }> {
  return portalFetchJson<{ archived: boolean; id: string }>(
    `/api/v1/chatbot/knowledge/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
}
