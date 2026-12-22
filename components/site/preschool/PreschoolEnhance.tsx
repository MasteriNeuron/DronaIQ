"use client";

import { useEffect } from "react";

/**
 * Small behaviours of the pre-school designs, added after the page renders: enquiry forms post to the school's
 * admissions inbox, and the designs with a shrinking header shrink it on scroll.
 */
/**
 * The class sent with an enquiry: the class name alone. Design dropdowns show "Nursery (3 years by 31 March)", but the
 * admissions inbox takes a class name of up to 20 characters, so the age note is dropped.
 */
export function enquiryClass(raw: string | undefined): string {
  const name = (raw ?? "").replace(/\s*\(.*$/, "").trim().slice(0, 20).trim();
  return name || "Pre-school";
}

export function PreschoolEnhance({ slug, demo }: { slug: string | null; demo: boolean }) {
  useEffect(() => {
    const forms = Array.from(document.querySelectorAll<HTMLFormElement>("form[data-pz-enquiry]"));
    const onSubmit = async (e: SubmitEvent) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const status = form.querySelector<HTMLElement>(".pz-status");
      const say = (msg: string) => { if (status) status.textContent = msg; };
      if (demo || !slug) return say("This is a sample site, so the enquiry was not sent.");
      const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
      const body = {
        studentName: (data.studentName ?? "").trim(), guardianName: (data.guardianName ?? "").trim(), phone: (data.phone ?? "").trim(),
        targetClass: enquiryClass(data.targetClass), ...(data.message?.trim() ? { message: data.message.trim() } : {}),
        ...(data.email?.trim() ? { email: data.email.trim() } : {}), website: data.website ?? "",
      };
      const button = form.querySelector<HTMLButtonElement>("button[type=submit]");
      if (button) button.disabled = true;
      say("Sending…");
      try {
        const res = await fetch(`/api/public/${encodeURIComponent(slug)}/enquiry`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const json = (await res.json().catch(() => ({}))) as { message?: string };
        say(res.ok ? json.message ?? "Thank you. The school will call you soon." : json.message ?? "Please check the names and the 10-digit mobile number.");
        if (res.ok) form.reset();
      } catch {
        say("We could not send this right now. Please call the school.");
      } finally {
        if (button) button.disabled = false;
      }
    };
    forms.forEach((f) => f.addEventListener("submit", onSubmit));

    const cap = document.querySelector<HTMLElement>(".pz .cap");
    const onScroll = () => cap?.classList.toggle("sm", window.scrollY > 60);
    if (cap) window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      forms.forEach((f) => f.removeEventListener("submit", onSubmit));
      if (cap) window.removeEventListener("scroll", onScroll);
    };
  }, [slug, demo]);
  return null;
}
