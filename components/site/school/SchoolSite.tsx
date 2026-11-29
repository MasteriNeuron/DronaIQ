import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { GALLERY, EVENTS, SCHOOL } from "@/lib/site/school/aarohan";
import { slotPhoto } from "@/lib/site/school/photos";
import { THEMES } from "@/lib/site/context";
import { SchoolHeader, SchoolFooter, ThemeSwitcher } from "./SchoolChrome";
import { Academics, Achievers, Admissions, Facilities, Festivals, Head, Intro, Messages, News, Parents, SchoolHero, StudentLife, Testimonials } from "./SchoolSections";
import { NoticeBoard } from "./NoticeBoard";
import { EventCalendar } from "./EventCalendar";
import { Gallery } from "./Gallery";
import { SchoolEnquiry } from "./SchoolEnquiry";
import { ScrollTop } from "./SchoolClient";

export const DEFAULT_THEME = "scholar-burgundy";
export const resolveSchoolTheme = (v: string | string[] | undefined) => (typeof v === "string" && (THEMES as readonly string[]).includes(v) ? v : DEFAULT_THEME);

/** Shared frame: theme wrapper, demo banner, header, footer, theme switcher and scroll-to-top. */
export function SchoolFrame({ theme, children }: { theme: string; children: ReactNode }) {
  return (
    <div data-theme={theme} lang="en" className="site-root min-h-dvh">
      <a href="#main" className="skip-link">Skip to content</a>
      <p className="bg-accent px-4 py-1.5 text-center text-xs font-semibold text-on-accent"><Info className="mr-1.5 inline h-3.5 w-3.5" />Demonstration website for a fictional school. All names, notices, results and images are sample content.</p>
      <SchoolHeader />
      <main id="main">{children}</main>
      <SchoolFooter />
      <ThemeSwitcher current={theme} />
      <ScrollTop />
    </div>
  );
}

export function SchoolSite({ theme }: { theme: string }) {
  const galleryPhotos = Object.fromEntries(GALLERY.map((g) => [g.id, slotPhoto(g.id)]));
  const eventPhotos = Object.fromEntries(EVENTS.map((e) => [e.date, slotPhoto(`ev-${e.date}`)]));
  return (
    <SchoolFrame theme={theme}>
      <SchoolHero />
      <section id="notices" className="site-tex-ruled relative">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <Head eyebrow="Resources · Notice board" title="School Notice Board" sub="Important announcements, circulars and updates for parents and students." />
          <div className="mt-10"><NoticeBoard /></div>
        </div>
      </section>
      <Intro />
      <Messages />
      <Academics />
      <Facilities />
      <StudentLife />
      <section id="events" className="bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <Head eyebrow="Events & calendar" title="What Is Coming Up at Drona" sub={`Academic session ${SCHOOL.session}. All dates are fictional demo entries.`} />
          <div className="mt-10"><EventCalendar photos={eventPhotos} /></div>
        </div>
      </section>
      <Festivals />
      <News />
      <Achievers />
      <section id="gallery" className="site-tex-grid">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <Head eyebrow="Photo gallery" title="Life at Drona, in Pictures" sub="Filter by category and open any photograph to see it larger." />
          <div className="mt-10"><Gallery photos={galleryPhotos} /></div>
        </div>
      </section>
      <Parents />
      <Admissions />
      <section id="enquiry" className="site-tex-dots">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div>
            <p className="site-eyebrow">Enquiry</p>
            <h2 className="site-h2 mt-3 text-primary">Talk to the Admission Office</h2>
            <p className="site-lead mt-4 text-muted">Send a few details and we will get back to you. This demo form shows exactly how the real one behaves, without sending anything.</p>
          </div>
          <SchoolEnquiry />
        </div>
      </section>
      <Testimonials />
    </SchoolFrame>
  );
}
