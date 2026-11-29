import { createElement } from "react";
import Image from "next/image";
import { ArrowRight, BookOpen, Check, FileDown, FileText, Heart, Quote, ShieldCheck, Sparkles, Trophy, Users, type LucideIcon } from "lucide-react";
import {
  ACHIEVEMENT_AREAS, ACTIVITIES, FESTIVALS, ADMISSION_STEPS, AGE_CRITERIA, DOCUMENTS, FACILITIES, HIGHLIGHTS, NEWS, PARENT_LINKS, SCHOOL, SLIDES, STAGES, TESTIMONIALS, TOPPERS,
} from "@/lib/site/school/aarohan";
import { slotPhoto } from "@/lib/site/school/photos";
import { PhotoView, sceneIcon } from "./PhotoView";
import { HeroSlider } from "./HeroSlider";
import { Reveal } from "@/components/marketing/Reveal";
import { AcademicJourney } from "./AcademicJourney";
import { CampusExplorer } from "./CampusExplorer";
import { StudentLifeExplorer } from "./StudentLifeExplorer";
import { FestivalTimeline } from "./FestivalTimeline";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export function Head({ eyebrow, title, sub, light, center, number }: { eyebrow: string; title: string; sub?: string; light?: boolean; center?: boolean; number?: string }) {
  return (
    <Reveal className={`site-editorial-head ${center ? "site-editorial-head--center" : ""} ${light ? "site-editorial-head--light" : ""} ${center ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}`}>
      {number ? <span className="site-rail-number" aria-hidden="true">{number}</span> : null}
      <div>
        <p className={`site-eyebrow ${center ? "justify-center" : ""}`}>{eyebrow}</p>
        <h2 className={`site-h2 mt-3 ${light ? "text-white" : "text-primary"}`}>{title}</h2>
        {sub ? <p className={`site-lead mt-4 ${light ? "text-white/80" : "text-muted"}`}>{sub}</p> : null}
      </div>
    </Reveal>
  );
}

export function SchoolHero() {
  const slides = SLIDES.map((s) => ({ ...s, src: slotPhoto(s.key) }));
  const icons: LucideIcon[] = [BookOpen, Heart, Sparkles];
  return (
    <section id="top" className="site-hero-editorial relative overflow-hidden">
      <svg className="site-hero-arch" viewBox="0 0 360 520" fill="none" aria-hidden="true">
        <path d="M22 510V180C22 92 92 22 180 22s158 70 158 158v330" />
        <path d="M54 510V180c0-70 56-126 126-126s126 56 126 126v330" />
        <circle cx="22" cy="170" r="4" /><circle cx="338" cy="170" r="4" />
      </svg>
      <div className="site-hero-rail" aria-hidden="true"><span>01</span><span>THE SCHOOL</span></div>
      <div className="relative mx-auto grid max-w-[84rem] items-center gap-12 px-5 py-14 md:py-20 lg:grid-cols-[0.92fr_1.08fr] lg:gap-16">
        <div className="site-hero-copy">
          <p className="site-eyebrow">{SCHOOL.name} · {SCHOOL.city.split(",")[0]}</p>
          <h1 className="site-display mt-5 text-primary">A Place Where Young Minds Discover Their <span className="site-hero-highlight">Potential.</span></h1>
          <p className="site-lead mt-6 max-w-xl text-fg/80">At {SCHOOL.name}, we nurture curiosity, encourage creativity and build the confidence children need to become thoughtful, capable and responsible individuals.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#about" className="site-btn site-btn-arrow">Explore Our School<ArrowRight className="h-4 w-4" /></a>
            <a href="#admissions" className="site-btn-ghost">Admissions {SCHOOL.nextSession}</a>
          </div>
          <ul className="site-hero-highlights mt-10" aria-label="School values">
            {HIGHLIGHTS.map((h, i) => { const I = icons[i]!; return (
              <li key={h}><I aria-hidden="true" /><span>{h}</span></li>
            ); })}
          </ul>
        </div>
        <HeroSlider slides={slides} />
      </div>
    </section>
  );
}

