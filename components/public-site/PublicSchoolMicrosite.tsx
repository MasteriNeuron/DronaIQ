"use client";

import { useEffect, useRef, useState } from "react";
import { SchoolChatbotCompanion, SchoolChatbotWorkspace } from "@/components/chatbot";
import { AdmissionsInquirySection } from "./AdmissionsInquirySection";
import { NalandaEditorialMicrosite } from "./NalandaEditorialMicrosite";
import {
  PublicAcademicsSection,
  PublicActivitiesSection,
  PublicFacilitiesSection,
  PublicLeadershipSection,
} from "./PublicEditorialSections";
import { PublicHeroSection } from "./PublicHeroSection";
import { PublicNoticesAndHolidays } from "./PublicNoticesAndHolidays";
import { PublicSiteFooter } from "./PublicSiteFooter";
import { PublicSiteHeader } from "./PublicSiteHeader";
import { PublicTrustStrip } from "./PublicTrustStrip";
import type {
  AdmissionsInquiryPayload,
  AdmissionsInquiryResult,
  PublicAcademicsSectionData,
  PublicActivitiesSectionData,
  PublicFacilitiesSectionData,
  PublicHolidayItem,
  PublicLeadershipProfile,
  PublicNavLink,
  PublicNoticeItem,
  PublicSchoolProfile,
} from "./types";

export interface PublicSchoolMicrositeProps {
  profile: PublicSchoolProfile;
  academics?: PublicAcademicsSectionData | null;
  facilities?: PublicFacilitiesSectionData | null;
  activities?: PublicActivitiesSectionData | null;
  leadership?: PublicLeadershipProfile | null;
  notices: readonly PublicNoticeItem[];
  holidays: readonly PublicHolidayItem[];
  onSubmitInquiry?: (
    payload: AdmissionsInquiryPayload
  ) => Promise<AdmissionsInquiryResult | void>;
  enableLegacyEnquiryPost?: boolean;
  showPublicChatbot?: boolean;
  design?: "nalanda-editorial";
}

