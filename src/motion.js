// User-specified Metro curve: cubic-bezier(1, 0, 0.7, 1).
export const METRO_DURATION = 400;
export function metroEase(x) {
  x = Math.max(0, Math.min(1, x));
  if (x === 0 || x === 1) return x;
  let low = 0, high = 1;
  for (let i = 0; i < 24; i++) {
    const t = (low + high) / 2, u = 1 - t;
    const bx = 3*u*u*t + 2.1*u*t*t + t*t*t;
    if (bx < x) low = t; else high = t;
  }
  const t = (low + high) / 2;
  return 3*(1-t)*t*t + t*t*t;
}
export function animatePanorama(element, target, duration = METRO_DURATION) {
  const end = Math.max(0, Math.min(target, element.scrollWidth - element.clientWidth));
  const start = element.scrollLeft;
  if (Math.abs(end-start) < 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.scrollLeft = end;
    return () => {};
  }
  let id = 0, started;
  function frame(now) {
    if (started === undefined) started = now;
    const progress = Math.min(1, (now-started)/duration);
    element.scrollLeft = start + (end-start)*metroEase(progress);
    if (progress < 1) id = requestAnimationFrame(frame);
    else element.scrollLeft = end;
  }
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}
