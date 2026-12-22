/**
 * The hero design library: 33 compositions for the top of a school's home page. A design is data (how the slider behaves,
 * where the words sit, which extras it shows); its look lives in public/site-heroes/<id>.css, loaded only on sites that use
 * it. Colours and type come from the school's palette and layout, so any hero pairs with any palette.
 *
 * Pure data and helpers: imported by server components, the slider and the design gallery alike.
 */

export type HeroCategory =
  | "cinematic" | "editorial" | "carousel" | "geometric" | "motion" | "student-life" | "typography" | "heritage" | "experimental";

export const HERO_CATEGORIES: readonly { id: HeroCategory; name: string }[] = [
  { id: "cinematic", name: "Cinematic & fullscreen" },
  { id: "editorial", name: "Editorial & premium" },
  { id: "carousel", name: "Photo carousels" },
  { id: "geometric", name: "Geometric & asymmetric" },
  { id: "motion", name: "Motion & transitions" },
  { id: "student-life", name: "Student life" },
  { id: "typography", name: "Typography-led" },
  { id: "heritage", name: "Indian heritage" },
  { id: "experimental", name: "Contemporary & experimental" },
];

/** stage: one photo at a time. deck: several visible, the active one in front. grid: photos rotate through fixed tiles. */
export type SlideMode = "stage" | "deck" | "grid";
export type Transition = "fade" | "zoom" | "slide" | "wipe" | "curtain" | "coverflow" | "stack" | "rotate";
/**
 * What sits with the words, all filled from the school's highlights (up to four) or stats:
 * icons (a row under the hero), stats (numbers in the words column), list (ticks), chips (a short line), cards (icon cards in
 * the words column), tabs (icon buttons that switch the photo), orbit (labels around the photo).
 */
export type HeroExtra = "icons" | "stats" | "list" | "chips" | "cards" | "tabs" | "orbit";

export interface HeroDesign {
  id: string;
  n: number;
  name: string;
  category: HeroCategory;
  blurb: string;
  mode: SlideMode;
  transition: Transition;
  /** Dark designs put light words over a darkened photo; light ones keep the page background. */
  tone: "dark" | "light";
  extras: readonly HeroExtra[];
  /** Tiles shown at once in grid and deck modes. */
  visible?: number;
  /** Sample photos for the demo school (public/photos/school), in order, so no two designs open on the same picture. */
  samples: readonly string[];
  /** Built and tested. Designs not yet ready are listed in the gallery as coming soon and cannot be chosen. */
  ready: boolean;
}

const s = (...names: string[]) => names.map((n) => `/photos/school/${n}.webp`);

const D = (
  n: number, id: string, name: string, category: HeroCategory, blurb: string,
  mode: SlideMode, transition: Transition, tone: "dark" | "light", extras: HeroExtra[], samples: string[], ready = false, visible?: number,
): HeroDesign => ({ n, id, name, category, blurb, mode, transition, tone, extras, samples, ready, ...(visible ? { visible } : {}) });

