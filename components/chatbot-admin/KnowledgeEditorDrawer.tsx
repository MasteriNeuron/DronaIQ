"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Globe, Lock, Users, X } from "lucide-react";
import { PortalApiError } from "@/lib/portal/api";
import {
  AUDIENCE_META,
  CATEGORY_LABELS,
  KNOWLEDGE_AUDIENCES,
  KNOWLEDGE_CATEGORIES,
  type CreateKnowledgeDocInput,
  type KnowledgeAudience,
  type KnowledgeCategory,
  type SchoolKnowledgeDoc,
  type UpdateKnowledgeDocInput,
} from "./types";

export interface KnowledgeEditorInitialDraft {
  title?: string;
  category?: KnowledgeCategory;
}

export interface KnowledgeEditorDrawerProps {
  open: boolean;
  editingDoc: SchoolKnowledgeDoc | null;
  initialDraft?: KnowledgeEditorInitialDraft | null;
  onClose: () => void;
  onCreate: (input: CreateKnowledgeDocInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateKnowledgeDocInput) => Promise<void>;
}

const MAX_CONTENT_CHARS = 100_000;
const MAX_TITLE_CHARS = 240;

function AudienceCardIcon({ audience }: { audience: KnowledgeAudience }) {
  if (audience === "public") return <Globe className="h-4 w-4 text-[#0369A1]" aria-hidden="true" />;
  if (audience === "students_parents") {
    return <Users className="h-4 w-4 text-[#4958C8]" aria-hidden="true" />;
  }
  return <Lock className="h-4 w-4 text-[#202B45]" aria-hidden="true" />;
}

