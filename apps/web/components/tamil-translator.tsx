"use client";
import { useEffect, type RefObject } from "react";
import { translateStaffTextToTamil } from "@/lib/tamil-i18n";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA", "SVG"]);
const ATTRS = ["placeholder", "title", "aria-label"] as const;

type TextRecord = { en: string; ta: string };
type AttrRecord = Partial<Record<(typeof ATTRS)[number], TextRecord>>;

function shouldSkipElement(el: Element | null): boolean {
  let curr: Element | null = el;
  while (curr) {
    if (SKIP_TAGS.has(curr.tagName)) return true;
    if (curr.getAttribute("data-no-translate") === "true") return true;
    curr = curr.parentElement;
  }
  return false;
}

export function TamilTranslator({
  enabled,
  rootRef,
}: {
  enabled: boolean;
  rootRef: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const textMap = new WeakMap<Text, TextRecord>();
    const attrMap = new WeakMap<Element, AttrRecord>();
    let mutating = false;
    let rafId: number | null = null;

    const applyTextNode = (node: Text) => {
      if (shouldSkipElement(node.parentElement)) return;
      const current = node.nodeValue ?? "";
      if (!current.trim()) return;

      const existing = textMap.get(node);
      if (enabled) {
        if (existing && current === existing.ta) return;
        const en = existing && current === existing.en ? existing.en : current;
        const ta = translateStaffTextToTamil(en);
        textMap.set(node, { en, ta });
        if (ta !== current) {
          node.nodeValue = ta;
        }
      } else if (existing && current === existing.ta && existing.en !== current) {
        node.nodeValue = existing.en;
      }
    };

    const applyAttributes = (el: Element) => {
      if (shouldSkipElement(el)) return;
      let record = attrMap.get(el);
      for (const attr of ATTRS) {
        const current = el.getAttribute(attr);
        if (!current || !current.trim()) continue;
        const entry = record?.[attr];
        if (enabled) {
          if (entry && current === entry.ta) continue;
          const en = entry && current === entry.en ? entry.en : current;
          const ta = translateStaffTextToTamil(en);
          if (!record) {
            record = {};
            attrMap.set(el, record);
          }
          record[attr] = { en, ta };
          if (ta !== current) {
            el.setAttribute(attr, ta);
          }
        } else if (entry && current === entry.ta && entry.en !== current) {
          el.setAttribute(attr, entry.en);
        }
      }
    };

    const scanSubtree = (target: Node) => {
      mutating = true;
      try {
        if (target.nodeType === Node.TEXT_NODE) {
          applyTextNode(target as Text);
          return;
        }
        if (target.nodeType !== Node.ELEMENT_NODE) return;
        const rootEl = target as Element;
        if (shouldSkipElement(rootEl)) return;
        applyAttributes(rootEl);

        const elWalker = document.createTreeWalker(rootEl, NodeFilter.SHOW_ELEMENT);
        let elNode = elWalker.nextNode();
        while (elNode) {
          applyAttributes(elNode as Element);
          elNode = elWalker.nextNode();
        }

        const textWalker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
        let textNode = textWalker.nextNode();
        while (textNode) {
          applyTextNode(textNode as Text);
          textNode = textWalker.nextNode();
        }
      } finally {
        mutating = false;
      }
    };

    scanSubtree(root);

    const pending = new Set<Node>();
    const flush = () => {
      rafId = null;
      const nodes = Array.from(pending);
      pending.clear();
      for (const node of nodes) {
        if (node.isConnected) scanSubtree(node);
      }
    };

    const observer = new MutationObserver(mutations => {
      if (mutating) return;
      for (const mutation of mutations) {
        if (mutation.type === "characterData") {
          pending.add(mutation.target);
        } else if (mutation.type === "attributes") {
          pending.add(mutation.target);
        } else if (mutation.type === "childList") {
          mutation.addedNodes.forEach(n => pending.add(n));
        }
      }
      if (pending.size > 0 && rafId === null) {
        rafId = requestAnimationFrame(flush);
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS],
    });

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (enabled) {
        // Restore English text when disabling or unmounting
        mutating = true;
        try {
          const elWalker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
          let elNode: Node | null = root;
          while (elNode) {
            const record = attrMap.get(elNode as Element);
            if (record) {
              for (const attr of ATTRS) {
                const entry = record[attr];
                if (entry && (elNode as Element).getAttribute(attr) === entry.ta) {
                  (elNode as Element).setAttribute(attr, entry.en);
                }
              }
            }
            elNode = elWalker.nextNode();
          }
          const textWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let textNode = textWalker.nextNode();
          while (textNode) {
            const entry = textMap.get(textNode as Text);
            if (entry && textNode.nodeValue === entry.ta) {
              textNode.nodeValue = entry.en;
            }
            textNode = textWalker.nextNode();
          }
        } finally {
          mutating = false;
        }
      }
    };
  }, [enabled, rootRef]);

  return null;
}
