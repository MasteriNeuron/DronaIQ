import Image from "next/image";
import { Eye, Quote, Target } from "lucide-react";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { siteImageUrl } from "@/lib/site/mediaUrl";
import type { BlockEnv } from "../types";

const initial = (name: string) => name.replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").charAt(0);

export function PrincipalBlock({ c, env }: { c: BlockContent<"principal_desk">; env: BlockEnv }) {
  const img = siteImageUrl(env.tenantId, c.portraitKey);
  const hi = env.lang === "hi";
  return (
    <section id="principal" className="site-principal" aria-labelledby="principal-h">
      <div className="site-principal-grid">
        <figure className="site-portrait">
          <div className="site-portrait-frame">
            {img ? <Image src={img} alt={c.name} fill sizes="(min-width:768px) 340px, 80vw" className="site-portrait-img" loading="lazy" />
              : <div aria-hidden className="site-portrait-initial">{initial(c.name)}</div>}
          </div>
          <figcaption><b>{c.name}</b><span>{tr(c.title, env.lang)}</span></figcaption>
        </figure>
        <div className="site-principal-copy">
          <p className="site-kicker">{hi ? "प्रधानाचार्य का संदेश" : "From the Principal's Desk"}</p>
          <h2 id="principal-h" className="sr-only">{hi ? "प्रधानाचार्य का संदेश" : "From the Principal's Desk"}</h2>
          <blockquote className="site-quote"><Quote aria-hidden className="site-quote-mark" /><p>{tr(c.message, env.lang)}</p></blockquote>
          {c.credentials.length > 0 && <ul className="site-tags">{c.credentials.map((x, i) => <li key={i}>{tr(x, env.lang)}</li>)}</ul>}
          {(c.vision || c.mission) && (
            <dl className="site-vm">
              {c.vision && <div><dt><Eye aria-hidden />{hi ? "दृष्टि" : "Vision"}</dt><dd>{tr(c.vision, env.lang)}</dd></div>}
              {c.mission && <div><dt><Target aria-hidden />{hi ? "ध्येय" : "Mission"}</dt><dd>{tr(c.mission, env.lang)}</dd></div>}
            </dl>
          )}
          {c.leadership.length > 0 && (
            <ul className="site-leaders" aria-label={hi ? "नेतृत्व" : "Leadership"}>
              {c.leadership.map((l, i) => (
                <li key={i}><span aria-hidden className="site-leader-dot">{initial(l.name)}</span><span><b>{l.name}</b><small>{tr(l.role, env.lang)}{l.bio ? `, ${tr(l.bio, env.lang)}` : ""}</small></span></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
