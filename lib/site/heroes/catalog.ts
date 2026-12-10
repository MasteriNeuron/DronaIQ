/**
 * The hero design library: 54 compositions for the top of a school's home page. A design is data (how the slider behaves,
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
/** What sits beside the words: highlight icons, stat counters, a tick list, small chips. */
export type HeroExtra = "icons" | "stats" | "list" | "chips";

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
  D(10, "glassmorphism-modern", "Glassmorphism Modern", "experimental", "A frosted glass card over the photo, with stats along its foot.", "stage", "fade", "dark", ["stats"], s("students-campus", "debate", "science-team")),
  D(11, "circular-focus", "Circular Focus", "geometric", "One large round photo ringed by smaller circles.", "grid", "fade", "light", [], s("science-fair", "kids-football", "dance-function", "students-campus"), false, 4),
  D(12, "multi-panel", "Multi Panel Slider", "carousel", "Three slanted panels, one per part of school life.", "grid", "fade", "light", ["chips"], s("library", "kids-football", "dance-function"), false, 3),
  D(13, "vertical-slide", "Vertical Slide", "motion", "Tall numbered panels that move up and down.", "deck", "slide", "dark", [], s("students-campus", "sports-day", "dance-function"), false, 3),
  D(14, "masonry-gallery", "Masonry Gallery", "student-life", "A tick list beside a masonry wall of school photos.", "grid", "fade", "light", ["list"], s("students-campus", "debate", "kids-football", "science-fair", "library", "cultural-fest"), false, 6),
  D(15, "curved-wave", "Curved Wave", "editorial", "Photo held in a sweeping wave with round icons.", "stage", "wipe", "light", ["icons"], s("students-campus", "spell-bee", "holi")),
  D(16, "split-content", "Split Content", "geometric", "Colour panel and photo split by a bright slanted band.", "stage", "slide", "dark", [], s("library", "science-team", "students-campus")),
  D(17, "frame-texture", "Frame & Texture", "heritage", "A tilted, textured photo frame and a handwritten feel.", "stage", "fade", "light", [], s("library", "spell-bee", "debate")),
  D(18, "interactive-category", "Interactive Category", "student-life", "Tap a category and the photo changes to match.", "stage", "fade", "light", ["icons"], s("sports-day", "quiz", "science-fair", "holi")),
  D(19, "glass-card-overlay", "Glass Card Overlay", "experimental", "A wide glass card with numbers over a portrait photo.", "stage", "zoom", "dark", ["stats"], s("debate", "students-campus", "science-team")),
  D(20, "filmstrip", "Filmstrip Carousel", "carousel", "School moments rolling along a film strip.", "deck", "slide", "light", ["chips"], s("library", "kids-football", "dance-function", "science-fair", "debate"), false, 5),
  D(21, "stacked-cards", "Stacked Card Slider", "carousel", "Cards stacked in depth, the front one large.", "deck", "stack", "light", [], s("students-campus", "kids-football", "dance-function", "science-fair"), false, 4),
  D(22, "hexagon-grid", "Hexagon Grid", "geometric", "Photos in a honeycomb with a tick list.", "grid", "fade", "dark", ["list"], s("students-campus", "debate", "science-fair", "kids-football", "dance-function"), false, 5),
  D(23, "circular-wave", "Circular Wave", "motion", "A round photo with a dotted orbit and bold words.", "stage", "rotate", "light", [], s("library", "students-campus", "debate")),
  D(24, "parallax-depth", "Parallax Depth", "cinematic", "Campus in depth with a handwritten headline.", "stage", "curtain", "dark", ["icons"], s("students-campus", "sports-finish", "library")),
  D(25, "heritage-scroll", "Heritage Scroll", "heritage", "An unrolled scroll of values beside the campus.", "stage", "fade", "light", ["list"], s("students-campus", "library", "diwali-lanterns")),
  D(26, "bento-tiles", "Bento Tiles", "experimental", "Colourful category tiles beside a student portrait.", "stage", "fade", "dark", ["icons"], s("debate", "science-team", "quiz")),
  D(27, "watercolor-art", "Watercolor Art", "typography", "Soft watercolour washes behind a confident headline.", "stage", "fade", "light", [], s("students-campus", "spell-bee", "holi")),
  D(28, "floating-icons", "Floating Icons", "student-life", "Students up front with a floating icon bar.", "stage", "fade", "dark", ["icons"], s("students-campus", "debate", "science-team")),
  D(29, "brush-circle", "Brush Circle", "editorial", "Campus in a brushed gold circle.", "stage", "rotate", "light", [], s("library", "students-campus", "science-fair")),
  D(30, "collage-overlay", "Collage Overlay", "student-life", "Overlapping tilted photos of every activity.", "grid", "fade", "light", [], s("science-fair", "kids-football", "dance-function", "students-campus", "sports-day"), false, 5),
  D(31, "video-hero", "Video Hero", "cinematic", "A campus film with a play button.", "stage", "zoom", "dark", [], s("students-campus", "sports-finish", "library")),
  D(32, "book-style", "Book Style", "heritage", "An open book: values on the left page, photos on the right.", "grid", "fade", "light", [], s("students-campus", "science-fair", "kids-football", "dance-function"), false, 4),
  D(33, "stats-banner", "Stats Banner", "cinematic", "A photo banner with a bold numbers bar.", "stage", "zoom", "dark", ["stats"], s("debate", "students-campus", "science-team")),
  D(34, "arch-frame", "Arch Frame", "heritage", "A sandstone arch framing the campus, icons below.", "stage", "fade", "light", ["icons"], s("students-campus", "library", "diwali-rangoli")),
  D(35, "dual-panel", "Dual Panel", "geometric", "Words on colour beside three slanted photo panels.", "grid", "fade", "dark", [], s("science-fair", "kids-football", "dance-function"), false, 3),
  D(36, "hexagon-cluster", "Hexagon Cluster", "geometric", "A cluster of hexagon photos with a tick list.", "grid", "fade", "light", ["list"], s("debate", "library", "science-fair", "kids-football", "students-campus", "dance-function"), false, 6),
  D(37, "gradient-wave", "Gradient Wave", "motion", "A gold wave sweeping under the headline.", "stage", "slide", "dark", [], s("debate", "students-campus", "science-team")),
  D(38, "leaf-shape", "Leaf Shape", "experimental", "Photos in leaf shapes for green campuses.", "grid", "fade", "light", [], s("students-campus", "kids-football", "science-fair"), false, 3),
  D(39, "tech-modern", "Tech Modern", "experimental", "Neon lines and STEM icons for tech-led schools.", "stage", "fade", "dark", ["icons"], s("robotics", "science-team", "quiz")),
  D(40, "artistic-brush", "Artistic Brush", "typography", "A painted brush stroke holding a performance photo.", "stage", "wipe", "light", ["icons"], s("dance-function", "cultural-fest", "holi")),
  D(41, "achievement-showcase", "Achievement Showcase", "typography", "Trophies, results and awards up front.", "stage", "fade", "dark", ["stats"], s("sports-triumph", "spell-bee", "quiz")),
  D(42, "diamond-grid", "Diamond Grid", "geometric", "Diamond tiles for every activity.", "grid", "fade", "light", [], s("kids-football", "debate", "science-fair", "students-campus", "sports-day"), false, 5),
  D(43, "film-reel", "Film Reel", "carousel", "A curving reel of school moments.", "deck", "slide", "dark", [], s("kids-football", "library", "sports-day", "science-fair", "dance-function"), false, 5),
  D(44, "triple-arch", "Triple Arch", "heritage", "Three arches: learn, grow, lead.", "grid", "fade", "light", [], s("library", "students-campus", "kids-football"), false, 3),
  D(45, "motivational-journey", "Motivational Journey", "typography", "A dusk sky and a journey to the summit.", "stage", "zoom", "dark", [], s("sports-finish", "students-campus", "debate")),
  D(46, "cinematic-storytelling", "Cinematic Storytelling", "cinematic", "Golden-hour campus storytelling.", "stage", "zoom", "dark", [], s("students-campus", "sports-day", "library")),
  D(47, "polaroid-collage", "Polaroid Collage", "student-life", "Pinned instant photos of memories and milestones.", "grid", "fade", "light", [], s("science-fair", "kids-football", "dance-function", "students-campus"), false, 4),
  D(48, "stats-with-student", "Stats with Student", "cinematic", "A student portrait beside a stats panel.", "stage", "fade", "dark", ["stats"], s("debate", "spell-bee", "science-team")),
  D(49, "scroll-illustration", "Scroll & Illustration", "heritage", "A parchment scroll of vision beside the campus.", "stage", "fade", "light", [], s("students-campus", "library", "diwali-lanterns")),
  D(50, "glassmorphism-cards", "Glassmorphism Cards", "experimental", "Glass cards fanned over a vivid gradient.", "deck", "stack", "dark", [], s("robotics", "science-team", "library"), false, 3),
  D(51, "split-diagonal", "Split Diagonal", "motion", "A sports moment cut on a sharp diagonal.", "stage", "slide", "dark", [], s("kids-football", "sports-triumph", "football-match")),
  D(52, "circular-hub", "Circular Hub", "experimental", "Campus at the centre, activities around it.", "stage", "rotate", "light", ["icons"], s("students-campus", "library", "science-fair")),
  D(53, "floating-layers", "Floating Layers", "experimental", "Photos floating in tilted layers with a tick list.", "grid", "fade", "light", ["list"], s("science-fair", "debate", "kids-football", "students-campus"), false, 4),
  D(54, "royal-heritage", "Royal Heritage", "heritage", "A royal arch at dusk with gold words.", "stage", "fade", "dark", ["icons"], s("students-campus", "diwali-lanterns", "library")),
];

const BY_ID = new Map(HERO_DESIGNS.map((d) => [d.id, d]));
export const heroDesignById = (id: unknown): HeroDesign | undefined => (typeof id === "string" ? BY_ID.get(id) : undefined);
/** Only built designs can be chosen or rendered; anything else falls back to the layout's own hero. */
export const readyHero = (id: unknown): HeroDesign | undefined => { const d = heroDesignById(id); return d?.ready ? d : undefined; };
export const READY_HEROES = HERO_DESIGNS.filter((d) => d.ready);
