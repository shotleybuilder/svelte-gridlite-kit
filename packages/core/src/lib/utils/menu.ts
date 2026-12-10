/**
 * Keyboard behaviour shared by GridLite's menus (#59), following the WAI-ARIA
 * menu pattern: focus moves into the menu when it opens, ArrowUp/ArrowDown/
 * Home/End move between items, Escape and Tab close it, and focus returns to
 * whatever had it before (usually the trigger).
 */

const ITEM_SELECTOR =
  '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])';

export function menuItems(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
}

/**
 * Call when a menu opens. Focuses its first item and returns a function to
 * call when it closes, which puts focus back where it was. Focus is only
 * restored if it is still inside the menu or was lost to the body, so an
 * action that moved focus on purpose (e.g. into a rename input) keeps it.
 */
export function openMenuFocus(menu: HTMLElement): () => void {
  const previous = document.activeElement as HTMLElement | null;
  menuItems(menu)[0]?.focus();
  return () => {
    const active = document.activeElement;
    const lost =
      !active ||
      active === document.body ||
      menu.contains(active) ||
      !active.isConnected;
    if (lost && previous?.isConnected) previous.focus();
  };
}

/**
 * Handle a keydown inside a menu. Returns true when the key was handled.
 */
export function handleMenuKeydown(
  event: KeyboardEvent,
  menu: HTMLElement,
  close: () => void,
): boolean {
  const items = menuItems(menu);
  if (items.length === 0) return false;
  const index = items.indexOf(document.activeElement as HTMLElement);
  const move = (i: number) => items[(i + items.length) % items.length].focus();
  switch (event.key) {
    case "ArrowDown":
      move(index + 1);
      break;
    case "ArrowUp":
      move(index < 0 ? items.length - 1 : index - 1);
      break;
    case "Home":
      move(0);
      break;
    case "End":
      move(items.length - 1);
      break;
    case "Escape":
      close();
      break;
    case "Tab":
      // Leaving the menu closes it; let Tab move focus on as usual
      close();
      return true;
    default:
      return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}
