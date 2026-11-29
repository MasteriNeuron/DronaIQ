import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Real photographs are optional and drop-in: put `<key>.webp|jpg|png` in `public/photos/school/` and the matching
 * slot on the demo site shows it automatically. Until then the slot renders a themed illustration, never a stock photo.
 */
export function photoSrc(key: string): string | null {
  for (const ext of ["webp", "jpg", "jpeg", "png"]) {
    if (existsSync(join(process.cwd(), "public", "photos", "school", `${key}.${ext}`))) return `/photos/school/${key}.${ext}`;
  }
  return null;
}

/** Which supplied photograph fills which slot. A file named after the slot itself always wins, so any slot can be overridden. */
const SLOT_PHOTO: Record<string, string> = {
  "hero-campus": "students-campus", "hero-classroom": "classroom", "hero-sports": "sports-finish", "hero-dance": "dance-function",
  intro: "festival-collage", principal: "principal-chaudhary", chairman: "chairman",
  "stage-0": "rakhi", "stage-1": "diwali-lanterns", "stage-2": "robotics", "stage-3": "debate",
  "fac-smart": "classroom", "fac-science": "science-fair", "fac-computer": "robotics", "fac-sports": "football-match", "fac-art": "art-competition", "fac-library": "library", "fac-transport": "school-bus", "fac-medical": "medical-room",
  "act-Morning Assembly": "students-campus", "act-Sports & Athletics": "sports-triumph", "act-Dance & Music": "dance-function", "act-Art & Creativity": "art-competition",
  "act-Science & Innovation": "science-team", "act-Literary Activities": "spell-bee",
  "ev-2026-12-05": "classroom", "ev-2026-12-12": "sports-finish", "ev-2026-12-18": "science-team", "ev-2026-12-22": "festival-collage", "ev-2027-02-10": "dance-function",
  "news-0": "quiz", "news-1": "art-competition", "news-2": "football-match", "news-3": "science-team", "news-4": "spell-bee", "news-5": "debate",
  "fest-diwali": "diwali-rangoli", "fest-holi": "holi", "fest-eid": "eid", "fest-dussehra": "dussehra", "fest-ganesh": "ganesh", "fest-janmashtami": "janmashtami", "fest-rakhi": "rakhi", "fest-christmas": "festival-collage",
  "ev-2027-03-10": "eid", "ev-2027-03-22": "holi", 
  g30: "library", g31: "school-bus", g32: "medical-room",
  g1: "students-campus", g3: "classroom", g4: "robotics", g5: "quiz", g6: "spell-bee", g7: "art-competition", g8: "dance-function", g9: "festival-collage", g10: "cultural-fest",
  g11: "sports-finish", g12: "sports-triumph", g13: "football-match", g15: "sports-day", g16: "science-team", g17: "science-fair",
};
export const slotPhoto = (slot: string): string | null => photoSrc(slot) ?? (SLOT_PHOTO[slot] ? photoSrc(SLOT_PHOTO[slot]!) : null);
