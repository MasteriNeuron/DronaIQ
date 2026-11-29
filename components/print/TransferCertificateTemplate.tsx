"use client";

import { formatIstDate } from "@/lib/portal/format";
import { DocumentMetaGrid } from "./DocumentMetaGrid";
import { DocumentTitle } from "./DocumentTitle";
import { INVALID_DATE_WORDS_FALLBACK, dateToWords } from "./formatWords";
import { PrintDocumentShell } from "./PrintDocumentShell";
import styles from "./PrintDocumentShell.module.css";
import { SchoolLetterhead } from "./SchoolLetterhead";
import { SignatureBlock } from "./SignatureBlock";
import { VerificationBlock } from "./VerificationBlock";
import type {
  DocumentSignature,
  MetaFieldItem,
  TransferCertificateData,
  TransferCertificateFieldItem,
} from "./types";

export interface TransferCertificateTemplateProps {
  data: TransferCertificateData;
  standalone?: boolean;
  className?: string;
}

function buildDefaultFields(data: TransferCertificateData): TransferCertificateFieldItem[] {
  const dobFormatted = data.dobIso ? formatIstDate(data.dobIso) : null;
  const dobWordsRaw =
    data.dobInWordsOverride?.trim() ||
    (data.dobIso ? dateToWords(data.dobIso) : null);
  const dobWords =
    dobWordsRaw && dobWordsRaw !== INVALID_DATE_WORDS_FALLBACK ? dobWordsRaw : null;

  // `Array.isArray` does not narrow a readonly array, so branch on the string case instead.
  const subjectsText =
    typeof data.subjectsStudied === "string"
      ? data.subjectsStudied.trim() || null
      : data.subjectsStudied
        ? data.subjectsStudied.filter((s) => s.trim().length > 0).join(", ")
        : null;

  const nationalityAndCategory = [data.nationality?.trim(), data.category?.trim()]
    .filter(Boolean)
    .join(" / ");

  const rawRows: Array<{ label: string; value?: string | number | null; secondaryValue?: string | null }> = [
    { label: "Name of Pupil", value: data.pupilName },
    { label: "Mother's Name", value: data.motherName },
    { label: "Father's / Guardian's Name", value: data.fatherOrGuardianName },
    { label: "Nationality and Category", value: nationalityAndCategory || null },
    { label: "Date of Birth according to Admission Register", value: dobFormatted },
    {
      label: "Date of Birth in Figures & Words",
      value: dobFormatted,
      secondaryValue: dobWords,
    },
    { label: "Last Class Studied", value: data.lastClassStudied },
    { label: "Last Examination Taken & Result", value: data.lastExamTakenAndResult },
    { label: "Subjects Studied", value: subjectsText },
    { label: "Promotion Eligibility", value: data.promotionEligibility },
    { label: "Month up to which School Dues / Fees Paid", value: data.feesPaidUpTo },
    { label: "Total Working Days", value: data.workingDays },
    { label: "Total Working Days Present", value: data.daysPresent },
    { label: "General Conduct", value: data.generalConduct },
    {
      label: "Date of Application for Certificate",
      value: data.dateOfApplicationIso ? formatIstDate(data.dateOfApplicationIso) : null,
    },
    {
      label: "Date of Issue of Certificate",
      value: data.dateOfIssueIso ? formatIstDate(data.dateOfIssueIso) : null,
    },
    { label: "Reason for Leaving the School", value: data.reasonForLeaving },
    { label: "Any Other Remarks", value: data.remarks },
  ];

  const populated = rawRows.filter(
    (r) => r.value !== null && r.value !== undefined && String(r.value).trim() !== "",
  );

  return populated.map((row, idx) => ({
    number: `${idx + 1}.`,
    label: row.label,
    value: row.value,
    secondaryValue: row.secondaryValue,
  }));
}

/**
 * Conservative, formal Indian Transfer Certificate template with configurable labels/numbering,
 * exact calendar date-to-words rendering, three-column signatures, and verified QR metadata.
 */
export function TransferCertificateTemplate({
  data,
  standalone = true,
  className = "",
}: TransferCertificateTemplateProps) {
  const headerMeta: MetaFieldItem[] = [
    { label: "Book No.", value: data.bookNo, mono: true },
    { label: "Serial No.", value: data.serialNo, mono: true, tone: "blue" },
    { label: "Admission No.", value: data.admissionNo, mono: true },
    { label: "UDISE / PEN", value: data.udisePen, mono: true },
  ];

  const rows: TransferCertificateFieldItem[] = data.customFields?.length
    ? data.customFields.filter(
        (f) => f.value !== null && f.value !== undefined && String(f.value).trim() !== "",
      )
    : buildDefaultFields(data);

  const signatures: DocumentSignature[] = [
    { roleLabel: data.signatures?.classTeacherLabel ?? "Class Teacher" },
    { roleLabel: data.signatures?.checkedByLabel ?? "Checked By (Name & Designation)" },
    {
      roleLabel: data.signatures?.principalLabel ?? "Principal",
      note: "With School Seal",
    },
  ];

  const titleText = data.documentTitle?.trim() || "TRANSFER CERTIFICATE";
  const subtitleText =
    data.subtitle?.trim() ||
    (data.boardLabel?.trim()
      ? `${data.boardLabel.trim()} · School Leaving Record`
      : "School Leaving & Academic Record Certificate");

  const body = (
    <div className="space-y-4">
      <SchoolLetterhead {...data.institution} />

      <DocumentTitle
        title={titleText}
        subtitle={subtitleText}
        accent="navy"
        badge={
          data.boardLabel?.trim() ? (
            <span className="rounded-md border border-[#CBD5E1] bg-[#EAF4FC] px-2.5 py-0.5 text-[11px] font-semibold text-[#14283F]">
              {data.boardLabel.trim()}
            </span>
          ) : undefined
        }
      />

      <DocumentMetaGrid items={headerMeta} columns={4} variant="plain" compact />

      <section aria-label="Certificate particulars" className="rounded-xl border border-[#CBD5E1] bg-white">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-[#64748B]">
            No certificate fields supplied.
          </p>
        ) : (
          <dl className="divide-y divide-[#CBD5E1]">
            {rows.map((row, idx) => (
              <div
                key={`${row.number ?? idx}-${row.label}`}
                className={`${styles.avoidBreak} grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[2.25rem_1fr_1.15fr] sm:gap-3`}
              >
                <span className="text-xs font-semibold text-[#1648C7] tabular-nums">
                  {row.number ?? `${idx + 1}.`}
                </span>
                <dt className="text-xs font-medium text-[#64748B]">{row.label}</dt>
                <dd className="text-xs font-semibold text-[#111827] tabular-nums">
                  <span>{row.value}</span>
                  {row.secondaryValue ? (
                    <span className="mt-0.5 block font-normal text-[#14283F]">
                      ({row.secondaryValue})
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <SignatureBlock signatures={signatures} />

      <VerificationBlock verification={data.verification} />
    </div>
  );

  if (!standalone) {
    return <div className={className}>{body}</div>;
  }

  return (
    <PrintDocumentShell
      documentLabel={
        data.serialNo ? `${titleText} · ${data.serialNo}` : titleText
      }
      helperText="Formal A4 institutional certificate layout."
      className={className}
    >
      {body}
    </PrintDocumentShell>
  );
}