function KnowledgeEditorForm({
  editingDoc,
  initialDraft,
  onClose,
  onCreate,
  onUpdate,
}: Omit<KnowledgeEditorDrawerProps, "open">) {
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(editingDoc?.title ?? initialDraft?.title ?? "");
  const [titleHi, setTitleHi] = useState(editingDoc?.title_hi ?? "");
  const [category, setCategory] = useState<KnowledgeCategory>(
    editingDoc?.category ?? initialDraft?.category ?? "handbook",
  );
  const [audience, setAudience] = useState<KnowledgeAudience>(
    editingDoc?.audience ?? "students_parents",
  );
  const [expiresOn, setExpiresOn] = useState(editingDoc?.expires_on ?? "");
  const [sourceStorageKey, setSourceStorageKey] = useState(
    editingDoc?.source_storage_key ?? "",
  );
  const [rawContent, setRawContent] = useState(editingDoc?.raw_content ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    titleInputRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [onClose, submitting]);

  const trimmedTitle = title.trim();
  const trimmedContent = rawContent.trim();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (trimmedTitle.length === 0 || trimmedTitle.length > MAX_TITLE_CHARS) {
      setFormError(`Title must be between 1 and ${MAX_TITLE_CHARS} characters.`);
      return;
    }
    if (titleHi.trim().length > MAX_TITLE_CHARS) {
      setFormError(`Hindi title must be ${MAX_TITLE_CHARS} characters or fewer.`);
      return;
    }
    if (trimmedContent.length < 5 || trimmedContent.length > MAX_CONTENT_CHARS) {
      setFormError(
        `Document content must be between 5 and ${MAX_CONTENT_CHARS.toLocaleString("en-IN")} characters.`,
      );
      return;
    }
    if (expiresOn.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn.trim())) {
      setFormError("Expiry date must be a valid YYYY-MM-DD date.");
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const normalizedKey = sourceStorageKey.trim();
      const normalizedTitleHi = titleHi.trim();
      const normalizedExpiry = expiresOn.trim();

      if (editingDoc) {
        await onUpdate(editingDoc.id, {
          title: trimmedTitle,
          title_hi: normalizedTitleHi || null,
          category,
          audience,
          expires_on: normalizedExpiry || null,
          source_storage_key: normalizedKey || null,
          raw_content: trimmedContent,
        });
      } else {
        await onCreate({
          title: trimmedTitle,
          ...(normalizedTitleHi ? { title_hi: normalizedTitleHi } : {}),
          category,
          audience,
          ...(normalizedExpiry ? { expires_on: normalizedExpiry } : {}),
          ...(normalizedKey ? { source_storage_key: normalizedKey } : {}),
          raw_content: trimmedContent,
        });
      }
      onClose();
    } catch (err) {
      if (err instanceof PortalApiError) {
        setFormError(err.message);
      } else {
        setFormError("Could not save knowledge document. Please check your inputs and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={editingDoc ? `Edit ${editingDoc.title}` : "Add Knowledge Document"}
    >
      <button
        type="button"
        disabled={submitting}
        aria-label="Close document editor"
        onClick={onClose}
        className="fixed inset-0 bg-[#202B45]/45 backdrop-blur-xs transition-opacity duration-200 motion-reduce:transition-none"
      />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E6E8F2] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <h2 className="font-sans text-lg font-bold text-[#202B45]">
              {editingDoc ? "Edit Knowledge Document" : "Add Knowledge Document"}
            </h2>
            <p className="mt-0.5 text-xs text-[#68738A]">
              {editingDoc
                ? "Changes to content or audience automatically re-index chunks for the School AI."
                : "Published text is chunked and indexed into the school's grounded AI library."}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close editor"
            className="rounded-xl border border-[#E6E8F2] p-2 text-[#68738A] hover:bg-[#F5F6FC] hover:text-[#202B45]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto bg-white p-6">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#F18B78]/60 bg-[#FCE9E5] px-4 py-3 text-xs font-medium text-[#9A3412]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="kb-title" className="block text-xs font-semibold text-[#202B45]">
                Document Title <span className="text-[#9A3412]">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="kb-title"
                type="text"
                required
                maxLength={MAX_TITLE_CHARS}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Admission Process & Required Documents 2026-27"
                className="mt-1.5 w-full rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] focus:border-[#5867D9] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="kb-title-hi" className="block text-xs font-semibold text-[#202B45]">
                Hindi Title <span className="font-normal text-[#68738A]">(optional)</span>
              </label>
              <input
                id="kb-title-hi"
                type="text"
                maxLength={MAX_TITLE_CHARS}
                value={titleHi}
                onChange={(e) => setTitleHi(e.target.value)}
                placeholder="e.g. प्रवेश प्रक्रिया और आवश्यक दस्तावेज़"
                className="mt-1.5 w-full rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] focus:border-[#5867D9] focus:outline-none"
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[#202B45]">
              Audience Visibility <span className="text-[#9A3412]">*</span>
            </legend>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {KNOWLEDGE_AUDIENCES.map((audValue) => {
                const meta = AUDIENCE_META[audValue];
                const selected = audience === audValue;

                const selectedCls =
                  audValue === "public"
                    ? "border-[#42BDE8] bg-[#E7F6FC]/70"
                    : audValue === "students_parents"
                      ? "border-[#4958C8] bg-[#EDEBFF]/80"
                      : "border-[#202B45] bg-[#F5F6FC]";

                return (
                  <label
                    key={audValue}
                    className={`cursor-pointer rounded-2xl border p-3.5 transition-colors duration-150 ${
                      selected
                        ? `${selectedCls} ring-1 ring-[#4958C8]/25`
                        : "border-[#E6E8F2] bg-white hover:border-[#5867D9]/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="audience"
                      value={audValue}
                      checked={selected}
                      onChange={() => setAudience(audValue)}
                      className="sr-only"
                    />
                    <div className="flex items-center gap-2">
                      <AudienceCardIcon audience={audValue} />
                      <span className="font-sans text-xs font-bold text-[#202B45]">
                        {meta.label}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#68738A]">
                      {meta.shortDesc}
                    </p>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="kb-category" className="block text-xs font-semibold text-[#202B45]">
                Category <span className="text-[#9A3412]">*</span>
              </label>
              <select
                id="kb-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}
                className="mt-1.5 w-full rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] focus:border-[#5867D9] focus:outline-none"
              >
                {KNOWLEDGE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="kb-expiry" className="block text-xs font-semibold text-[#202B45]">
                Expiry Date <span className="font-normal text-[#68738A]">(optional)</span>
              </label>
              <input
                id="kb-expiry"
                type="date"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] tabular-nums focus:border-[#5867D9] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="kb-storage-key" className="block text-xs font-semibold text-[#202B45]">
                Internal Object Storage Key{" "}
                <span className="font-normal text-[#68738A]">(optional relative key, no URL)</span>
              </label>
              <input
                id="kb-storage-key"
                type="text"
                value={sourceStorageKey}
                onChange={(e) => setSourceStorageKey(e.target.value)}
                placeholder="e.g. tenants/school/handbook/2026.pdf"
                className="mt-1.5 w-full rounded-xl border border-[#E6E8F2] bg-white px-3.5 py-2 font-mono text-xs text-[#202B45] focus:border-[#5867D9] focus:outline-none"
              />
            </div>
          </div>

          <div
            role="note"
            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
              audience === "public"
                ? "border-[#E58A35]/45 bg-[#FFF2DA] text-[#92400E]"
                : "border-[#E6E8F2] bg-[#F5F6FC] text-[#68738A]"
            }`}
          >
            <AlertTriangle
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                audience === "public" ? "text-[#E58A35]" : "text-[#68738A]"
              }`}
              aria-hidden="true"
            />
            <span>
              Do not add confidential student, guardian, health or employee information to documents intended for a broad audience.
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="kb-content" className="block text-xs font-semibold text-[#202B45]">
                Knowledge Document Content <span className="text-[#9A3412]">*</span>
              </label>
              <span className="text-[11px] text-[#68738A] tabular-nums">
                {rawContent.length.toLocaleString("en-IN")} / {MAX_CONTENT_CHARS.toLocaleString("en-IN")}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#68738A]">
              Write clear headings and short paragraphs. Exact facts (timings, fee rules, contacts) work best for AI grounding.
            </p>
            <textarea
              id="kb-content"
              required
              rows={10}
              maxLength={MAX_CONTENT_CHARS}
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
              placeholder="Paste official handbook sections, fee policies, transport timings, or approved circulars..."
              className="mt-2 w-full rounded-xl border border-[#E6E8F2] bg-white p-3.5 text-sm leading-relaxed text-[#202B45] focus:border-[#5867D9] focus:outline-none"
            />
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#E6E8F2] bg-[#F5F6FC] px-6 py-3.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-[#E6E8F2] bg-white px-4 py-2 text-xs font-semibold text-[#202B45] hover:bg-[#F5F6FC]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-[#4958C8] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#5867D9] disabled:opacity-50"
          >
            {submitting
              ? editingDoc
                ? "Saving changes..."
                : "Publishing..."
              : editingDoc
                ? "Save Changes"
                : "Publish to Knowledge Base"}
          </button>
        </footer>
      </form>
    </div>
  );
}

/**
 * Distraction-free solid white slide-over composer and editor matching createKnowledgeDocSchema / patchKnowledgeDocSchema.
 */
export function KnowledgeEditorDrawer(props: KnowledgeEditorDrawerProps) {
  if (!props.open) return null;

  const formKey = props.editingDoc?.id ?? `${props.initialDraft?.category ?? "new"}-${props.initialDraft?.title ?? ""}`;

  return (
    <KnowledgeEditorForm
      key={formKey}
      editingDoc={props.editingDoc}
      initialDraft={props.initialDraft}
      onClose={props.onClose}
      onCreate={props.onCreate}
      onUpdate={props.onUpdate}
    />
  );
}
