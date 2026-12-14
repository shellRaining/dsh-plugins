/**
 * Running-state spinner (ui-primitives StateDot, `state="ongoing"`). Two
 * shapes exist; both are matched so one build covers every supported host.
 *
 * - DSH 0.2.2-rc.1 to 0.2.3-alpha.3: `<svg data-state="ongoing">`. The CSS
 *   animation `dsh-state-dot-spin` turns its `<g>` and `dsh-state-dot-dash`
 *   breathes the arc circle (stroke-dasharray / stroke-dashoffset). The host
 *   resets every animation in the svg to `startTime = 0` on mount and on each
 *   `animationstart`, so all spinners share one phase.
 * - DSH 0.2.3-alpha.4 and later: `<span data-state="ongoing">` with three
 *   transform animations, `dsh-state-dot-rotate` on the rotor and
 *   `dsh-state-dot-breathe-left` / `-right` on the two half arcs. The host
 *   aligns the phase with a negative `animation-delay`
 *   (`--dsh-state-dot-phase`); when a run starts late it sets
 *   `data-state-dot-restart`, which cancels the three animations and starts
 *   fresh ones on the next frame.
 *
 * CSS Modules hash the keyframe names (0.2.2: `_dsh-state-dot-spin_1i3xo_1`,
 * 0.2.3 and later: `AZ44pG_dsh-state-dot-spin`), so only the source name
 * between the module prefix and suffix is matched. Re-check these on every DSH
 * upgrade; anything that does not match is left to the host.
 */
export const SPINNER = 'svg[data-state="ongoing"], span[data-state="ongoing"]';

const ANIMATION = /(?:^|_)dsh-state-dot-(?:spin|dash|rotate|breathe-left|breathe-right)(?:_|$)/;

export function isSpinnerAnimation(animationName: string): boolean {
  return ANIMATION.test(animationName);
}
