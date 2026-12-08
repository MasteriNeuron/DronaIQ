/** Skeleton of CBSE Appendix IX (Mandatory Public Disclosure): 5 sections, items to be filled in by the school.
 * Kept in line with the revised format re-issued with CBSE Circular No. 1/2026 (12 January 2026). Items are matched to stored rows by key,
 * so an item added here shows as "Not added" for existing schools until they fill it in; never rename an existing key. */
export const APPENDIX_IX_SKELETON: { section: string; items: [key: string, label: string][] }[] = [
  { section: "general_information", items: [
    ["school_name", "Name of the school"], ["affiliation_no", "Affiliation / Recognition No."],
    ["school_code", "School code"], ["postal_address", "Complete address with PIN code"],
    ["principal_name", "Principal name and qualification"], ["contact", "School e-mail and phone"]] },
  { section: "documents_and_information", items: [
    ["affiliation_letter", "Copy of affiliation / upgradation letter and recent extension"],
    ["society_registration", "Society / trust / company registration and renewal"],
    ["noc_state", "No Objection Certificate (NOC) from the State Government"],
    ["recognition_certificate", "Recognition certificate under RTE Act, 2009"],
    ["building_safety_certificate", "Valid building safety certificate"],
    ["fire_safety_certificate", "Valid fire safety certificate"],
    ["deo_certificate", "DEO certificate submitted for affiliation / upgradation / extension, or self-certification"],
    ["water_health_sanitation", "Drinking water, health and sanitation certificates, with the water testing report"],
    ["fee_structure", "Fee structure of the school"], ["annual_academic_calendar", "Annual academic calendar"],
    ["smc_list", "List of School Management Committee (SMC)"], ["pta_list", "List of Parents Teachers Association (PTA) members"]] },
  { section: "results_and_academics", items: [
    ["result_class_x", "Result of Class X (last three years)"], ["result_class_xii", "Result of Class XII (last three years)"]] },
  { section: "staff_teaching", items: [
    ["principal", "Principal"], ["vice_principal", "Vice principal"], ["headmaster", "Headmistress / headmaster"], ["total_teachers", "Total number of teachers (PGT / TGT / PRT), each with name, designation and qualification"],
    ["teacher_section_ratio", "Teachers-section ratio"], ["special_educator", "Details of special educator"], ["counsellor", "Details of counsellor and wellness teacher"]] },
  { section: "school_infrastructure", items: [
    ["campus_area", "Total campus area (sq. m)"], ["classrooms", "Number and size of classrooms"],
    ["labs", "Laboratories (science, computer) with size"], ["library", "Library: books, size, facilities"],
    ["internet_facility", "Internet facility (yes / no)"],
    ["washrooms", "Number of girls' and boys' toilets"], ["cwsn_toilets", "Number of CWSN toilets"],
    ["infrastructure_video", "Link to a YouTube video of the school's infrastructure"]] },
];
