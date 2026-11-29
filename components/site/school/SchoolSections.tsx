import Image from "next/image";
import { ArrowRight, BookOpen, Check, FileDown, FileText, Heart, Quote, ShieldCheck, Sparkles, Star, Trophy, Users, type LucideIcon } from "lucide-react";
import {
  ACHIEVEMENT_AREAS, ACTIVITIES, FESTIVALS, ADMISSION_STEPS, AGE_CRITERIA, DOCUMENTS, FACILITIES, HIGHLIGHTS, NEWS, PARENT_LINKS, SCHOOL, SLIDES, STAGES, TESTIMONIALS, TOPPERS,
} from "@/lib/site/school/aarohan";
import { slotPhoto } from "@/lib/site/school/photos";
import { PhotoView, sceneIcon } from "./PhotoView";
import { HeroSlider } from "./HeroSlider";
import { Reveal } from "@/components/marketing/Reveal";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export function Head({ eyebrow, title, sub, light, center }: { eyebrow: string; title: string; sub?: string; light?: boolean; center?: boolean }) {
  return (
    <Reveal className={center ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}>
      <p className={`site-eyebrow ${center ? "justify-center" : ""}`}>{eyebrow}</p>
      <h2 className={`site-h2 mt-3 ${light ? "text-white" : "text-primary"}`}>{title}</h2>
      {sub ? <p className={`site-lead mt-4 ${light ? "text-white/80" : "text-muted"}`}>{sub}</p> : null}
    </Reveal>
  );
}

