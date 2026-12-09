import { code128Svg, verifyQrSvg } from "@/lib/modules/credentials/render";
import { formatCredentialCode } from "@/lib/modules/credentials/engine";
import type { AdmitCardData, CardBrand, IdCardData } from "./types";

export const SAMPLE_BRAND: CardBrand = { schoolName: "Sample Public School", schoolNameLocal: "नमूना पब्लिक स्कूल, बस्ती", address: "[School address line 1], [Town, Basti, Uttar Pradesh – 272001]", phone: "[School phone]" };

/** Demo data for previews and tests. Real cards come from a credential row. */
export function sampleIdCard(brand: CardBrand = SAMPLE_BRAND): IdCardData {
  const code = formatCredentialCode("student", 183);
  return {
    brand, role: "student", name: "Aarav Singh", subtitle: "Class 7 · Section B", idNumber: "2024/0183", bloodGroup: "B+", session: "2026–27", validTill: "31 Mar 2027", cardNo: code,
    qrSvg: verifyQrSvg(`https://school.example/v/${code}`), barcodeSvg: code128Svg(code, 8, false),
  };
}
export function sampleAdmitCard(brand: CardBrand = SAMPLE_BRAND, withSeat = true): AdmitCardData {
  const code = formatCredentialCode("admit_card", 183);
  return {
    brand, examName: "Half-Yearly Examination 2026–27", classLabel: "Class 7", studentName: "Aarav Singh", fatherName: "[Father’s name]", classSection: "7 · B", rollNo: "07B-23", admissionNo: "2024/0183", dob: "[DD Mon YYYY]",
    rows: [["15 Dec", "English"], ["17 Dec", "Mathematics"], ["19 Dec", "Hindi"], ["22 Dec", "Science"], ["24 Dec", "Social Science"]].map(([date, subject]) => ({ date: date!, subject: subject!, time: "9:00–11:30", room: withSeat ? "Rm 12" : null, seat: withSeat ? "A-14" : null })),
    qrSvg: verifyQrSvg(`https://school.example/v/${code}`),
  };
}
