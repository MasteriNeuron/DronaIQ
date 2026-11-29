"use client";

import { useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { PhotoView } from "./PhotoView";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

type CampusItem = { name: string; text: string; scene: Scene; tone: Tone; src: string | null };

export function CampusExplorer({ items }: { items: CampusItem[] }) {
  const [selected, setSelected] = useState(0);
  const active = items[selected] ?? items[0];
  if (!active) return null;

  return (
    <div className="campus-explorer">
      <figure id="campus-explorer-feature" className="campus-explorer__feature" aria-live="polite">
        <PhotoView key={active.name} src={active.src} label={active.name} scene={active.scene} tone={active.tone} className="campus-explorer__photo" sizes="(min-width:1024px) 60vw, 100vw" tag={false} />
        <figcaption className="campus-explorer__caption">
          <span className="campus-explorer__caption-index">Campus explorer · 0{selected + 1}</span>
          <h3>{active.name}</h3>
          <p>{active.text}</p>
        </figcaption>
        <span className="campus-explorer__corner" aria-hidden="true"><span /><span /></span>
      </figure>
      <div className="campus-explorer__list" role="group" aria-label="Explore campus facilities">
        {items.map((item, index) => (
          <button
            type="button"
            key={item.name}
            aria-pressed={selected === index}
            aria-controls="campus-explorer-feature"
            onClick={() => setSelected(index)}
            onMouseEnter={() => setSelected(index)}
            onFocus={() => setSelected(index)}
            className="campus-explorer__option"
          >
            <span className="campus-explorer__option-number">0{index + 1}</span>
            <span className="campus-explorer__option-name">{item.name}</span>
            {selected === index ? <Check className="campus-explorer__option-check" aria-hidden="true" /> : <ArrowUpRight className="campus-explorer__option-arrow" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