export function Intro() {
  const cards = [
    { icon: ShieldCheck, t: "A Supportive Learning Environment", d: "Small groups, caring teachers and a calm, safe campus." },
    { icon: Trophy, t: "Opportunities Beyond the Classroom", d: "Sports, music, art, science and clubs for every interest." },
    { icon: Heart, t: "Values That Shape Character", d: "Respect, honesty and responsibility, taught every day." },
  ];
  return (
    <section id="about" className="site-section-ivory relative overflow-hidden">
      <div className="mx-auto grid max-w-[84rem] gap-14 px-5 py-20 md:py-28 lg:grid-cols-[1.02fr_0.98fr] lg:items-center">
        <Reveal className="site-editorial-photo relative">
          <PhotoView src={slotPhoto("intro")} label="Students arriving on the Drona campus" scene="campus" tone="a" className="site-about-photo aspect-[4/3]" sizes="(min-width:1024px) 52vw, 100vw" tag={false} />
          <div className="site-motto-panel"><p className="dq-sanskrit text-xl text-primary">{SCHOOL.mottoSa}</p><p className="mt-1 text-xs italic text-muted">{SCHOOL.mottoEn}</p></div>
          <span className="site-photo-corners" aria-hidden="true" />
        </Reveal>
        <Reveal delay={1} className="site-about-copy">
          <p className="site-eyebrow">Our school · 03</p>
          <h2 className="site-h2 mt-3 text-primary">Welcome to {SCHOOL.name}</h2>
          <p className="site-lead mt-5 text-fg/85">Every child carries a world of possibilities. At {SCHOOL.name}, we provide an environment where curiosity is encouraged, individuality is respected and learning becomes a meaningful journey.</p>
          <p className="site-lead mt-4 text-fg/85">Our approach combines strong academic foundations with sports, creativity, values and opportunities for exploration. We believe that education should prepare children not only for examinations but also for life.</p>
          <a href="#academics" className="site-text-link mt-7">Explore the learning journey<ArrowRight className="h-4 w-4" /></a>
          <dl className="site-vision-mission mt-9">
            <div><dt>Vision</dt><dd>To inspire confident, curious learners who lead with kindness.</dd></div>
            <div><dt>Mission</dt><dd>{SCHOOL.philosophy}</dd></div>
          </dl>
        </Reveal>
      </div>
      <ul className="site-values mx-auto grid max-w-[84rem] gap-6 px-5 pb-20 sm:grid-cols-3 md:pb-28">
        {cards.map(({ icon: I, t, d }, i) => (
          <li key={t}><span className="site-values__index">0{i + 1} · <I aria-hidden="true" /></span><h3>{t}</h3><p>{d}</p></li>
        ))}
      </ul>
    </section>
  );
}

function Portrait({ name, tone, src }: { name: string; tone: "a" | "b"; src: string | null }) {
  const init = name.replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").charAt(0);
  return (
    <div className={`site-photo site-photo-${tone} relative grid aspect-[4/5] w-48 shrink-0 place-items-center overflow-hidden rounded-t-[999px] rounded-b-2xl shadow-xl ring-4 ring-surface sm:w-52`} role="img" aria-label={src ? `Portrait of ${name}` : `Portrait placeholder for ${name}`}>
      {src ? <Image src={src} alt="" fill sizes="13rem" className="object-cover object-[50%_18%]" /> : (<><span className="text-7xl font-extrabold text-white/90">{init}</span><span className="site-photo-tag">Portrait placeholder</span></>)}
    </div>
  );
}

