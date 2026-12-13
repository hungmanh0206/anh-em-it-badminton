"use client";

import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";

// Motion for the AI's words and the rows that open to show them. Styles: app/motion.css (classes start "reveal-").

/** The AI's text written out word by word (each word fades and settles in), as if it were being typed now.
 *  With `animate` false the text shows at once. A new text plays again; the whole run stays under about 2 s. */
export function RevealText({ text, animate = true }: { text: string; animate?: boolean }) {
  if (!animate) return <>{text}</>;
  const parts = text.split(/(\s+)/);
  const words = parts.filter((part) => part && !/^\s+$/.test(part)).length;
  const step = Math.max(8, Math.min(42, 1800 / Math.max(1, words)));
  let n = 0;
  return <span key={text} className="reveal-text" style={{ "--reveal-step": `${step.toFixed(1)}ms` } as CSSProperties}>
    {parts.map((part, i) => (!part || /^\s+$/.test(part) ? part : <span key={i} style={{ "--i": n++ } as CSSProperties}>{part}</span>))}
  </span>;
}

const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

// While any block is opening or closing, <html> carries "is-reflowing": the blocks that slide along below it get their
// own compositor layers (app/motion.css), so moving them each frame is a cheap shift instead of a full repaint.
let reflowing = 0;
const startReflow = () => { if (reflowing++ === 0) document.documentElement.classList.add("is-reflowing"); };
const endReflow = () => { if (--reflowing === 0) document.documentElement.classList.remove("is-reflowing"); };
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Opening and closing a block smoothly: its height (and margins) grow from nothing or shrink to it, and while it is open
 *  a change in its content's height (details that load after it opened) eases too. `mounted` stays true until the close
 *  has played, so render the block while it is; attach `ref` to the block itself. */
export function useCollapse<T extends HTMLElement>(open: boolean) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const ref = useRef<T>(null);
  const shown = useRef(open);
  const running = useRef<Animation | null>(null);
  const natural = useRef(0);

  // Plays one height animation; when it ends and the content has grown or shrunk meanwhile, eases on to the new height.
  const play = (el: T, frames: Keyframe[], options: KeyframeAnimationOptions, to: number | null, done?: () => void) => {
    running.current?.cancel();
    el.style.overflow = "hidden";
    const animation = el.animate(frames, options);
    running.current = animation;
    startReflow();
    let ended = false;
    const end = () => { if (!ended) { ended = true; endReflow(); } };
    animation.oncancel = end;
    animation.onfinish = () => {
      end();
      running.current = null;
      el.style.overflow = "";
      const height = el.offsetHeight;
      natural.current = height;
      if (to !== null && shown.current && Math.abs(height - to) > 1) play(el, [{ height: `${to}px` }, { height: `${height}px` }], { duration: 240, easing: EASE_OUT }, height);
      done?.();
    };
  };

  useLayoutEffect(() => {
    if (shown.current === open) return;
    shown.current = open;
    const el = ref.current;
    if (!el) return;
    const still = reducedMotion();
    const style = getComputedStyle(el);
    const height = running.current ? natural.current || el.scrollHeight : el.offsetHeight;
    const full = { height: `${height}px`, marginTop: style.marginTop, marginBottom: style.marginBottom, opacity: 1 };
    const none = { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0 };
    if (open) play(el, [none, full], { duration: still ? 0 : 300, easing: EASE_OUT }, height);
    else play(el, [{ ...full, height: `${el.offsetHeight}px` }, none], { duration: still ? 0 : 220, easing: "cubic-bezier(0.4, 0, 1, 1)" }, null, () => setMounted(false));
    // play() is recreated each render but only uses refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  // While open: the content's height changing (facts and the AI's words arriving) eases instead of jumping.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!mounted || !el || typeof ResizeObserver === "undefined") return;
    natural.current = el.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (running.current || !shown.current) return;
      const from = natural.current;
      const to = el.offsetHeight;
      natural.current = to;
      if (Math.abs(to - from) > 1 && !reducedMotion()) play(el, [{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: EASE_OUT }, to);
    });
    observer.observe(el);
    return () => { observer.disconnect(); running.current?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  return { mounted, ref };
}
