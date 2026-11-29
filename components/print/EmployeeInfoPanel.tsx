import { formatIstDate } from "@/lib/portal/format";
import { DocumentMetaGrid } from "./DocumentMetaGrid";
import type { MetaFieldItem, StaffPayslipData } from "./types";

/**
 * Defensively masks bank account numbers or PAN strings if an unmasked value is passed.
 */
export function maskBankAccountDisplay(raw: string | null | undefined): string | null {
  const s = raw?.trim();
  if (!s) return null;
  if (/^x+/i.test(s) || s.includes("*")) return s;
  const digits = s.replace(/\s+/g, "");
  if (digits.length <= 4) return `XXXX${digits}`;
  return `XXXX${digits.slice(-4)}`;
}

export function maskPanDisplay(raw: string | null | undefined): string | null {
  const s = raw?.trim().toUpperCase();
  if (!s) return null;
  if (s.includes("*") || /^X{3,}/.test(s)) return s;
  if (s.length === 10) {
    return `${s.slice(0, 2)}XXXXX${s.slice(-3)}`;
  }
  return s.length > 4 ? `XXXX${s.slice(-4)}` : "XXXX";
}

export interface EmployeeInfoPanelProps {
  employee: StaffPayslipData["employee"];
  compact?: boolean;
  className?: string;
}

/**
 * Confidential employee details panel enforcing masked PAN and bank account formatting.
 */
export function EmployeeInfoPanel({
  employee,
  compact = false,
  className = "",
}: EmployeeInfoPanelProps) {
  const items: MetaFieldItem[] = [
    { label: "Employee Name", value: employee.staffName, tone: "blue" },
    { label: "Employee Code", value: employee.employeeCode, mono: true },
    { label: "Designation", value: employee.designation },
    { label: "Department", value: employee.department },
    {
      label: "Date of Joining",
      value: employee.dateOfJoiningIso ? formatIstDate(employee.dateOfJoiningIso) : null,
    },
    { label: "Bank Account", value: maskBankAccountDisplay(employee.bankAccountMasked), mono: true },
    { label: "PAN", value: maskPanDisplay(employee.panMasked), mono: true },
    { label: "UAN / EPF No.", value: employee.uanNumber, mono: true },
    { label: "ESI No.", value: employee.esiNumber, mono: true },
    {
      label: "Paid Days",
      value: employee.paidDays !== null && employee.paidDays !== undefined ? employee.paidDays : null,
    },
    {
      label: "LOP Days",
      value: employee.lopDays !== null && employee.lopDays !== undefined ? employee.lopDays : null,
    },
  ];

  return (
    <DocumentMetaGrid
      title="Employee Details"
      items={items}
      columns={3}
      variant="pale-blue"
      compact={compact}
      className={className}
    />
  );
}
