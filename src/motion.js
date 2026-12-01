// User-specified Metro curve: cubic-bezier(1, 0, 0.7, 1).
export const METRO_DURATION = 620;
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
// Animate the typography and scroll offset on one clock. Interrupted transitions
// begin at their current rendered values rather than snapping to the old endpoint.
export function animatePanorama(element, active, duration = 620) {
  const buttons = Array.from(element.querySelectorAll('.panorama-item'));
  const initial = buttons.map(button => {
    const n = Number.parseFloat(button.style.getPropertyValue('--nav-progress'));
    return Number.isFinite(n) ? n : (button === active ? 1 : 0);
  });
  const goal = buttons.map(button => button === active ? 1 : 0);
  const offset = () => active.offsetLeft - (Number.parseFloat(getComputedStyle(element).paddingLeft)||0);
  const startScroll = element.scrollLeft;
  const relative = startScroll - offset();
  let id = 0, started;
  function apply(progress) {
    buttons.forEach((button,i)=>button.style.setProperty('--nav-progress',String(initial[i]+(goal[i]-initial[i])*progress)));
    const end = Math.max(0, element.scrollWidth-element.clientWidth);
    element.scrollLeft = Math.max(0, Math.min(end,offset()+relative*(1-progress)));
  }
  if(!duration||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    apply(1);return ()=>{};
  }
  function frame(now){
    if(started===undefined)started=now;
    const t=Math.min(1,(now-started)/duration);
    apply(metroEase(t));
    if(t<1)id=requestAnimationFrame(frame);
  }
  id=requestAnimationFrame(frame);
  return ()=>cancelAnimationFrame(id);
}
