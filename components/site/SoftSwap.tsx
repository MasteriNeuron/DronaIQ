"use client";
import { useEffect } from "react";
import { sectionIdOf, softKey, withParam } from "@/lib/site/softSwap";

/**
 * Switches a section's tab or filter without reloading the page. It listens for clicks on links and submits of forms
 * marked data-soft="<key>", fetches the current address with that one value changed, takes the section with the
 * matching id from it, and puts it in place of the one on the page. The address bar is updated (replaceState), the scroll position
 * and focus stay where they were. If anything goes wrong it falls back to the normal page load.
 */
export function SoftSwap() {
  useEffect(() => installSoftSwap(), []);
  return null;
}

/** Adds the listeners; returns the function that removes them. Exported so it can be tested on a real page. */
export function installSoftSwap(): () => void {
    let seq = 0;
    const swap = async (url: URL, id: string, focusKey: string | null) => {
      const live = document.getElementById(id);
      if (!live) return false;
      const mine = ++seq;
      live.setAttribute("aria-busy", "true");
      live.classList.add("dq-swapping");
      try {
        const res = await fetch(url.href, { credentials: "same-origin", headers: { accept: "text/html" } });
        if (!res.ok) throw new Error(String(res.status));
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        const fresh = doc.getElementById(id);
        if (!fresh) throw new Error("section missing");
        if (mine !== seq) return true; // a later click won; leave it to that one
        const node = document.importNode(fresh, true);
        live.replaceWith(node);
        history.replaceState(history.state, "", `${url.pathname}${url.search}#${id}`);
        const again = focusKey ? node.querySelector<HTMLElement>(focusKey) : null;
        again?.focus({ preventScroll: true });
        return true;
      } catch {
        // A full page load on purpose: the colours sit in a nonce'd <style>, which a client-side navigation would break.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (mine === seq) location.assign(`${url.href.split("#")[0]}#${id}`);
        return true;
      }
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-soft]");
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      const id = sectionIdOf(href), key = softKey(a.dataset.soft);
      const link = new URL(a.href, location.href);
      if (!id || !key || link.origin !== location.origin || link.pathname !== location.pathname || !document.getElementById(id)) return;
      e.preventDefault();
      void swap(withParam(location.href, key, link.searchParams.get(key)), id, `a[data-soft][href="${CSS.escape(href)}"]`);
    };

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (!form?.matches?.("form[data-soft]") || (form.method || "get").toLowerCase() !== "get") return;
      const id = sectionIdOf(form.getAttribute("action") ?? ""), key = softKey(form.dataset.soft);
      if (!id || !key || !document.getElementById(id)) return;
      const by = e.submitter as HTMLButtonElement | null;
      const value = new FormData(form, by ?? undefined).get(key);
      e.preventDefault();
      const focus = by?.name ? `button[name="${CSS.escape(by.name)}"][value="${CSS.escape(by.value)}"]` : null;
      void swap(withParam(location.href, key, typeof value === "string" ? value : null), id, focus);
    };

    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => { document.removeEventListener("click", onClick); document.removeEventListener("submit", onSubmit); };
}
