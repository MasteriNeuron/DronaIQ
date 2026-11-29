"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, CalendarDays, Download, Mail, MapPin, Menu, Phone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SchoolChatbotCompanion, SchoolChatbotWorkspace } from "@/components/chatbot";
import { formatIstDate } from "@/lib/portal/format";
import { AdmissionsInquirySection } from "./AdmissionsInquirySection";
import styles from "./nalanda-editorial.module.css";
import type {
  AdmissionsInquiryPayload,
  AdmissionsInquiryResult,
  PublicAcademicsSectionData,
  PublicActivitiesSectionData,
  PublicFacilitiesSectionData,
  PublicHolidayItem,
  PublicLeadershipProfile,
  PublicNoticeItem,
  PublicSchoolProfile,
} from "./types";

interface NalandaEditorialMicrositeProps {
  profile: PublicSchoolProfile;
  academics?: PublicAcademicsSectionData | null;
  facilities?: PublicFacilitiesSectionData | null;
  activities?: PublicActivitiesSectionData | null;
  leadership?: PublicLeadershipProfile | null;
  notices: readonly PublicNoticeItem[];
  holidays: readonly PublicHolidayItem[];
  onSubmitInquiry?: (payload: AdmissionsInquiryPayload) => Promise<AdmissionsInquiryResult | void>;
  enableLegacyEnquiryPost?: boolean;
  showPublicChatbot?: boolean;
}

const CAMPUS_NAV = [
  { label: "About Us", href: "#about" },
  { label: "Academics", href: "#academics" },
  { label: "Campus", href: "#facilities" },
  { label: "Student Life", href: "#activities" },
  { label: "Notices", href: "#notices" },
  { label: "Admissions", href: "#admissions" },
];

function CampusImage({
  src,
  alt,
  priority = false,
  className,
}: {
  src: string;
  alt: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={src}
      alt={alt}
      width={1536}
      height={1024}
      priority={priority}
      sizes="(max-width: 760px) 100vw, (max-width: 1200px) 50vw, 760px"
      className={className}
    />
  );
}

