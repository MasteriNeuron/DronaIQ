import { DocumentMetaGrid } from "./DocumentMetaGrid";
import type { MetaFieldItem } from "./types";

export interface StudentInfoPanelProps {
  title?: string;
  studentName: string;
  admissionNo?: string | null;
  className?: string | null;
  section?: string | null;
  rollNo?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  extraItems?: readonly MetaFieldItem[];
  compact?: boolean;
  containerClassName?: string;
}

/**
 * Reusable student and guardian information panel for Fee Receipts and Report Cards.
 */
export function StudentInfoPanel({
  title = "Student Details",
  studentName,
  admissionNo,
  className,
  section,
  rollNo,
  guardianName,
  guardianPhone,
  extraItems = [],
  compact = false,
  containerClassName = "",
}: StudentInfoPanelProps) {
  const classSection = [className, section].filter(Boolean).join(" · ");

  const items: MetaFieldItem[] = [
    { label: "Student Name", value: studentName, tone: "blue" },
    { label: "Admission No.", value: admissionNo, mono: true },
    { label: "Class & Section", value: classSection || null },
    { label: "Roll No.", value: rollNo, mono: true },
    { label: "Parent / Guardian", value: guardianName },
    { label: "Guardian Contact", value: guardianPhone, mono: true },
    ...extraItems,
  ];

  return (
    <DocumentMetaGrid
      title={title}
      items={items}
      columns={3}
      variant="pale-blue"
      compact={compact}
      className={containerClassName}
    />
  );
}
