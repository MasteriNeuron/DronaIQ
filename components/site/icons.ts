import { BookOpen, Bus, Cpu, FlaskConical, Leaf, MonitorSmartphone, Music, Palette, ShieldCheck, Sparkles, Stethoscope, Trophy, Users, type LucideIcon } from "lucide-react";

/** A fitting icon for a highlight or facility, picked from its words. */
const ICONS: [RegExp, LucideIcon][] = [
  [/lab|science|tinker|stem/i, FlaskConical], [/robot|coding|computer|\bai\b|tech/i, Cpu], [/librar|book|read/i, BookOpen],
  [/sport|house|league|athlet|cricket|football|yoga|play/i, Trophy], [/smart|digital|class/i, MonitorSmartphone], [/bus|transport/i, Bus],
  [/safe|cctv|secur/i, ShieldCheck], [/medic|health|nurse|infirm/i, Stethoscope], [/music|danc/i, Music], [/art|craft|paint/i, Palette],
  [/green|eco|garden|nature/i, Leaf], [/teacher|faculty|mentor|ratio/i, Users],
];

export const iconFor = (text: string): LucideIcon => ICONS.find(([re]) => re.test(text))?.[1] ?? Sparkles;
