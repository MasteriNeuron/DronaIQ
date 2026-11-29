"use client";

import { useState } from "react";
import { BookOpen, GraduationCap, Shapes, Sprout, type LucideIcon } from "lucide-react";

type Stage = { name: string; classes: string; text: string };

const STAGE_ICONS: LucideIcon[] = [Sprout, BookOpen, Shapes, GraduationCap];

export function AcademicJourney({ stages }: { stages: Stage[] }) {
  const [selected, setSelected] = useState(0);
  const active = stages[selected] ?? stages[0];
  if (!active) return null;

  return (
    <div className="academic-journey">
      <svg className="academic-journey__curve" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M125 60 C220 8 280 112 375 60 S530 8 625 60 S780 112 875 60" />
      </svg>
      <ol className="academic-journey__steps">
        {stages.map((stage, index) => {
          const Icon = STAGE_ICONS[index % STAGE_ICONS.length]!;
          return (
            <li key={stage.name}>
              <button
                type="button"
                aria-pressed={selected === index}
                aria-controls="academic-stage-detail"
                onMouseEnter={() => setSelected(index)}
                onFocus={() => setSelected(index)}
                onClick={() => setSelected(index)}
                className="academic-journey__step"
              >
                <span className="academic-journey__node"><Icon aria-hidden="true" /></span>
                <span className="academic-journey__index">0{index + 1}</span>
                <span className="academic-journey__name">{stage.name}</span>
                <span className="academic-journey__classes">{stage.classes}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div id="academic-stage-detail" className="academic-journey__detail" aria-live="polite" aria-atomic="true">
        <span className="academic-journey__detail-index">0{selected + 1}</span>
        <div>
          <p className="academic-journey__detail-label">{active.classes}</p>
          <h3>{active.name}</h3>
          <p>{active.text}</p>
        </div>
      </div>
    </div>
  );
}
