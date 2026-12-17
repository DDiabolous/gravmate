import { floatingShells } from './composer-elements.ts';

export const FLOATING_COMPOSER_PRESENCE_SELECTOR = '[data-testid="aux-pane-floating-composer-presence"]';
const VISIBLE_FLOATING_COMPOSER_SELECTOR =
  `${FLOATING_COMPOSER_PRESENCE_SELECTOR}[data-visible="true"] [data-testid="aux-pane-floating-composer"]`;

export function findFloatingComposer(): HTMLElement | null {
  for (const shell of floatingShells()) {
    if (!shell.matches(VISIBLE_FLOATING_COMPOSER_SELECTOR)) continue;
    if (shell.closest('[data-ha-ignore="true"], [inert], [aria-hidden="true"]')) continue;

    // The collapsed shell is the pill itself. The expanded shell wraps the animated surface.
    const surface = shell.matches('.surface-composer')
      ? shell
      : shell.querySelector<HTMLElement>('.surface-composer');
    if (!surface) continue;

    const rect = surface.getBoundingClientRect();
    const inViewport = rect.width > 0 && rect.height > 0 &&
      rect.right > 0 && rect.left < window.innerWidth && rect.bottom > 0 && rect.top < window.innerHeight;
    if (inViewport && getComputedStyle(surface).visibility === 'visible') {
      return surface;
    }
  }
  return null;
}
