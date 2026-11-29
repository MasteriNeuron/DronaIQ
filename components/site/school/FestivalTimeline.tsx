"use client";

import { useState } from "react";
import { PhotoView } from "./PhotoView";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

type Festival = { name: string; when: string; state: "done" | "soon"; text: string; scene: Scene; tone: Tone; src: string | null };
const SCHOOL_YEAR_MONTHS = ["August", "September", "October", "November", "December", "January", "February", "March", "April", "May", "June", "July"];

export function FestivalTimeline({ festivals }: { festivals: Festival[] }) {
  const orderedFestivals = [...festivals].sort((a, b) => SCHOOL_YEAR_MONTHS.indexOf(a.when) - SCHOOL_YEAR_MONTHS.indexOf(b.when));
  const firstUpcoming = orderedFestivals.findIndex((festival) => festival.state === "soon");
  const [selected, setSelected] = useState(firstUpcoming < 0 ? 0 : firstUpcoming);
  const active = orderedFestivals[selected] ?? orderedFestivals[0];
  if (!active) return null;

  return (
    <div className="festival-timeline">
      <ol className="festival-timeline__events">
        {orderedFestivals.map((festival, index) => (
          <li key={festival.name}>
            <button type="button" aria-pressed={selected === index} aria-controls="festival-feature" onClick={() => setSelected(index)} className="festival-timeline__event">
              <span className="festival-timeline__marker" aria-hidden="true" />
              <span className="festival-timeline__month">{festival.when}</span>
              <span className="festival-timeline__name">{festival.name}</span>
            </button>
          </li>
        ))}
      </ol>
      <figure id="festival-feature" className="festival-timeline__feature" aria-live="polite">
        <PhotoView key={active.name} src={active.src} label={active.name} scene={active.scene} tone={active.tone} className="festival-timeline__photo" sizes="(min-width:1024px) 48vw, 100vw" tag={false} />
        <figcaption>
          <span className="festival-timeline__caption-label">{active.state === "soon" ? "Coming up" : "Celebrated"} · {active.when}</span>
          <h3>{active.name}</h3>
          <p>{active.text}</p>
        </figcaption>
      </figure>
    </div>
  );
}
