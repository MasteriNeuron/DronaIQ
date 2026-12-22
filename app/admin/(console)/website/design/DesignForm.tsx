"use client";
import { useState } from "react";
import { ActionForm } from "@/components/admin/ActionForm";
import { LookPicker } from "@/components/onboarding/LookPicker";
import { NO_SECTIONS, SectionPicker, type SectionChoices } from "@/components/onboarding/SectionPicker";
import { saveSiteDesignAction } from "./actions";

/** The admin console's website design page: the same choices as sign-up step 2, saved for the school straight away. */
export function DesignForm({ initial }: { initial: { layout: string; palette: string } & Partial<SectionChoices> }) {
  const [look, setLook] = useState({ layout: initial.layout, palette: initial.palette });
  const [sec, setSec] = useState<SectionChoices>({ ...NO_SECTIONS, ...Object.fromEntries(Object.entries(initial).filter(([k]) => k in NO_SECTIONS)) } as SectionChoices);
  return (
    <ActionForm action={saveSiteDesignAction} submitLabel="Save website design" resetOnSuccess={false}>
      <input type="hidden" name="layout" value={look.layout} />
      <input type="hidden" name="palette" value={look.palette} />
      {(Object.keys(sec) as (keyof SectionChoices)[]).map((k) => <input key={k} type="hidden" name={k} value={sec[k]} />)}
      <LookPicker layout={look.layout} palette={look.palette} district="" state="" onChange={setLook} />
      <SectionPicker value={sec} layout={look.layout} palette={look.palette} onChange={setSec} onPalette={(palette) => setLook((l) => ({ ...l, palette }))} />
    </ActionForm>
  );
}
