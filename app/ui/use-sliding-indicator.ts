import { useLayoutEffect, useState } from "react";

// Measures the container's `.active` child and hands its box to CSS as --ind-x/y/w/h, so one marker element can glide
// to it with a transform (liquid-motion.css). The first placement does not animate: data-ind-ready is set a frame later.
export function useSlidingIndicator<T extends HTMLElement>(activeKey: unknown) {
  // Navigation can mount after session restoration without changing the active tab.
  const [box, setBox] = useState<T | null>(null);
  useLayoutEffect(() => {
    if (!box) return;
    const active = box.querySelector<HTMLElement>(":scope > .active");
    const place = () => {
      if (!active || !active.offsetWidth || !active.offsetHeight) {
        box.removeAttribute("data-ind-on");
        return;
      }
      box.style.setProperty("--ind-x", `${active.offsetLeft}px`);
      box.style.setProperty("--ind-y", `${active.offsetTop}px`);
      box.style.setProperty("--ind-w", `${active.offsetWidth}px`);
      box.style.setProperty("--ind-h", `${active.offsetHeight}px`);
      box.setAttribute("data-ind-on", "");
    };
    place();
    const frame = requestAnimationFrame(() => box.setAttribute("data-ind-ready", ""));
    const resized = new ResizeObserver(place);
    resized.observe(box);
    box.querySelectorAll(":scope > button").forEach((button) => resized.observe(button));
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [box, activeKey]);
  return setBox;
}
