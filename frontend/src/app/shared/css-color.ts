/**
 * Resolves a CSS colour (including `var(--…)` theme tokens and `light-dark()`) to a concrete colour a canvas can use.
 *
 * Canvas charts cannot use CSS variables, so they resolve theme colours when they draw. An element that is not attached
 * to the page (for example a chart inside a tab that is being switched back in) has no computed style, which used to
 * hand the canvas an unusable `var(--…)` string — and the canvas then paints black. This resolves on the element when
 * it is attached, otherwise on the page root (where the theme is applied), and reports failure as `null` so callers
 * never cache a bad value.
 */
export function resolveCssColor(el: HTMLElement | null | undefined, value: string): string | null {
  if (!value.includes('var(') && !value.includes('light-dark(') && !value.includes('color-mix(')) return value;
  const probeOn = (target: HTMLElement): string | null => {
    if (!target.isConnected) return null;
    const previous = target.style.getPropertyValue('outline-color');
    target.style.setProperty('outline-color', value);
    const resolved = getComputedStyle(target).outlineColor;
    if (previous) target.style.setProperty('outline-color', previous);
    else target.style.removeProperty('outline-color');
    return resolved && !resolved.includes('var(') ? resolved : null;
  };
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return null;
  return (el ? probeOn(el) : null) ?? probeOn(document.documentElement);
}

/** Neutral colour used only if a theme colour cannot be resolved at all, so a chart is never drawn black. */
export const FALLBACK_CHART_COLOR = '#8a94a6';
