export interface PublicSchoolProfile {
  schoolName: string;
  tenantSlug?: string | null;
  tagline?: string | null;
  description?: string | null;
  board?: string | null;
  affiliationNo?: string | null;
  schoolCode?: string | null;
  gradesOffered?: string | null;
  academicSession?: string | null;
  campusCity?: string | null;
  campusState?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  heroImageUrl?: string | null;
  admissionsOpen?: boolean;
  admissionsOfficeHours?: string | null;
}

export interface PublicAcademicPillar {
  title: string;
  description: string;
  badge?: string | null;
}

export interface PublicAcademicsSectionData {
  heading?: string | null;
  summary: string;
  gradeBands?: readonly string[];
  pillars: readonly PublicAcademicPillar[];
}

export interface PublicFacilityItem {
  name: string;
  description: string;
  category?: string | null;
  imageUrl?: string | null;
}

export interface PublicFacilitiesSectionData {
  heading?: string | null;
  summary?: string | null;
  featuredImageUrl?: string | null;
  items: readonly PublicFacilityItem[];
}

export interface PublicActivityItem {
  title: string;
  description?: string | null;
  category?: string | null;
  imageUrl?: string | null;
}

export interface PublicActivitiesSectionData {
  heading?: string | null;
  summary?: string | null;
  items: readonly PublicActivityItem[];
}

export interface PublicLeadershipProfile {
  quote: string;
  leaderName: string;
  designation: string;
  portraitUrl?: string | null;
  messageTitle?: string | null;
}

export interface PublicNoticeAttachment {
  name: string;
  href: string;
}

export interface PublicNoticeItem {
  id: string;
  title: string;
  category?: string | null;
  publishAt: string;
  body?: string | null;
  priority?: "normal" | "important" | "urgent";
  isPinned?: boolean;
  attachments?: readonly PublicNoticeAttachment[];
}

export interface PublicHolidayItem {
  id: string;
  title: string;
  startsOn: string;
  endsOn?: string | null;
  eventType?: string | null;
  isSchoolClosed?: boolean;
}

export interface AdmissionsInquiryPayload {
  studentName: string;
  targetClass: string;
  academicSession?: string;
  guardianName: string;
  phone: string;
  email?: string;
  message?: string;
}

export interface AdmissionsInquiryResult {
  referenceId?: string | null;
  message?: string | null;
  submitted?: boolean;
}

export interface PublicNavLink {
  id: string;
  label: string;
  href: string;
}