export function SchoolHero() {
  const slides = SLIDES.map((s) => ({ ...s, src: slotPhoto(s.key) }));
  const icons: LucideIcon[] = [BookOpen, Heart, Sparkles];
  return (
    <section id="top" className="site-tex-ruled relative overflow-hidden">
      <span className="site-orb -right-24 top-0 h-[28rem] w-[28rem]" aria-hidden />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 lg:grid-cols-[1.05fr_0.95fr] lg:py-20">
        <div>
          <p className="site-eyebrow">{SCHOOL.name} · {SCHOOL.city.split(",")[0]}</p>
          <h1 className="site-display mt-5 text-primary">A Place Where Young Minds Discover Their <span className="text-accent">Potential.</span></h1>
          <p className="site-lead mt-6 max-w-xl text-fg/80">At {SCHOOL.name}, we nurture curiosity, encourage creativity and build the confidence children need to become thoughtful, capable and responsible individuals.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#about" className="site-btn">Explore Our School<ArrowRight className="h-4 w-4" /></a>
            <a href="#admissions" className="site-btn-ghost">Admissions {SCHOOL.nextSession}</a>
          </div>
          <ul className="mt-10 grid gap-3 sm:grid-cols-3">
            {HIGHLIGHTS.map((h, i) => { const I = icons[i]!; return (
              <li key={h} className="site-card flex items-center gap-3 p-3.5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-tint text-primary"><I className="h-5 w-5 text-accent" /></span><span className="text-sm font-bold text-primary">{h}</span></li>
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
    <section id="about" className="relative overflow-hidden bg-surface">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 lg:grid-cols-[1fr_1.05fr] lg:items-center">
        <Reveal className="relative">
          <PhotoView src={slotPhoto("intro")} label="A year of school life: festivals, sports, performances and learning" scene="campus" tone="a" className="aspect-[4/3] rounded-[2rem] shadow-2xl" sizes="(min-width:1024px) 60vw, 100vw" />
          <div className="site-card absolute -bottom-6 right-4 max-w-[15rem] p-4 sm:-right-4"><p className="dq-sanskrit text-xl text-primary">{SCHOOL.mottoSa}</p><p className="mt-1 text-xs italic text-muted">{SCHOOL.mottoEn}</p></div>
        </Reveal>
        <Reveal delay={1}>
          <p className="site-eyebrow">Our school</p>
          <h2 className="site-h2 mt-3 text-primary">Welcome to {SCHOOL.name}</h2>
          <p className="site-lead mt-5 text-fg/85">Every child carries a world of possibilities. At {SCHOOL.name}, we provide an environment where curiosity is encouraged, individuality is respected and learning becomes a meaningful journey.</p>
          <p className="site-lead mt-4 text-fg/85">Our approach combines strong academic foundations with sports, creativity, values and opportunities for exploration. We believe that education should prepare children not only for examinations but also for life.</p>
          <a href="#academics" className="site-btn mt-7">Read More<ArrowRight className="h-4 w-4" /></a>
          <dl className="mt-8 grid grid-cols-2 gap-4 text-sm">
            <div className="rounded-xl border border-line p-4"><dt className="font-bold text-secondary">Vision</dt><dd className="mt-1 text-muted">To inspire confident, curious learners who lead with kindness.</dd></div>
            <div className="rounded-xl border border-line p-4"><dt className="font-bold text-secondary">Mission</dt><dd className="mt-1 text-muted">{SCHOOL.philosophy}</dd></div>
          </dl>
        </Reveal>
      </div>
      <ul className="mx-auto grid max-w-7xl gap-5 px-4 pb-20 md:grid-cols-3">
        {cards.map(({ icon: I, t, d }, i) => (
          <Reveal as="li" key={t} delay={((i % 3) + 1) as 1 | 2 | 3} className="site-card flex gap-4 p-6"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary text-on-primary"><I className="h-6 w-6 text-accent" /></span><span><span className="block text-lg font-bold text-primary">{t}</span><span className="mt-1 block text-sm text-muted">{d}</span></span></Reveal>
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
    <section id="messages" className="site-tex-dots">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Leadership" title="Messages from Our Leadership" center />
        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          {m.map((x, i) => (
            <Reveal key={x.who.name} delay={((i % 2) + 1) as 1 | 2} className="site-card relative flex flex-col gap-6 p-7 sm:flex-row sm:p-8">
              <Portrait name={x.who.name} tone={x.tone} src={slotPhoto(x.who === SCHOOL.principal ? "principal" : "chairman")} />
              <div><Quote className="h-8 w-8 text-accent" /><p className="mt-2 text-[17px] leading-relaxed">{x.text}</p>
                <p className="mt-5 font-bold text-primary">{x.who.name}</p><p className="text-sm text-muted">{x.who.title}</p>
                <a href="#messages" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-accent">Read Full Message<ArrowRight className="h-4 w-4" /></a></div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Academics() {
  return (
    <section id="academics" className="bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Academic programmes" title="Learning at Every Stage" sub="A CBSE-style academic framework, presented here for demonstration purposes." />
        <ol className="mt-12 grid gap-5 lg:grid-cols-4">
          {STAGES.map((s, i) => (
            <Reveal as="li" key={s.name} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className={`site-card overflow-hidden ${["lg:mt-12", "lg:mt-8", "lg:mt-4", ""][i]}`}>
              <PhotoView src={slotPhoto(`stage-${i}`)} label={s.name} scene={s.scene} tone={s.tone} className="aspect-[4/3] w-full" sizes="(min-width:1024px) 40vw, 100vw" />
              <div className="p-5"><p className="text-xs font-bold uppercase tracking-wide text-accent">{s.classes}</p><h3 className="mt-1 text-lg font-bold text-primary">{s.name}</h3><p className="mt-2 text-sm text-muted">{s.text}</p></div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Facilities() {
  return (
    <section id="facilities" className="site-tex-grid">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Facilities" title="Spaces Built for Learning" sub="Everything below is illustrative demo content. No dimensions, equipment counts or certifications are implied." />
        <ul className="mt-12 grid auto-rows-[13rem] gap-4 md:grid-cols-4">
          {FACILITIES.map((f) => (
            <Reveal as="li" key={f.key} className={`group relative overflow-hidden rounded-3xl shadow-lg ${f.span}`}>
              <PhotoView src={slotPhoto(f.key)} label={f.name} scene={f.scene} tone={f.tone} className="h-full w-full transition-transform duration-700 group-hover:scale-105" sizes="(min-width:1024px) 50vw, 100vw" />
              <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-5 text-white"><h3 className="text-lg font-bold">{f.name}</h3><p className="text-sm text-white/85">{f.text}</p></div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function StudentLife() {
  const words = ["Discover", "Participate", "Achieve", "Grow"];
  return (
    <section id="student-life" className="site-tex-navy relative overflow-hidden">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Student life" title="Learning Goes Beyond the Classroom" light sub="Assemblies, matches, performances and experiments: every week at school is full of life." />
        <ul className="mt-12 grid auto-rows-[11rem] gap-4 md:grid-cols-4">
          {ACTIVITIES.map((a) => (
            <Reveal as="li" key={a.name} className={`group relative overflow-hidden rounded-3xl ${a.span}`}>
              <PhotoView src={slotPhoto(`act-${a.name}`)} label={a.name} scene={a.scene} tone={a.tone} className="h-full w-full transition-transform duration-700 group-hover:scale-105" sizes="(min-width:1024px) 50vw, 100vw" tag={false} />
              <span className="absolute bottom-3 left-3 z-10 rounded-full bg-black/55 px-3.5 py-1.5 text-sm font-bold text-white backdrop-blur">{a.name}</span>
            </Reveal>
          ))}
        </ul>
      </div>
      <div className="overflow-hidden border-y border-white/15 bg-black/20 py-5" aria-label="Discover. Participate. Achieve. Grow.">
        <div className="site-strip">{[...words, ...words, ...words, ...words].map((w, i) => (<span key={i} aria-hidden={i >= 4} className="flex items-center gap-12 text-3xl font-extrabold uppercase tracking-wide text-white/90 md:text-5xl">{w}<Star className="h-6 w-6 text-accent" /></span>))}</div>
      </div>
    </section>
  );
}

export function News() {
  return (
    <section id="news" className="bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="News & achievements" title="Celebrating Every Step Forward" sub="These stories are fictional demonstration content." />
        <ul className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {NEWS.map((n, i) => (
            <Reveal as="li" key={n.title} delay={((i % 3) + 1) as 1 | 2 | 3} className={`site-card overflow-hidden ${i === 0 ? "lg:col-span-2 lg:grid lg:grid-cols-2" : ""}`}>
              <PhotoView src={slotPhoto(`news-${i}`)} label={n.title} scene={n.scene} tone={n.tone} className={`w-full ${i === 0 ? "aspect-[4/3] lg:aspect-auto lg:h-full" : "aspect-[16/10]"}`} sizes="(min-width:1024px) 50vw, 100vw" />
              <div className="p-6"><div className="flex items-center gap-3 text-xs"><span className="rounded-full bg-secondary px-2.5 py-0.5 font-bold text-on-secondary">{n.category}</span><span className="text-muted">{fmt(n.date)}</span></div>
                <h3 className={`mt-3 font-bold leading-snug text-primary ${i === 0 ? "text-2xl" : "text-lg"}`}>{n.title}</h3><p className="mt-2 text-sm text-muted">{n.text}</p>
                <a href="#news" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-accent">Read More<ArrowRight className="h-4 w-4" /></a></div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Achievers() {
  return (
    <section id="achievers" className="site-tex-dots">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Student achievers" title="Inspiring Excellence, Celebrating Effort" center sub="Names and results below are fictional demonstration data, not real examination results." />
        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {TOPPERS.map((t, i) => { const I = sceneIcon(t.scene); return (
            <Reveal as="li" key={t.name} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className="site-card relative overflow-hidden p-6 text-center">
              <span className="site-doodle" aria-hidden />
              <span className="relative mx-auto grid h-20 w-20 place-items-center rounded-full bg-primary text-on-primary ring-4 ring-accent/60"><I className="h-9 w-9 text-accent" /></span>
              <p className="relative mt-4 text-4xl font-extrabold text-secondary">{t.score}</p><p className="relative mt-1 font-bold text-primary">{t.name}</p><p className="relative text-sm text-muted">{t.cls}</p>
            </Reveal>
          ); })}
        </ul>
        <ul className="mt-8 flex flex-wrap justify-center gap-2.5" aria-label="Areas of achievement">{ACHIEVEMENT_AREAS.map((a) => (<li key={a} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold text-primary"><Trophy className="h-4 w-4 text-accent" />{a}</li>))}</ul>
      </div>
    </section>
  );
}

export function Parents() {
  return (
    <section id="parents" className="bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Parents' corner" title="Everything Parents Need, in One Place" sub="Every document is a clearly labelled sample." />
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PARENT_LINKS.map((p) => (
            <li key={p.label}><a href={p.href} {...(p.href.endsWith(".pdf") ? { download: true } : {})} className="site-card group flex items-center gap-4 p-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-tint text-primary">{p.href.endsWith(".pdf") ? <FileDown className="h-5 w-5" /> : <FileText className="h-5 w-5" />}</span><span className="min-w-0 flex-1"><span className="block font-semibold text-primary">{p.label}</span><span className="text-xs text-muted">{p.note}</span></span><ArrowRight className="h-4 w-4 text-accent transition-transform group-hover:translate-x-1" /></a></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Admissions() {
  return (
    <section id="admissions" className="site-tex-navy relative overflow-hidden">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <Reveal>
          <p className="site-eyebrow">Admissions {SCHOOL.nextSession}</p>
          <h2 className="site-h2 mt-3 text-white">Give Your Child a Strong Start.</h2>
          <p className="site-lead mt-4 text-white/85">Begin your child&apos;s learning journey with a school that values curiosity, confidence, creativity and character.</p>
          <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-semibold">Classes open for enquiry: Nursery to IX</p>
          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            <div><h3 className="text-sm font-bold uppercase tracking-wide text-accent">Admission process</h3><ol className="mt-3 space-y-2.5 text-sm">{ADMISSION_STEPS.map((s, i) => (<li key={s} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-on-accent">{i + 1}</span><span className="text-white/90">{s}</span></li>))}</ol></div>
            <div><h3 className="text-sm font-bold uppercase tracking-wide text-accent">Documents required</h3><ul className="mt-3 space-y-2 text-sm">{DOCUMENTS.map((d) => (<li key={d} className="flex gap-2 text-white/90"><Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{d}</li>))}</ul></div>
          </div>
          <div className="mt-8 overflow-hidden rounded-2xl border border-white/20 text-sm"><table className="w-full"><caption className="sr-only">Age criteria (demo)</caption><tbody>{AGE_CRITERIA.map(([c, a]) => (<tr key={c} className="border-b border-white/10 last:border-0"><th scope="row" className="px-4 py-2.5 text-left font-semibold">{c}</th><td className="px-4 py-2.5 text-white/85">{a}</td></tr>))}</tbody></table></div>
          <p className="mt-4 text-sm text-white/80">Contact the admission office: {SCHOOL.phone} (Demo)</p>
        </Reveal>
      </div>
    </section>
  );
}

export function Testimonials() {
  return (
    <section className="bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Parent voices" title="A Community That Grows Together" center sub="Sample testimonials for demonstration. They are fictional, not verified reviews." />
        <ul className="mt-12 grid gap-6 md:grid-cols-3">
          {TESTIMONIALS.map((t, i) => (
            <Reveal as="li" key={t.who} delay={((i % 3) + 1) as 1 | 2 | 3} className="site-note p-7"><Quote className="h-8 w-8 text-accent" /><p className="mt-3 text-[17px] leading-relaxed">&ldquo;{t.quote}&rdquo;</p><p className="mt-5 text-sm font-bold text-primary">{t.who}</p><p className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted"><Users className="h-3.5 w-3.5" />Demo testimonial</p></Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function SectionBand({ id, tone = "bg-surface", children }: { id?: string; tone?: string; children: React.ReactNode }) {
  return <section id={id} className={tone}><div className="mx-auto max-w-7xl px-4 py-20">{children}</div></section>;
}


export function Festivals() {
  return (
    <section id="festivals" className="site-tex-dots relative overflow-hidden">
      <div className="mx-auto max-w-7xl px-4 py-20">
        <Head eyebrow="Festivals & celebrations" title="Every Festival, Celebrated Together" sub="Our school year is full of colour. Children learn the meaning behind each festival and celebrate with friends from every community." />
        <ul className="mt-12 grid auto-rows-[12rem] gap-4 md:grid-cols-4">
          {FESTIVALS.map((f) => (
            <Reveal as="li" key={f.slot} className={`group relative overflow-hidden rounded-3xl shadow-lg ${f.span}`}>
              <PhotoView src={slotPhoto(f.slot)} label={f.name} scene={f.scene} tone={f.tone} className="h-full w-full transition-transform duration-700 group-hover:scale-105" sizes="(min-width:1024px) 50vw, 100vw" tag={false} />
              <span className={`absolute left-3 top-3 z-10 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide ${f.state === "soon" ? "bg-accent text-on-accent" : "bg-black/55 text-white backdrop-blur"}`}>{f.state === "soon" ? `Coming up · ${f.when}` : `Celebrated · ${f.when}`}</span>
              <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-4 text-white"><h3 className="text-lg font-bold">{f.name}</h3><p className="text-sm text-white/85">{f.text}</p></div>
            </Reveal>
          ))}
        </ul>
        <p className="mt-6 text-xs text-muted">Festival activities and dates are fictional demonstration content.</p>
      </div>
    </section>
  );
}
