"use client";

import Lenis from "lenis";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * The site's motion layer, mounted once in the layout. It owns:
 *  - smooth wheel scrolling (mouse and trackpad only; touch stays native)
 *  - reveals: [data-reveal] gets .in the first time it enters the viewport
 *  - scroll progress: [data-scrub] gets --p (-1 below the viewport, 0 centred, 1 above)
 *  - magnets: [data-magnetic] leans toward the pointer
 *  - the cursor tag: [data-cursor="Drag"] shows a small label that follows the pointer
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
    let lenis: Lenis | null = null;
    let raf = 0;

    const locked = () => root.classList.contains("menu-open") || Boolean(document.querySelector("dialog[open]"));
    function start() {
      if (lenis || !fine || still()) return;
      lenis = new Lenis({ lerp: 0.115, wheelMultiplier: 1, anchors: true, prevent: locked });
      const tick = (time: number) => {
        lenis?.raf(time);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    function stop() {
      cancelAnimationFrame(raf);
      lenis?.destroy();
      lenis = null;
    }
    function sync() {
      const off = still();
      root.classList.toggle("motion", !off);
      if (off) stop();
      else start();
    }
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
      stop();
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
    const reveals = document.querySelectorAll("[data-reveal]");
    reveals.forEach((node) => seen.observe(node));

    const scrubbed = [...document.querySelectorAll<HTMLElement>("[data-scrub]")];
    const hero = document.querySelector<HTMLElement>(".hero");
    let frame = 0;
    function measure() {
      frame = 0;
      if (!root.classList.contains("motion")) return;
      const vh = window.innerHeight;
      if (hero) hero.style.setProperty("--hero", Math.min(1, Math.max(0, window.scrollY / (vh * 0.9))).toFixed(4));
      for (const node of scrubbed) {
        const box = node.getBoundingClientRect();
        if (box.bottom < -vh * 0.3 || box.top > vh * 1.3) continue;
        const p = (vh / 2 - (box.top + box.height / 2)) / (vh / 2 + box.height / 2);
        node.style.setProperty("--p", Math.min(1, Math.max(-1, p)).toFixed(4));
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
