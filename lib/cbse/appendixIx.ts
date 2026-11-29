/** Skeleton of CBSE Appendix IX (Mandatory Public Disclosure): 5 sections, items to be filled in by the school. */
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
    ["water_health_sanitation", "Water, health and sanitation certificates"],
    ["fee_structure", "Fee structure of the school"], ["annual_academic_calendar", "Annual academic calendar"],
    ["smc_list", "List of School Management Committee (SMC)"], ["pta_list", "List of Parents Teachers Association (PTA) members"]] },
  { section: "results_and_academics", items: [
    ["result_class_x", "Result of Class X (last three years)"], ["result_class_xii", "Result of Class XII (last three years)"]] },
  { section: "staff_teaching", items: [
    ["principal", "Principal"], ["total_teachers", "Total number of teachers (PGT / TGT / PRT)"],
    ["teacher_section_ratio", "Teachers-section ratio"], ["special_educator", "Details of special educator"], ["counsellor", "Details of counsellor and wellness teacher"]] },
  { section: "school_infrastructure", items: [
    ["campus_area", "Total campus area (sq. m)"], ["classrooms", "Number and size of classrooms"],
    ["labs", "Laboratories (science, computer) with size"], ["library", "Library: books, size, facilities"],
    ["washrooms", "Separate washrooms: boys and girls"]] },
];
