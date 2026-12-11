import { useEffect, useState, type RefObject } from 'react';

export type ToolbarDensity = 'wide' | 'medium' | 'compact';

export function classifyToolbarDensity(
  width: number,
  thresholds: { mediumBelow?: number; compactBelow?: number } = {}
): ToolbarDensity {
  const mediumBelow = thresholds.mediumBelow ?? 840;
  const compactBelow = thresholds.compactBelow ?? 620;
  if (width > 0 && width < compactBelow) {
    return 'compact';
  }
  if (width > 0 && width < mediumBelow) {
    return 'medium';
  }
  return 'wide';
}

/**
 * Tracks the rendered inline pixel width of a toolbar/pane container via ResizeObserver
 * (plus window resize fallback) without applying CSS `contain: layout`, keeping fixed/absolute
 * popovers and CodeMirror autocomplete tooltips unaffected.
 */
export function useElementWidth(
  ref: RefObject<HTMLElement | null>,
  fallbackWidth = 1024,
  reobserveKey?: unknown
): number {
  const [width, setWidth] = useState<number>(() => {
    if (typeof window !== 'undefined' && window.innerWidth > 0) {
      return window.innerWidth;
    }
    return fallbackWidth;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = (): void => {
      // clientWidth subtracts any vertical scrollbar width so overflow math stays exact
      const nextW = el.clientWidth || el.getBoundingClientRect().width;
      if (nextW > 0) {
        setWidth((prev) => (Math.abs(prev - nextW) >= 1 ? Math.round(nextW) : prev));
      }
    };

    measure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        const nextW =
          el.clientWidth || entry?.contentRect?.width || el.getBoundingClientRect().width;
        if (nextW > 0) {
          setWidth((prev) => (Math.abs(prev - nextW) >= 1 ? Math.round(nextW) : prev));
        }
      });
      ro.observe(el);
    }

    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref, reobserveKey]);

  return width;
}
