"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { PhotoView } from "./PhotoView";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

type Activity = { name: string; scene: Scene; tone: Tone; src: string | null };

export function StudentLifeExplorer({ activities }: { activities: Activity[] }) {
  const [selected, setSelected] = useState(0);
  const active = activities[selected] ?? activities[0];
  if (!active) return null;

  return (
    <div className="student-life-explorer">
      <div className="student-life-explorer__choices" role="group" aria-label="Explore student activities">
        {activities.map((activity, index) => (
          <button
            type="button"
            key={activity.name}
            aria-pressed={selected === index}
            aria-controls="student-life-feature"
            onClick={() => setSelected(index)}
            onMouseEnter={() => setSelected(index)}
            onFocus={() => setSelected(index)}
            className="student-life-explorer__choice"
          >
            <span className="student-life-explorer__choice-number">0{index + 1}</span>
            <span>{activity.name}</span>
            <ArrowRight aria-hidden="true" />
          </button>
        ))}
      </div>
      <figure id="student-life-feature" className="student-life-explorer__feature" aria-live="polite">
        <PhotoView key={active.name} src={active.src} label={active.name} scene={active.scene} tone={active.tone} className="student-life-explorer__photo" sizes="(min-width:1024px) 55vw, 100vw" tag={false} />
        <figcaption>
          <span>Student life · 0{selected + 1}</span>
          <h3>{active.name}</h3>
          <p>Discover, participate, achieve and grow through a full school life beyond the classroom.</p>
        </figcaption>
      </figure>
    </div>
  );
}