export function Messages() {
  const m = [
    { who: SCHOOL.chair, tone: "a" as const, text: "Education is one of the most meaningful investments we make in the future. Our responsibility is to create an environment where every child feels encouraged to explore, learn and grow. At Drona, we believe that knowledge, values and opportunities together shape confident individuals." },
    { who: SCHOOL.principal, tone: "b" as const, text: "Every child has a unique ability waiting to be discovered. Our aim is to make learning engaging, purposeful and joyful. Through dedicated teaching, thoughtful guidance and a balanced school experience, we strive to help our students become curious learners and compassionate citizens." },
  ];
  return (
    <section id="messages" className="site-section-leadership">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Leadership" title="Messages from Our Leadership" number="04" />
        <div className="site-leadership-grid mt-12">
          {m.map((x, i) => (
            <Reveal key={x.who.name} delay={((i % 2) + 1) as 1 | 2} className={`site-leadership-item ${i === 0 ? "site-leadership-item--chair" : "site-leadership-item--principal"}`}>
              <Portrait name={x.who.name} tone={x.tone} src={slotPhoto(x.who === SCHOOL.principal ? "principal" : "chairman")} />
              <div className="site-leadership-copy"><Quote aria-hidden="true" /><blockquote>{x.text}</blockquote>
                <p className="site-leadership-name">{x.who.name}</p><p className="site-leadership-title">{x.who.title}</p></div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Academics() {
  return (
    <section id="academics" className="site-section-academics">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Academic programmes" title="Learning at Every Stage" sub="A CBSE-style academic framework, presented here for demonstration purposes." number="05" />
        <Reveal className="mt-14"><AcademicJourney stages={STAGES} /></Reveal>
      </div>
    </section>
  );
}

export function Facilities() {
  return (
    <section id="facilities" className="site-section-campus">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Facilities" title="Spaces Built for Learning" sub="Everything below is illustrative demo content. No dimensions, equipment counts or certifications are implied." number="06" />
        <div className="mt-12">
          <CampusExplorer items={FACILITIES.map((f) => ({ name: f.name, text: f.text, scene: f.scene, tone: f.tone, src: slotPhoto(f.key) }))} />
        </div>
      </div>
    </section>
  );
}

export function StudentLife() {
  return (
    <section id="student-life" className="site-section-student-life relative overflow-hidden">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Student life" title="Learning Goes Beyond the Classroom" light sub="Assemblies, matches, performances and experiments: every week at school is full of life." number="07" />
        <div className="mt-12">
          <StudentLifeExplorer activities={ACTIVITIES.map((activity) => ({ ...activity, src: slotPhoto(`act-${activity.name}`) }))} />
        </div>
      </div>
      <p className="site-student-life-motto" aria-label="Discover, participate, achieve and grow">Discover <span>·</span> Participate <span>·</span> Achieve <span>·</span> Grow</p>
    </section>
  );
}

export function News() {
  const [featured, ...stories] = NEWS;
  return (
    <section id="news" className="site-section-news">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="News & achievements" title="Celebrating Every Step Forward" sub="These stories are fictional demonstration content." number="10" />
        {featured ? (
          <div className="site-news-layout mt-12">
            <Reveal className="site-news-feature">
              <PhotoView src={slotPhoto("news-0")} label={featured.title} scene={featured.scene} tone={featured.tone} className="site-news-feature__photo" sizes="(min-width:1024px) 55vw, 100vw" tag={false} />
              <div className="site-news-feature__copy">
                <p className="site-news-meta"><span>{featured.category}</span><time dateTime={featured.date}>{fmt(featured.date)}</time></p>
                <h3>{featured.title}</h3><p>{featured.text}</p>
                <a href="#achievers" className="site-text-link">Meet our student achievers<ArrowRight aria-hidden="true" /></a>
              </div>
            </Reveal>
            <ol className="site-news-list">
              {stories.map((story, index) => (
                <li key={story.title}>
                  <span className="site-news-list__number">0{index + 2}</span>
                  <div><p className="site-news-meta"><span>{story.category}</span><time dateTime={story.date}>{fmt(story.date)}</time></p><h3>{story.title}</h3><p>{story.text}</p></div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function Achievers() {
  const [featured, ...others] = TOPPERS;
  const FeaturedIcon = featured ? sceneIcon(featured.scene) : Trophy;
  return (
    <section id="achievers" className="site-section-achievers">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Student achievers" title="Inspiring Excellence, Celebrating Effort" sub="Names and results below are fictional demonstration data, not real examination results." number="11" />
        <div className="site-achievers-layout mt-12">
          {featured ? (
            <Reveal className="site-achiever-feature">
              <span className="site-achiever-feature__mark">{createElement(FeaturedIcon, { "aria-hidden": true })}</span>
              <span className="site-achiever-feature__score">{featured.score}</span>
              <span className="site-achiever-feature__name">{featured.name}</span>
              <span className="site-achiever-feature__class">{featured.cls} · Sample result</span>
            </Reveal>
          ) : null}
          <ol className="site-achiever-list">
            {others.map((student, index) => (
              <li key={student.name}><span>0{index + 2}</span><strong>{student.name}</strong><span>{student.cls}</span><b>{student.score}</b></li>
            ))}
          </ol>
        </div>
        <ul className="site-achievement-areas mt-10" aria-label="Areas of achievement">{ACHIEVEMENT_AREAS.map((area) => (<li key={area}><Trophy aria-hidden="true" />{area}</li>))}</ul>
      </div>
    </section>
  );
}

export function Parents() {
  return (
    <section id="parents" className="site-section-parents">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Parents' corner" title="Everything Parents Need, in One Place" sub="Every document is a clearly labelled sample." number="13" />
        <ul className="site-parent-resources mt-10">
          {PARENT_LINKS.map((p) => (
            <li key={p.label}><a href={p.href} {...(p.href.endsWith(".pdf") ? { download: true } : {})}>
              <span className="site-parent-resources__icon">{p.href.endsWith(".pdf") ? <FileDown aria-hidden="true" /> : <FileText aria-hidden="true" />}</span>
              <span><strong>{p.label}</strong><small>{p.note}</small></span><ArrowRight className="site-parent-resources__arrow" aria-hidden="true" />
            </a></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Admissions() {
  return (
    <section id="admissions" className="site-section-admissions relative overflow-hidden">
      <div className="site-admissions-arch" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-[84rem] gap-12 px-5 py-20 md:py-28 lg:grid-cols-[1.1fr_0.9fr]">
        <Reveal className="site-admissions-copy">
          <p className="site-eyebrow">Admissions · {SCHOOL.nextSession}</p>
          <h2 className="site-h2 mt-3 text-white">Give Your Child a Strong Start.</h2>
          <p className="site-lead mt-4 text-white/85">Begin your child&apos;s learning journey with a school that values curiosity, confidence, creativity and character.</p>
          <p className="site-admissions-open mt-5">Classes open for enquiry: <strong>Nursery to IX</strong></p>
          <h3 className="site-admissions-label mt-9">Your admission journey</h3>
          <ol className="site-admission-steps mt-4">{ADMISSION_STEPS.map((step, index) => (<li key={step}><span>0{index + 1}</span><p>{step}</p></li>))}</ol>
          <div className="site-age-guide mt-8"><h3>Age criteria · sample guide</h3><table><caption className="sr-only">Age criteria for admission</caption><tbody>{AGE_CRITERIA.map(([grade, age]) => (<tr key={grade}><th scope="row">{grade}</th><td>{age}</td></tr>))}</tbody></table></div>
        </Reveal>
        <Reveal delay={1} className="site-admissions-checklist">
          <p className="site-admissions-label">Prepare for your visit</p>
          <h3>Documents to bring</h3>
          <ul>{DOCUMENTS.map((document) => (<li key={document}><Check aria-hidden="true" />{document}</li>))}</ul>
          <p className="site-admissions-contact">Contact the admission office<br /><strong>{SCHOOL.phone} (Demo)</strong></p>
          <a href="#enquiry" className="site-btn site-btn-arrow">Start an enquiry<ArrowRight aria-hidden="true" /></a>
        </Reveal>
      </div>
    </section>
  );
}

export function Testimonials() {
  return (
    <section className="site-section-testimonials">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Parent voices" title="A Community That Grows Together" sub="Sample testimonials for demonstration. They are fictional, not verified reviews." number="16" />
        <div className="site-testimonials mt-12">
          {TESTIMONIALS.map((testimonial, index) => (
            <Reveal key={testimonial.who} className={`site-testimonial ${index === 0 ? "site-testimonial--featured" : ""}`}>
              <Quote aria-hidden="true" /><blockquote>&ldquo;{testimonial.quote}&rdquo;</blockquote><p>{testimonial.who}</p><span><Users aria-hidden="true" />Demo testimonial</span>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SectionBand({ id, tone = "bg-surface", children }: { id?: string; tone?: string; children: React.ReactNode }) {
  return <section id={id} className={tone}><div className="mx-auto max-w-7xl px-4 py-20">{children}</div></section>;
}


export function Festivals() {
  return (
    <section id="festivals" className="site-section-festivals relative overflow-hidden">
      <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
        <Head eyebrow="Festivals & celebrations" title="Every Festival, Celebrated Together" sub="Our school year is full of colour. Children learn the meaning behind each festival and celebrate with friends from every community." number="09" />
        <div className="mt-12"><FestivalTimeline festivals={FESTIVALS.map((festival) => ({ ...festival, src: slotPhoto(festival.slot) }))} /></div>
        <p className="mt-6 text-xs text-muted">Festival activities and dates are fictional demonstration content.</p>
      </div>
    </section>
  );
}
