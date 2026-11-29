"use client";

import { formatInrFromPaise } from "@/lib/portal/format";
import { AmountSummary } from "./AmountSummary";
import { DocumentTitle } from "./DocumentTitle";
import { EmployeeInfoPanel } from "./EmployeeInfoPanel";
import { PrintDocumentShell } from "./PrintDocumentShell";
import styles from "./PrintDocumentShell.module.css";
import { PrintTable, type PrintTableColumn } from "./PrintTable";
import { SchoolLetterhead } from "./SchoolLetterhead";
import { SignatureBlock } from "./SignatureBlock";
import type { PayslipComponentRow, StaffPayslipData } from "./types";

export interface StaffPayslipTemplateProps {
  data: StaffPayslipData;
  standalone?: boolean;
  className?: string;
}

function buildEarningsRows(earnings: StaffPayslipData["earnings"]): PayslipComponentRow[] {
  const rows: PayslipComponentRow[] = [];
  if (typeof earnings.basicPaise === "number") {
    rows.push({ label: "Basic Pay", amountPaise: earnings.basicPaise });
  }
  if (typeof earnings.daPaise === "number") {
    rows.push({ label: "Dearness Allowance (DA)", amountPaise: earnings.daPaise });
  }
  if (typeof earnings.hraPaise === "number") {
    rows.push({ label: "House Rent Allowance (HRA)", amountPaise: earnings.hraPaise });
  }
  if (typeof earnings.specialAllowancePaise === "number") {
    rows.push({ label: "Special Allowance", amountPaise: earnings.specialAllowancePaise });
  }
  if (typeof earnings.otherAllowancesPaise === "number") {
    rows.push({ label: "Other Allowances", amountPaise: earnings.otherAllowancesPaise });
  }
  if (earnings.customItems?.length) {
    for (const item of earnings.customItems) {
      rows.push(item);
    }
  }
  return rows;
}

function buildDeductionRows(deductions: StaffPayslipData["deductions"]): PayslipComponentRow[] {
  const rows: PayslipComponentRow[] = [];
  if (typeof deductions.epfPaise === "number") {
    rows.push({ label: "Employee Provident Fund (EPF)", amountPaise: deductions.epfPaise });
  }
  if (typeof deductions.esiPaise === "number") {
    rows.push({ label: "Employees' State Insurance (ESI)", amountPaise: deductions.esiPaise });
  }
  if (typeof deductions.professionalTaxPaise === "number") {
    rows.push({ label: "Professional Tax (PT)", amountPaise: deductions.professionalTaxPaise });
  }
  if (typeof deductions.tdsPaise === "number") {
    rows.push({ label: "Tax Deducted at Source (TDS)", amountPaise: deductions.tdsPaise });
  }
  if (typeof deductions.otherDeductionsPaise === "number") {
    rows.push({ label: "Other Deductions", amountPaise: deductions.otherDeductionsPaise });
  }
  if (deductions.customItems?.length) {
    for (const item of deductions.customItems) {
      rows.push(item);
    }
  }
  return rows;
}

function moneyCell(paise: number): string {
  return Number.isSafeInteger(paise) ? formatInrFromPaise(paise) : "Invalid Amount";
}

/**
 * Formal, confidential A4 Indian Staff Payslip using integer paise values and masked identifiers.
 */
export function StaffPayslipTemplate({
  data,
  standalone = true,
  className = "",
}: StaffPayslipTemplateProps) {
  const earningRows = buildEarningsRows(data.earnings);
  const deductionRows = buildDeductionRows(data.deductions);

  const earningColumns: PrintTableColumn<PayslipComponentRow>[] = [
    {
      key: "component",
      header: "Earnings",
      render: (row) => <span className="font-medium text-[#111827]">{row.label}</span>,
    },
    {
      key: "amount",
      header: "Amount (INR)",
      align: "right",
      widthClass: "w-32",
      render: (row) => (
        <span className="font-semibold text-[#14283F]">{moneyCell(row.amountPaise)}</span>
      ),
    },
  ];

  const deductionColumns: PrintTableColumn<PayslipComponentRow>[] = [
    {
      key: "component",
      header: "Deductions",
      render: (row) => <span className="font-medium text-[#111827]">{row.label}</span>,
    },
    {
      key: "amount",
      header: "Amount (INR)",
      align: "right",
      widthClass: "w-32",
      render: (row) => (
        <span className="font-semibold text-[#14283F]">{moneyCell(row.amountPaise)}</span>
      ),
    },
  ];

  const body = (
    <div className="space-y-4">
      <SchoolLetterhead {...data.institution} />

      <DocumentTitle
        title="CONFIDENTIAL — SALARY SLIP"
        subtitle={[
          `Salary Month: ${data.salaryMonthLabel}`,
          data.financialYear ? `Financial Year ${data.financialYear}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        accent="royal"
        badge={
          data.slipStatus ? (
            <span className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#14283F] uppercase">
              {data.slipStatus.replace(/_/g, " ")}
            </span>
          ) : undefined
        }
      />

      <EmployeeInfoPanel employee={data.employee} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <PrintTable
          caption="Salary earnings breakdown"
          columns={earningColumns}
          rows={earningRows}
          rowKey={(row, idx) => `earn-${row.label}-${idx}`}
          emptyMessage="No earning components recorded."
          footerRow={
            <tr>
              <td className="px-3 py-2 text-xs text-[#14283F]">Gross Earnings</td>
              <td className="px-3 py-2 text-right text-xs text-[#14283F] tabular-nums">
                {moneyCell(data.grossEarningsPaise)}
              </td>
            </tr>
          }
        />

        <PrintTable
          caption="Salary deductions breakdown"
          columns={deductionColumns}
          rows={deductionRows}
          rowKey={(row, idx) => `ded-${row.label}-${idx}`}
          emptyMessage="No deductions recorded."
          footerRow={
            <tr>
              <td className="px-3 py-2 text-xs text-[#14283F]">Total Deductions</td>
              <td className="px-3 py-2 text-right text-xs text-[#14283F] tabular-nums">
                {moneyCell(data.totalDeductionsPaise)}
              </td>
            </tr>
          }
        />
      </div>

      <AmountSummary
        label="Net Pay Payable"
        amountPaise={data.netPayPaise}
        tone="blue"
        caption={`Gross Earnings (${moneyCell(data.grossEarningsPaise)}) − Total Deductions (${moneyCell(data.totalDeductionsPaise)})`}
      />

      {data.employerSignatoryName?.trim() || data.employerSignatoryRole?.trim() ? (
        <SignatureBlock
          signatures={[
            {
              roleLabel: data.employerSignatoryRole?.trim() || "Authorised Signatory",
              signerName: data.employerSignatoryName ?? null,
            },
          ]}
          compact
        />
      ) : null}

      <footer
        className={`${styles.avoidBreak} border-t border-[#CBD5E1] pt-3 text-center text-[10px] leading-relaxed text-[#64748B]`}
      >
        {data.confidentialNotice?.trim() ||
          "Private & Confidential: This is a computer-generated salary statement for the named employee only."}
      </footer>
    </div>
  );

  if (!standalone) {
    return <div className={className}>{body}</div>;
  }

  return (
    <PrintDocumentShell
      documentLabel={`Salary Slip · ${data.employee.staffName} (${data.salaryMonthLabel})`}
      helperText="Confidential A4 payroll statement."
      className={className}
    >
      {body}
    </PrintDocumentShell>
  );
}