export function PublicSchoolMicrosite({
  profile,
  academics,
  facilities,
  activities,
  leadership,
  notices,
  holidays,
  onSubmitInquiry,
  enableLegacyEnquiryPost = false,
  showPublicChatbot = true,
  design,
}: PublicSchoolMicrositeProps) {
  const [aiWorkspaceOpen, setAiWorkspaceOpen] = useState(false);

  const tenantSlug = profile.tenantSlug?.trim() || "";
  const canMountChatbot = showPublicChatbot && Boolean(tenantSlug);

  const hasAcademics = Boolean(
    academics && (academics.summary.trim().length > 0 || academics.pillars.length > 0)
  );
  const hasFacilities = Boolean(facilities && facilities.items.length > 0);
  const hasActivities = Boolean(activities && activities.items.length > 0);
  const hasLeadership = Boolean(
    leadership && leadership.quote.trim().length > 0 && leadership.leaderName.trim().length > 0
  );

  const navLinks: PublicNavLink[] = [];
  if (hasAcademics) {
    navLinks.push({ id: "academics", label: "Academics", href: "#academics" });
  }
  if (hasFacilities) {
    navLinks.push({ id: "facilities", label: "Campus", href: "#facilities" });
  }
  if (hasActivities) {
    navLinks.push({ id: "activities", label: "Student Life", href: "#activities" });
  }
  navLinks.push({ id: "notices", label: "Notices", href: "#notices" });
  if (hasLeadership) {
    navLinks.push({ id: "leadership", label: "Leadership", href: "#leadership" });
  }
  navLinks.push({ id: "admissions", label: "Admissions", href: "#admissions" });
  if (canMountChatbot) {
    navLinks.push({ id: "ai-helpdesk", label: "Ask AI", href: "#ai-helpdesk" });
  }

  const aiDialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aiWorkspaceOpen) {
      return;
    }
    // move focus into the dialog, and give it back to whatever opened it when the dialog closes
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    aiDialogRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAiWorkspaceOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      opener?.focus();
    };
  }, [aiWorkspaceOpen]);

  if (design === "nalanda-editorial") {
    return (
      <NalandaEditorialMicrosite
        profile={profile}
        academics={academics}
        facilities={facilities}
        activities={activities}
        leadership={leadership}
        notices={notices}
        holidays={holidays}
        onSubmitInquiry={onSubmitInquiry}
        enableLegacyEnquiryPost={enableLegacyEnquiryPost}
        showPublicChatbot={showPublicChatbot && canMountChatbot}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#202B45] antialiased selection:bg-[#F2EEFF] selection:text-[#202B45]">
      <a
        href="#public-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-[#29365F] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Section 1: Sticky Glass Top Navigation */}
      <PublicSiteHeader
        schoolName={profile.schoolName}
        board={profile.board}
        affiliationNo={profile.affiliationNo}
        logoUrl={profile.logoUrl}
        navLinks={navLinks}
      />

      <main id="public-main-content">
        {/* Section 2: Aurora Editorial Hero */}
        <PublicHeroSection
          profile={profile}
          showChatbotCta={canMountChatbot}
          onOpenChatbot={canMountChatbot ? () => setAiWorkspaceOpen(true) : undefined}
        />

        {/* Section 3: Institutional Credentials & Trust Strip */}
        <PublicTrustStrip profile={profile} />

        {/* Section 4: Academic Excellence & Curriculum (optional) */}
        <PublicAcademicsSection data={academics} />

        {/* Section 5: Campus & Facilities Showcase (optional) */}
        <PublicFacilitiesSection data={facilities} />

        {/* Section 6: Student Life, Sports & Co-Curriculars (optional) */}
        <PublicActivitiesSection data={activities} />

        {/* Sections 7 & 8: Noticeboard Circulars & Academic Calendar Holidays */}
        <PublicNoticesAndHolidays notices={notices} holidays={holidays} />

        {/* Section 9: Leadership / Principal's Message (optional) */}
        <PublicLeadershipSection leadership={leadership} />

        {/* Section 10: Admissions Process & Inquiry Desk */}
        <AdmissionsInquirySection
          profile={profile}
          onSubmitInquiry={onSubmitInquiry}
          enableLegacyEnquiryPost={enableLegacyEnquiryPost}
        />

        {/* Section 11: Public School AI Helpdesk Launch Framing */}
        {canMountChatbot && (
          <section
            id="ai-helpdesk"
            aria-labelledby="public-ai-helpdesk-heading"
            className="bg-white py-14 sm:py-16"
          >
            <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
              <div className="rounded-3xl border border-[#E7E9F2] bg-[#F7F8FC]/85 p-6 shadow-sm backdrop-blur-xl sm:p-8">
                <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
                  <div className="max-w-2xl">
                    <span className="inline-flex items-center rounded-full border border-[#5867D9]/30 bg-[#F2EEFF] px-3 py-1 text-xs font-semibold text-[#202B45]">
                      Public School AI Helpdesk
                    </span>
                    <h2
                      id="public-ai-helpdesk-heading"
                      className="mt-3 text-2xl font-bold tracking-tight text-[#202B45] sm:text-3xl"
                    >
                      Have questions for {profile.schoolName}?
                    </h2>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#64748B]">
                      Ask our public website assistant in English or हिन्दी for official details on
                      admissions guidance, public notices, academic calendar holidays, and school
                      policies. Responses are grounded strictly in published public school records
                      with zero access to private student or family data.
                    </p>
                  </div>

                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setAiWorkspaceOpen(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#29365F] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-[#29365F]/20 transition hover:bg-[#5867D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
                    >
                      <span>Open AI Assistant</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Section 12: Institutional Footer */}
      <PublicSiteFooter profile={profile} navLinks={navLinks} />

      {/* Public Scoped AI Companion (Floating Widget + Expanded Workspace Dialog) */}
      {canMountChatbot && (
        <>
          <SchoolChatbotCompanion
            scope="public"
            tenantSlug={tenantSlug}
            schoolName={profile.schoolName}
          />

          {aiWorkspaceOpen && (
            <div
              ref={aiDialogRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={`${profile.schoolName} Public AI Assistant`}
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#202B45]/55 p-3 backdrop-blur-sm sm:p-6"
            >
              <div className="relative flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/70 bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#E7E9F2] bg-[#F7F8FC] px-5 py-3.5">
                  <div>
                    <p className="text-sm font-bold text-[#202B45]">
                      {profile.schoolName} · Public AI Assistant
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Grounded in published public school circulars, holidays, and knowledge docs
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiWorkspaceOpen(false)}
                    className="rounded-full border border-[#E7E9F2] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#202B45] transition hover:bg-[#F2EEFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5867D9]"
                  >
                    Close
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
                  <SchoolChatbotWorkspace
                    scope="public"
                    tenantSlug={tenantSlug}
                    schoolName={profile.schoolName}
                    className="h-full"
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
