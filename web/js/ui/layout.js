// Which of the two layouts to draw: phone under 700px wide, laptop otherwise (iPads too).
export const PHONE_MAX = 699;

export const isPhoneWidth = (width) => width < PHONE_MAX + 1;

export const isPhone = () => isPhoneWidth(globalThis.innerWidth);

export const crossedLayout = (prevWidth, nextWidth) => isPhoneWidth(prevWidth) !== isPhoneWidth(nextWidth);

const SETTLE_MS = 150;

// Calls fn once a resize (or a turned iPad) has settled on the other layout.
export function onLayoutChange(fn) {
  let width = window.innerWidth;
  let timer = null;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const crossed = crossedLayout(width, window.innerWidth);
      width = window.innerWidth;
      if (crossed) fn();
    }, SETTLE_MS);
  });
}