function calendarParts(value: string) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+05:30`) : new Date(value);
  if (Number.isNaN(parsed.getTime())) return { month: "DATE", day: "--" };
  return {
    month: new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "Asia/Kolkata" }).format(parsed).toUpperCase(),
    day: new Intl.DateTimeFormat("en-IN", { day: "2-digit", timeZone: "Asia/Kolkata" }).format(parsed),
  };
}

function holidayLabel(item: PublicHolidayItem) {
  if (!item.endsOn || item.endsOn === item.startsOn) return formatIstDate(item.startsOn);
  return `${formatIstDate(item.startsOn)} – ${formatIstDate(item.endsOn)}`;
}

export function NalandaEditorialMicrosite({
  profile,
  academics,
  facilities,
  activities,
  leadership,
  notices,
  holidays,
  onSubmitInquiry,
  enableLegacyEnquiryPost,
  showPublicChatbot = false,
}: NalandaEditorialMicrositeProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedNotices, setExpandedNotices] = useState<Record<string, boolean>>({});
  const [chatOpen, setChatOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const chatDialogRef = useRef<HTMLDivElement>(null);
  const schoolName = profile.schoolName.trim() || "Nalanda Public Academy (Demo)";

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!chatOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    chatDialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setChatOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      opener?.focus();
    };
  }, [chatOpen]);

  const location = [profile.campusCity, profile.campusState].filter(Boolean).join(", ");

  return (
    <div className={styles.site}>
      <a className={styles.skipLink} href="#school-main">Skip to main content</a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.brand} href="#top" aria-label={`${schoolName} home`}>
            <span className={styles.crest} aria-hidden="true">NA</span>
            <span className={styles.brandCopy}>
              <span className={styles.brandName}>{schoolName}</span>
              <span className={styles.brandMeta}>{profile.board || "CBSE"} · Aff. {profile.affiliationNo || "2132999 (demo)"}</span>
            </span>
          </a>

          <nav className={styles.desktopNav} aria-label="School navigation">
            {CAMPUS_NAV.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}
          </nav>

          <div className={styles.headerActions}>
            <Link href="/login" className={styles.loginLink}>Portal Sign In</Link>
            <a className={styles.headerCta} href="#admissions">Apply / Inquire</a>
          </div>

          <button
            ref={menuButtonRef}
            className={styles.menuButton}
            type="button"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            aria-controls="nalanda-mobile-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>

        <div
          ref={menuRef}
          id="nalanda-mobile-navigation"
          className={styles.mobileMenu}
          hidden={!menuOpen}
        >
          <nav aria-label="Mobile school navigation">
            {CAMPUS_NAV.map((item) => (
              <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>{item.label}</a>
            ))}
          </nav>
          <div className={styles.mobileActions}>
            <Link href="/login" onClick={() => setMenuOpen(false)}>Portal Sign In</Link>
            <a href="#admissions" onClick={() => setMenuOpen(false)}>Apply / Inquire</a>
          </div>
        </div>
      </header>

      <main id="school-main">
        <section className={styles.hero} id="top" aria-labelledby="school-hero-title">
          <div className={styles.heroPhoto}>
            <CampusImage
              src={profile.heroImageUrl || "/photos/school/students-campus.webp"}
              alt={`${schoolName} students together on campus`}
              priority
              className={styles.heroImage}
            />
          </div>
          <div className={styles.heroScrim} aria-hidden="true" />
          <div className={styles.heroContent}>
            <p className={styles.eyebrowLight}>A CBSE school in {location || "Lucknow, Uttar Pradesh"}</p>
            <p className={styles.heroSchoolName}>{schoolName}</p>
            <h1 id="school-hero-title">{profile.tagline?.trim() || "Curious minds. Confident futures."}</h1>
            <p className={styles.heroDescription}>
              {profile.description?.trim() || `A co-educational CBSE school in ${location || "Lucknow"}, with learning from Nursery to Class 9.`}
            </p>
            <div className={styles.heroBadges}>
              <span>{profile.board || "CBSE"}</span>
              {profile.academicSession && <span>Academic session {profile.academicSession}</span>}
              {profile.gradesOffered && <span>{profile.gradesOffered}</span>}
            </div>
            <div className={styles.heroActions}>
              <a className={styles.primaryButton} href="#admissions">Submit Admission Inquiry <ArrowRight aria-hidden="true" /></a>
              <a className={styles.secondaryButton} href="#notices">Noticeboard &amp; Calendar <ArrowDown aria-hidden="true" /></a>
              {showPublicChatbot && <button className={styles.secondaryButton} type="button" onClick={() => setChatOpen(true)}>Ask the school assistant</button>}
            </div>
            <p className={styles.heroAffiliation}>CBSE · Affiliation {profile.affiliationNo || "2132999 (demo)"}</p>
          </div>
          <a className={styles.scrollCue} href="#credentials" aria-label="Scroll to school information"><ArrowDown aria-hidden="true" /></a>
        </section>

        <section className={styles.credentials} id="credentials" aria-label="School credentials">
          <dl>
            {[
              ["Affiliation Board", profile.board || "CBSE"],
              ["Affiliation No.", profile.affiliationNo || "2132999 (demo)"],
              ["School Code", profile.schoolCode || "60999"],
              ["Grades Offered", profile.gradesOffered || "Nursery to Class 9"],
              ["Academic Session", profile.academicSession || "2026-27"],
              ["Campus Location", location || "Lucknow, Uttar Pradesh"],
            ].map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </section>

        <section className={styles.about} id="about" aria-labelledby="about-title">
          <div className={styles.aboutPhoto}>
            <CampusImage src="/photos/school/classroom.webp" alt="Teacher and students learning together in a classroom" className={styles.editorialImage} />
            <p className={styles.photoCaption}>Learning grows through attention, curiosity and care.</p>
          </div>
          <div className={styles.aboutCopy}>
            <p className={styles.eyebrow}>The Nalanda approach</p>
            <h2 id="about-title">A school where every question can begin a journey.</h2>
            <p>{academics?.summary || "A balanced CBSE programme with regular assessment, reading time and hands-on science learning."}</p>
            <ul>
              {(academics?.pillars ?? []).slice(0, 3).map((pillar) => (
                <li key={pillar.title}><span aria-hidden="true">—</span><div><h3>{pillar.title}</h3><p>{pillar.description}</p></div></li>
              ))}
            </ul>
            <a className={styles.textLink} href="#academics">Explore our academic approach <ArrowRight aria-hidden="true" /></a>
          </div>
        </section>

        {academics && (
          <section className={styles.academics} id="academics" aria-labelledby="academics-title">
            <div className={styles.sectionIntro}>
              <p className={styles.eyebrow}>A thoughtful progression</p>
              <h2 id="academics-title">{academics.heading || "Learning, stage by stage"}</h2>
              <p>{academics.summary}</p>
            </div>
            <div className={styles.academicFeature}>
              <div className={styles.academicImage}>
                <CampusImage src="/photos/school/science-team.webp" alt="Students presenting a science exhibition project" className={styles.editorialImage} />
              </div>
              <div className={styles.gradeStages}>
                {(academics.gradeBands ?? []).map((stage, index) => (
                  <article key={stage}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <h3>{stage}</h3>
                    <ArrowRight aria-hidden="true" />
                  </article>
                ))}
                <p className={styles.gradeNote}>The school currently offers classes through Class 9.</p>
              </div>
            </div>
          </section>
        )}

        {facilities && facilities.items.length > 0 && (
          <section className={styles.facilities} id="facilities" aria-labelledby="facilities-title">
            <div className={styles.facilitiesHeading}>
              <div>
                <p className={styles.eyebrow}>Spaces to explore</p>
                <h2 id="facilities-title">{facilities.heading || "A campus made for discovery"}</h2>
              </div>
              <p>{facilities.summary}</p>
            </div>
            <div className={styles.facilityGrid}>
              {facilities.items.map((item, index) => (
                <figure key={item.name} className={index === 0 ? styles.facilityFeature : styles.facilityItem}>
                  <div className={styles.facilityPhoto}>
                    {item.imageUrl && <CampusImage src={item.imageUrl} alt={`${item.name} at ${schoolName}`} className={styles.editorialImage} />}
                  </div>
                  <figcaption>
                    {item.category && <span>{item.category}</span>}
                    <h3>{item.name}</h3>
                    <p>{item.description}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {activities && activities.items.length > 0 && (
          <section className={styles.activities} id="activities" aria-labelledby="activities-title">
            <div className={styles.activitiesIntro}>
              <p className={styles.eyebrowLight}>Learning beyond lessons</p>
              <h2 id="activities-title">{activities.heading || "Room to play, make and belong."}</h2>
              <p>{activities.summary || "A school day has many ways to find a voice, build confidence and learn alongside others."}</p>
            </div>
            <div className={styles.activityGrid}>
              {activities.items.map((item) => (
                <article key={item.title} className={styles.activity}>
                  {item.imageUrl && <div className={styles.activityPhoto}><CampusImage src={item.imageUrl} alt={item.title} className={styles.editorialImage} /></div>}
                  <div className={styles.activityCopy}>
                    {item.category && <span>{item.category}</span>}
                    <h3>{item.title}</h3>
                    {item.description && <p>{item.description}</p>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className={styles.notices} id="notices" aria-labelledby="notices-title">
          <div className={styles.noticeColumn}>
            <div className={styles.sectionHeading}>
              <p className={styles.eyebrow}>From the school office</p>
              <h2 id="notices-title">Noticeboard &amp; circulars</h2>
            </div>
            {notices.length === 0 ? (
              <div className={styles.emptyState}><h3>No public notices at this time</h3><p>Published school circulars will appear here.</p></div>
            ) : (
              <div className={styles.noticeList}>
                {notices.map((notice) => {
                  const expanded = Boolean(expandedNotices[notice.id]);
                  const bodyId = `notice-body-${notice.id}`;
                  return (
                    <article key={notice.id} className={styles.notice}>
                      <div className={styles.noticeMeta}>
                        <time dateTime={notice.publishAt}>{formatIstDate(notice.publishAt)}</time>
                        <div>
                          {notice.isPinned && <span className={styles.noticeFlag}>Pinned</span>}
                          {notice.priority && notice.priority !== "normal" && <span className={styles.noticePriority}>{notice.priority}</span>}
                          {notice.category && <span className={styles.noticeCategory}>{notice.category}</span>}
                        </div>
                      </div>
                      <h3>{notice.title}</h3>
                      {notice.body?.trim() && (
                        <>
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={bodyId}
                            onClick={() => setExpandedNotices((current) => ({ ...current, [notice.id]: !current[notice.id] }))}
                          >
                            {expanded ? "Close circular" : "Read circular"}
                          </button>
                          <div id={bodyId} className={styles.noticeBody} hidden={!expanded}>{notice.body}</div>
                        </>
                      )}
                      {notice.attachments && notice.attachments.length > 0 && (
                        <ul className={styles.attachments}>
                          {notice.attachments.map((file) => (
                            <li key={file.href}><a href={file.href} download><Download aria-hidden="true" />{file.name}</a></li>
                          ))}
                        </ul>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className={styles.calendarColumn} id="calendar">
            <div className={styles.sectionHeading}>
              <p className={styles.eyebrow}>School schedule</p>
              <h2>Upcoming holidays &amp; events</h2>
            </div>
            {holidays.length === 0 ? (
              <div className={styles.emptyState}><h3>No upcoming dates listed</h3><p>New school dates will be shared here.</p></div>
            ) : (
              <div className={styles.holidayList}>
                {holidays.map((holiday) => {
                  const date = calendarParts(holiday.startsOn);
                  return (
                    <article key={holiday.id} className={styles.holiday}>
                      <div className={styles.dateBlock}><span>{date.month}</span><strong>{date.day}</strong></div>
                      <div><h3>{holiday.title}</h3><p>{holidayLabel(holiday)}</p>{holiday.isSchoolClosed && <span className={styles.closedTag}>Campus closed</span>}</div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {leadership && (
          <section className={styles.leadership} id="leadership" aria-labelledby="leadership-title">
            <div className={styles.leaderMonogram} aria-label={`Illustrative monogram for ${leadership.leaderName}`}>MV</div>
            <div className={styles.leadershipCopy}>
              <p className={styles.eyebrow}>A message from our principal</p>
              <h2 id="leadership-title" className={styles.visuallyHidden}>{leadership.messageTitle || "Leadership message"}</h2>
              <blockquote>“{leadership.quote}”</blockquote>
              <p className={styles.leaderName}>{leadership.leaderName}</p>
              <p className={styles.leaderTitle}>{leadership.designation}</p>
            </div>
          </section>
        )}

        <AdmissionsInquirySection
          profile={profile}
          onSubmitInquiry={onSubmitInquiry}
          enableLegacyEnquiryPost={enableLegacyEnquiryPost}
          variant="editorial"
        />

        {showPublicChatbot && (
          <section className={styles.assistant} aria-labelledby="assistant-title">
            <div><p className={styles.eyebrow}>Questions, answered with care</p><h2 id="assistant-title">Need a little more information?</h2><p>Ask our school assistant about published admissions guidance, notices and school policies.</p></div>
            <button type="button" onClick={() => setChatOpen(true)}>Ask the school assistant <ArrowRight aria-hidden="true" /></button>
          </section>
        )}
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerGrid}>
          <div className={styles.footerBrand}>
            <span className={styles.footerCrest} aria-hidden="true">NA</span>
            <h2>{schoolName}</h2>
            <p>A school community shaped by curiosity, care and the confidence to keep learning.</p>
            <p className={styles.demoNote}>Demonstration school site. School details and imagery are for product demonstration.</p>
          </div>
          <div><h3>Explore</h3><nav aria-label="Footer campus navigation">{CAMPUS_NAV.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}</nav></div>
          <div className={styles.footerContact}>
            <h3>Visit or contact us</h3>
            {profile.address && <p><MapPin aria-hidden="true" />{profile.address}</p>}
            {profile.phone && <a href={`tel:${profile.phone.replace(/[^\d+]/g, "")}`}><Phone aria-hidden="true" />{profile.phone}</a>}
            {profile.email && <a href={`mailto:${profile.email}`}><Mail aria-hidden="true" />{profile.email}</a>}
            {profile.admissionsOfficeHours && <p><CalendarDays aria-hidden="true" />{profile.admissionsOfficeHours}</p>}
            <p>{profile.board || "CBSE"} · Aff. {profile.affiliationNo || "2132999 (demo)"} · School Code {profile.schoolCode || "60999"}</p>
            <Link href="/login">Portal Sign In <ArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
        <div className={styles.footerBottom}><span>© {schoolName}</span><span>Powered by DronaIQ</span></div>
      </footer>

      {showPublicChatbot && (
        <>
          <SchoolChatbotCompanion scope="public" tenantSlug={profile.tenantSlug || "nalanda-demo"} schoolName={schoolName} />
          {chatOpen && (
            <div className={styles.dialogBackdrop}>
              <div ref={chatDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${schoolName} public assistant`} className={styles.chatDialog}>
                <div className={styles.dialogHeader}><div><strong>{schoolName} · School Assistant</strong><span>Based on published school information</span></div><button type="button" aria-label="Close assistant" onClick={() => setChatOpen(false)}><X aria-hidden="true" /></button></div>
                <div className={styles.chatWorkspace}><SchoolChatbotWorkspace scope="public" tenantSlug={profile.tenantSlug || "nalanda-demo"} schoolName={schoolName} className="h-full" /></div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
