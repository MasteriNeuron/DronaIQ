import type { Metadata } from "next";
import { AuroraMicrosite } from "@/app/sites/[tenantSlug]/aurora/AuroraMicrosite";
import { buildDemoPlan, DEMO_NAME } from "@/lib/demo/nalanda";
import { buildPublicSiteProps, selectPublicHolidays, selectPublicNotices, type AnnouncementRow, type CalendarRow } from "@/lib/public-site/data";
import { loadPublicSiteOrNull, type LoadedPublicSite } from "@/lib/public-site/load";
import { canonicalUrl } from "@/lib/seo/platform";

export const dynamic = "force-dynamic";
/** The demo school's public microsite on the platform host. Only a tenant flagged demo can be served here, never a real school. */
const DEMO_SCHOOL_SLUG = "nalanda-demo";
const NOBODY = "00000000-0000-4000-8000-000000000000";

/**
 * The live demo school when it has been seeded; otherwise the same sample school built from the built-in demo data, so the marketing
 * link always opens a working site. The sample is clearly a sample: the admissions form and the AI helper are switched off.
 */
async function demoSite(): Promise<{ site: LoadedPublicSite; sample: boolean }> {
  const live = await loadPublicSiteOrNull(DEMO_SCHOOL_SLUG).catch(() => null);
  const now = new Date(), plan = buildDemoPlan(now, NOBODY);
  const base = buildPublicSiteProps({
    slug: DEMO_SCHOOL_SLUG,
    name: DEMO_NAME,
    board: "CBSE",
    city: "Lucknow",
    state: "Uttar Pradesh",
    brandConfig: plan.brandConfig,
    admissionsOpen: live?.profile.admissionsOpen ?? false,
    academicSession: "2026-27",
  });
  const canonicalHolidays = selectPublicHolidays(
    plan.school.calendar as unknown as CalendarRow[],
    "2026-04-01",
    20,
  );
  const canonicalHolidayById = new Map(canonicalHolidays.map((holiday) => [holiday.id, holiday]));
  const holidays = (live?.holidays ?? canonicalHolidays)
    .map((holiday) => canonicalHolidayById.get(holiday.id) ?? holiday)
    .filter((holiday) => (holiday.endsOn || holiday.startsOn) >= plan.today)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const site: LoadedPublicSite = {
    ...base,
    profile: { ...base.profile, heroImageUrl: "/photos/school/students-campus.webp" },
    facilities: base.facilities && {
      ...base.facilities,
      featuredImageUrl: "/photos/school/science-team.webp",
      items: base.facilities.items.map((item) => ({
        ...item,
        imageUrl: item.name.toLowerCase().includes("lab")
          ? "/photos/school/robotics.webp"
          : item.name.toLowerCase().includes("library")
            ? "/photos/school/library.webp"
            : item.name.toLowerCase().includes("playground")
              ? "/photos/school/sports-day.webp"
              : null,
      })),
    },
    activities: base.activities && {
      ...base.activities,
      items: base.activities.items.map((item) => ({
        ...item,
        imageUrl: item.category === "Sports"
          ? "/photos/school/sports-day.webp"
          : item.category === "STEM"
            ? "/photos/school/science-fair.webp"
            : item.category === "Arts"
              ? "/photos/school/cultural-fest.webp"
              : null,
      })),
    },
    notices: live?.notices ?? selectPublicNotices(plan.school.announcements as unknown as AnnouncementRow[], now),
    holidays,
  };
  return { site, sample: !live };
}

export async function generateMetadata(): Promise<Metadata> {
  const { site } = await demoSite();
  return {
    title: `${site.profile.schoolName} | CBSE school`,
    description: site.profile.tagline ?? undefined,
    alternates: { canonical: canonicalUrl("/demo/school") },
    robots: { index: false, follow: true },
  };
}

export default async function DemoSchoolPage() {
  const { site, sample } = await demoSite();
  return <AuroraMicrosite design="nalanda-editorial" tenantSlug={DEMO_SCHOOL_SLUG} sample={sample} profile={site.profile} academics={site.academics} facilities={site.facilities} activities={site.activities} leadership={site.leadership} notices={site.notices} holidays={site.holidays} />;
}
