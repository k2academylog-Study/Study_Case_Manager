"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion, useScroll, useSpring } from "framer-motion";

export function MotionEffects() {
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("is-visible"); observer.unobserve(entry.target);
      }
    }, { threshold: 0.08, rootMargin: "0px 0px -25px 0px" });
    const elements = document.querySelectorAll("main .section-heading, main .intro-grid, main .principles > div, main .intro-principle, main .about-value-card, main .programme, main .editorial-copy, main .editorial-photo, main .journey-grid > div, main .learning-journey-step, main .story-row, main .gallery-tile, main .result-panel, main .subject-spotlight, main .section > h2");
    elements.forEach((element, index) => {
      if (element.getBoundingClientRect().top > window.innerHeight * 0.92) {
        element.classList.add("reveal-item");
        (element as HTMLElement).style.setProperty("--reveal-delay", `${(index % 3) * 65}ms`);
        observer.observe(element);
      }
    });
    return () => { observer.disconnect(); elements.forEach(element => element.classList.remove("reveal-item", "is-visible")); };
  }, [pathname]);
  return reduced ? null : <motion.div aria-hidden="true" className="reading-progress" style={{ scaleX: progress }} />;
}
