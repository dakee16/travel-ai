"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * The site's motion layer, mounted once in the layout. It owns:
 *  - reveals: [data-reveal] gets .in the first time it enters the viewport
 *  - scroll drift: the hero copy lifts away, the globe hangs back, the chat collage separates
 *  - magnets: [data-magnetic] leans toward the pointer
 *  - the cursor tag: [data-cursor="Plan Lisbon"] shows a small label that follows the pointer
 *
 * Scrolling itself is the browser's own, so it stays on the compositor and
 * never waits for scripts. Scroll-linked drift is written straight to
 * `translate`/`scale` on the few elements that move (no inherited custom
 * properties, so nothing else restyles), once per frame.
 *
 * All of it is off when the reader prefers reduced motion (device setting or
 * Iko's own switch). `html.motion` is the single gate the CSS keys on, so
 * without JavaScript nothing is ever hidden.
 */
const still = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("reduce");

export function Motion() {
  const path = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const sync = () => root.classList.toggle("motion", !still());
    sync();
    const watcher = new MutationObserver(sync);
    watcher.observe(root, { attributes: true, attributeFilter: ["class"] });
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener("change", sync);

    // The cursor tag.
    const tag = document.createElement("div");
    tag.className = "cursor-tag";
    tag.setAttribute("aria-hidden", "true");
    document.body.appendChild(tag);
    const target = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };
    let tagFrame = 0;
    let shown = false;
    function follow() {
      at.x += (target.x - at.x) * 0.22;
      at.y += (target.y - at.y) * 0.22;
      tag.style.transform = `translate(${at.x}px, ${at.y}px)`;
      tagFrame = shown || Math.abs(target.x - at.x) > 0.5 ? requestAnimationFrame(follow) : 0;
    }
    function onPointer(e: PointerEvent) {
      if (e.pointerType !== "mouse" || !root.classList.contains("motion")) return;
      const host = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-cursor]") : null;
      target.x = e.clientX;
      target.y = e.clientY;
      if (host && !e.buttons) {
        if (!shown) {
          at.x = target.x;
          at.y = target.y;
        }
        tag.textContent = host.dataset.cursor ?? "";
        shown = true;
      } else shown = false;
      tag.classList.toggle("on", shown);
      if (!tagFrame) tagFrame = requestAnimationFrame(follow);
    }
    if (fine) window.addEventListener("pointermove", onPointer, { passive: true });

    return () => {
      watcher.disconnect();
      media.removeEventListener("change", sync);
      window.removeEventListener("pointermove", onPointer);
      cancelAnimationFrame(tagFrame);
      tag.remove();
    };
  }, []);

  // Per page: reveals, scroll scrubbing and magnets.
  useEffect(() => {
    const root = document.documentElement;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          seen.unobserve(entry.target);
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -7% 0px" },
    );
    document.querySelectorAll("[data-reveal]").forEach((node) => seen.observe(node));

    // Scroll drift. Reads first, then a handful of transform writes; skipped when nothing changed.
    const copy = document.querySelector<HTMLElement>(".hero-copy");
    const collage = document.querySelector<HTMLElement>(".chat-collage");
    const print = collage?.querySelector<HTMLElement>(".print");
    const chatter = collage?.querySelector<HTMLElement>(".chatter");
    const wide = window.matchMedia("(min-width: 621px)");
    let globe: HTMLElement | null = null;
    let heroAt = -1;
    let collageAt = 2;
    let frame = 0;
    const drift = (node: HTMLElement | null | undefined, translate: string, scale = "") => {
      if (!node) return;
      node.style.translate = translate;
      node.style.scale = scale;
    };
    function measure() {
      frame = 0;
      const on = root.classList.contains("motion");
      const vh = window.innerHeight;
      if (!globe?.isConnected) globe = document.querySelector<HTMLElement>(".globe");
      const hero = on ? Math.min(1, Math.max(0, window.scrollY / (vh * 0.9))) : 0;
      let p = 0;
      if (on && collage && wide.matches) {
        const box = collage.getBoundingClientRect();
        if (box.bottom < -200 || box.top > vh + 200) p = collageAt;
        else p = Math.min(1, Math.max(-1, (vh / 2 - (box.top + box.height / 2)) / (vh / 2 + box.height / 2)));
      }
      if (Math.abs(hero - heroAt) > 0.0005 || (globe && !globe.dataset.drift)) {
        heroAt = hero;
        if (copy) {
          copy.style.translate = hero ? `0 ${(-55 * hero).toFixed(1)}px` : "";
          copy.style.opacity = hero ? Math.max(0, 1 - hero * 1.7).toFixed(3) : "";
        }
        drift(globe, hero ? `0 ${(21 * hero).toFixed(2)}vh` : "", hero ? (1 + hero * 0.05).toFixed(4) : "");
        if (globe) globe.dataset.drift = "1";
      }
      if (Math.abs(p - collageAt) > 0.001) {
        collageAt = p;
        drift(print, p ? `0 ${(-34 * p).toFixed(1)}px` : "");
        drift(chatter, p ? `0 ${(21 * p).toFixed(1)}px` : "");
      }
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);

    const magnets = [...document.querySelectorAll<HTMLElement>("[data-magnetic]")];
    const pull = (e: PointerEvent) => {
      const node = e.currentTarget as HTMLElement;
      if (e.pointerType !== "mouse" || !root.classList.contains("motion")) return;
      const box = node.getBoundingClientRect();
      node.style.setProperty("--mx", (((e.clientX - box.left) / box.width - 0.5) * 13).toFixed(2) + "px");
      node.style.setProperty("--my", (((e.clientY - box.top) / box.height - 0.5) * 8).toFixed(2) + "px");
    };
    const release = (e: PointerEvent) => {
      const node = e.currentTarget as HTMLElement;
      node.style.setProperty("--mx", "0px");
      node.style.setProperty("--my", "0px");
    };
    magnets.forEach((node) => {
      node.addEventListener("pointermove", pull);
      node.addEventListener("pointerleave", release);
    });

    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      magnets.forEach((node) => {
        node.removeEventListener("pointermove", pull);
        node.removeEventListener("pointerleave", release);
      });
    };
  }, [path]);

  return null;
}
