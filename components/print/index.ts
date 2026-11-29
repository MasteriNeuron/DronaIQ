export {
  INVALID_AMOUNT_WORDS_FALLBACK,
  INVALID_DATE_WORDS_FALLBACK,
  dateToWords,
  inrPaiseToWords,
} from "./formatWords";

export { PrintDocumentShell, type PrintDocumentShellProps } from "./PrintDocumentShell";
export { SchoolLetterhead, type SchoolLetterheadProps } from "./SchoolLetterhead";
export { DocumentTitle, type DocumentTitleProps } from "./DocumentTitle";
export { DocumentMetaGrid, type DocumentMetaGridProps } from "./DocumentMetaGrid";
export { PrintTable, type PrintTableColumn, type PrintTableProps } from "./PrintTable";
export { StudentInfoPanel, type StudentInfoPanelProps } from "./StudentInfoPanel";
export {
  EmployeeInfoPanel,
  maskBankAccountDisplay,
  maskPanDisplay,
  type EmployeeInfoPanelProps,
} from "./EmployeeInfoPanel";
export { AmountSummary, type AmountSummaryProps } from "./AmountSummary";
export { SignatureBlock, type SignatureBlockProps } from "./SignatureBlock";
export { VerificationBlock, type VerificationBlockProps } from "./VerificationBlock";

export { FeeReceiptTemplate, type FeeReceiptTemplateProps } from "./FeeReceiptTemplate";
export {
  TransferCertificateTemplate,
  type TransferCertificateTemplateProps,
} from "./TransferCertificateTemplate";
export { ReportCardTemplate, type ReportCardTemplateProps } from "./ReportCardTemplate";
export { StaffPayslipTemplate, type StaffPayslipTemplateProps } from "./StaffPayslipTemplate";

export type {
  DocumentSignature,
  FeeLineItem,
  FeePaymentMethod,
  FeePaymentStatus,
  FeeReceiptData,
  FeeReceiptStudentInfo,
  InstitutionMeta,
  MetaFieldItem,
  PayslipComponentRow,
  ReportCardCoScholasticItem,
  ReportCardData,
  ReportCardResultStatus,
  ReportCardSubjectRow,
  StaffPayslipData,
  TransferCertificateData,
  TransferCertificateFieldItem,
  VerificationMeta,
} from "./types";