export const HERO_DESIGNS: readonly HeroDesign[] = [
  D(1, "cinematic-fullscreen", "Cinematic Fullscreen", "cinematic", "Edge-to-edge photos with a slow zoom and the headline over a soft shade.", "stage", "zoom", "dark", ["chips"], s("students-campus", "sports-triumph", "dance-function", "science-team", "library"), true),
  D(2, "heritage-editorial", "Heritage Editorial", "heritage", "Ivory page, classic serif and your campus inside a carved arch.", "stage", "fade", "light", [], s("library", "students-campus", "debate", "science-fair"), true),
  D(3, "bento-grid", "Bento Grid", "geometric", "Bold stacked words beside four photo tiles that change places.", "grid", "fade", "light", [], s("science-team", "kids-football", "quiz", "dance-function", "robotics", "art-competition"), true, 4),
  D(4, "coverflow-3d", "3D Coverflow", "carousel", "Photos fan out in depth; the one in front is the story of the moment.", "deck", "coverflow", "dark", [], s("art-competition", "kids-football", "library", "science-fair", "dance-function", "sports-day"), true, 5),
  D(5, "diagonal-split", "Diagonal Split", "geometric", "A strong colour panel cut on the diagonal, with a bright accent stripe.", "stage", "slide", "dark", ["chips"], s("science-team", "students-campus", "debate", "sports-triumph"), true),
  D(6, "magazine-style", "Magazine Style", "editorial", "Large serif headline and a photo with a painted brush edge.", "stage", "wipe", "light", ["chips"], s("dance-function", "holi", "art-competition", "cultural-fest"), true),
  D(7, "student-life", "Student Life", "student-life", "Deep colour, students up front and four round icons for life at school.", "stage", "fade", "dark", ["icons"], s("sports-day", "kids-football", "holi", "quiz"), true),
  D(8, "gurukul-traditional", "Gurukul Traditional", "heritage", "Parchment warmth, a tree-of-learning emblem and a cusped temple arch.", "stage", "fade", "light", ["chips"], s("library", "spell-bee", "diwali-rangoli", "ganesh"), true),
  D(9, "parallax-layered", "Parallax Layered", "cinematic", "Campus photo in depth as the page scrolls, with a frosted facility strip.", "stage", "curtain", "dark", ["icons"], s("students-campus", "science-fair", "library", "sports-finish"), true),
  D(10, "glassmorphism-modern", "Glassmorphism Modern", "experimental", "A frosted glass card over the photo, with your numbers along its foot.", "stage", "fade", "dark", ["stats"], s("students-campus", "debate", "science-team"), true),
  D(11, "circular-focus", "Circular Focus", "geometric", "One large round photo ringed by smaller circles.", "grid", "fade", "light", [], s("science-fair", "kids-football", "dance-function", "students-campus"), true, 4),
  D(12, "multi-panel", "Multi Panel", "carousel", "Three slanted panels, one for each part of school life.", "grid", "fade", "light", [], s("library", "kids-football", "dance-function", "science-team"), true, 3),
  D(13, "vertical-slide", "Vertical Slide", "motion", "Tall numbered panels that rise into place.", "grid", "slide", "dark", [], s("debate", "sports-day", "cultural-fest", "robotics"), true, 3),
  D(14, "masonry-gallery", "Masonry Gallery", "student-life", "A tick list beside a masonry wall of school photos.", "grid", "fade", "light", ["list"], s("students-campus", "debate", "kids-football", "science-fair", "library", "cultural-fest"), true, 6),
  D(15, "curved-wave", "Curved Wave", "editorial", "The photo held in a sweeping wave, with icon cards under the words.", "stage", "wipe", "light", ["cards"], s("students-campus", "spell-bee", "holi"), true),
  D(16, "split-content", "Split Content", "geometric", "A colour panel and the campus, split by a bright slanted band.", "stage", "slide", "dark", ["chips"], s("library", "science-team", "sports-triumph"), true),
  D(17, "frame-texture", "Frame & Texture", "heritage", "A tilted, deckle-edged photo frame on warm paper.", "stage", "fade", "light", [], s("spell-bee", "library", "debate"), true),
  D(18, "interactive-category", "Interactive Category", "student-life", "Tap a category and the photo changes to match.", "stage", "fade", "light", ["tabs"], s("robotics", "library", "sports-day", "quiz"), true),
  D(19, "filmstrip", "Filmstrip", "carousel", "School moments rolling along a film strip.", "deck", "slide", "light", ["chips"], s("library", "kids-football", "dance-function", "science-fair", "debate"), true, 5),
  D(20, "stacked-cards", "Stacked Cards", "carousel", "Photo cards stacked in depth, the front one large.", "deck", "stack", "light", [], s("students-campus", "kids-football", "dance-function", "science-fair"), true, 4),
  D(21, "hexagon-grid", "Hexagon Grid", "geometric", "Photos in a honeycomb beside a tick list.", "grid", "fade", "dark", ["list"], s("students-campus", "debate", "science-fair", "kids-football", "dance-function"), true, 5),
  D(22, "heritage-scroll", "Heritage Scroll", "heritage", "Your values on an unrolled scroll beside the campus.", "stage", "fade", "light", ["list"], s("students-campus", "library", "diwali-lanterns"), true),
  D(23, "bento-tiles", "Bento Tiles", "experimental", "Bright category tiles over a student portrait.", "stage", "fade", "dark", ["cards"], s("debate", "science-team", "quiz"), true),
  D(24, "book-style", "Book Style", "heritage", "An open book: the words on the left page, photos on the right.", "grid", "fade", "light", [], s("students-campus", "science-fair", "kids-football", "dance-function"), true, 3),
  D(25, "stats-banner", "Stats Banner", "cinematic", "A photo banner with a bold bar of numbers.", "stage", "zoom", "dark", ["stats"], s("debate", "students-campus", "science-team"), true),
  D(26, "arch-frame", "Arch Frame", "heritage", "A sandstone arch framing the words, the campus all around.", "stage", "fade", "light", ["cards"], s("students-campus", "library", "diwali-rangoli"), true),
  D(27, "leaf-shape", "Leaf Shape", "experimental", "Photos in leaf shapes, for green campuses.", "grid", "fade", "light", [], s("students-campus", "kids-football", "science-fair", "sports-day"), true, 3),
  D(28, "tech-modern", "Tech Modern", "experimental", "Neon lines and STEM cards for tech-led schools.", "stage", "fade", "dark", ["cards"], s("robotics", "science-team", "quiz"), true),
  D(29, "achievement-showcase", "Achievement Showcase", "typography", "Your proudest moment in a spotlight, results beside it.", "stage", "fade", "dark", ["stats"], s("sports-triumph", "spell-bee", "quiz"), true),
  D(30, "diamond-grid", "Diamond Grid", "geometric", "Diamond tiles for every activity.", "grid", "fade", "light", [], s("kids-football", "debate", "science-fair", "students-campus", "sports-day"), true, 5),
  D(31, "triple-arch", "Triple Arch", "heritage", "Three carved arches over your campus and its people.", "grid", "fade", "light", [], s("library", "students-campus", "kids-football", "dance-function"), true, 3),
  D(32, "polaroid-collage", "Polaroid Collage", "student-life", "Pinned instant photos of memories and milestones.", "grid", "fade", "light", [], s("science-fair", "kids-football", "dance-function", "students-campus"), true, 4),
  D(33, "circular-hub", "Circular Hub", "experimental", "The campus at the centre, school life around it.", "stage", "fade", "light", ["orbit"], s("students-campus", "library", "science-fair"), true),
];

const BY_ID = new Map(HERO_DESIGNS.map((d) => [d.id, d]));
export const heroDesignById = (id: unknown): HeroDesign | undefined => (typeof id === "string" ? BY_ID.get(id) : undefined);
/** Only built designs can be chosen or rendered; anything else falls back to the layout's own hero. */
export const readyHero = (id: unknown): HeroDesign | undefined => { const d = heroDesignById(id); return d?.ready ? d : undefined; };
export const READY_HEROES = HERO_DESIGNS.filter((d) => d.ready);
