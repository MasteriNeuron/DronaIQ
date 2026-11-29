import Image from "next/image";
import { createElement } from "react";
import { Backpack, BookOpen, Bus, Cpu, FlaskConical, GraduationCap, HeartPulse, Library, Monitor, Music, Palette, PartyPopper, School, Sprout, Trophy, Users, type LucideIcon } from "lucide-react";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

const ICON: Record<Scene, LucideIcon> = {
  campus: School, class: GraduationCap, library: Library, lab: FlaskConical, computer: Cpu, sports: Trophy, art: Palette, music: Music, assembly: Users,
  bus: Bus, medical: HeartPulse, event: PartyPopper, prize: Trophy, dance: Music, reading: BookOpen, smart: Monitor, garden: Sprout,
};
export const sceneIcon = (s: Scene) => ICON[s] ?? Backpack;

/** A photograph when one exists for the slot, otherwise a themed illustration. Client-safe (no filesystem access). */
export function PhotoView({ src, label, scene, tone, className = "", priority, sizes = "(min-width:1024px) 50vw, 100vw", tag = true }: {
  src: string | null; label: string; scene: Scene; tone: Tone; className?: string; priority?: boolean; sizes?: string; tag?: boolean;
}) {
  return (
    <div role="img" aria-label={label} className={`site-photo site-photo-${tone} relative isolate overflow-hidden ${className}`}>
      {src ? (
        <Image src={src} alt="" fill priority={priority} quality={92} sizes={sizes} className="object-cover" />
      ) : (
        <>
          <span className="site-photo-sun" aria-hidden />
          <span className="site-photo-hill site-photo-hill-1" aria-hidden />
          <span className="site-photo-hill site-photo-hill-2" aria-hidden />
          {createElement(sceneIcon(scene), { className: "site-photo-icon", "aria-hidden": true })}
          {tag ? <span className="site-photo-tag">Demo image</span> : null}
        </>
      )}
    </div>
  );
}
