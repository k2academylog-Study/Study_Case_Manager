"use client";
import { useEffect } from "react";

let activeLockCount = 0;
let savedScrollY = 0;
let savedHtmlOverflow = "";
let savedHtmlScrollBehavior = "";
let savedBodyPosition = "";
let savedBodyTop = "";
let savedBodyLeft = "";
let savedBodyRight = "";
let savedBodyWidth = "";
let savedBodyOverflow = "";

function acquireScrollLock() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    savedHtmlOverflow = html.style.overflow;
    savedHtmlScrollBehavior = html.style.scrollBehavior;
    savedBodyPosition = body.style.position;
    savedBodyTop = body.style.top;
    savedBodyLeft = body.style.left;
    savedBodyRight = body.style.right;
    savedBodyWidth = body.style.width;
    savedBodyOverflow = body.style.overflow;

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${savedScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
  }
  activeLockCount += 1;
}

function releaseScrollLock() {
  if (typeof window === "undefined" || typeof document === "undefined" || activeLockCount === 0) return;
  activeLockCount -= 1;
  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;
    html.style.scrollBehavior = "auto";
    html.style.overflow = savedHtmlOverflow;
    body.style.position = savedBodyPosition;
    body.style.top = savedBodyTop;
    body.style.left = savedBodyLeft;
    body.style.right = savedBodyRight;
    body.style.width = savedBodyWidth;
    body.style.overflow = savedBodyOverflow;
    window.scrollTo(0, savedScrollY);
    requestAnimationFrame(() => {
      html.style.scrollBehavior = savedHtmlScrollBehavior;
    });
  }
}

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [active]);
}
