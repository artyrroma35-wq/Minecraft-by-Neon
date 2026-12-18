/**
 * Pure keyboard & pointer-lock input helpers so WASD, Space, and Escape work
 * consistently across browser layouts (including Russian ЙЦУКЕН and synthetic
 * events with empty `code`) and without requiring active Pointer Lock.
 */

const KEY_TO_CODE: Record<string, string> = {
  escape: 'Escape',
  esc: 'Escape',
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  enter: 'Enter',
  shift: 'ShiftLeft',
  control: 'ControlLeft',
  w: 'KeyW',
  ц: 'KeyW',
  a: 'KeyA',
  ф: 'KeyA',
  s: 'KeyS',
  ы: 'KeyS',
  d: 'KeyD',
  в: 'KeyD',
  e: 'KeyE',
  у: 'KeyE',
  p: 'KeyP',
  з: 'KeyP',
  m: 'KeyM',
  ь: 'KeyM',
  l: 'KeyL',
  д: 'KeyL',
  t: 'KeyT',
  е: 'KeyT',
  f: 'KeyF',
  а: 'KeyF',
  g: 'KeyG',
  п: 'KeyG',
  q: 'KeyQ',
  й: 'KeyQ',
  o: 'KeyO',
  щ: 'KeyO',
  x: 'KeyX',
  ч: 'KeyX',
  z: 'KeyZ',
  я: 'KeyZ',
  v: 'KeyV',
  м: 'KeyV',
  n: 'KeyN',
  т: 'KeyN',
  '/': 'Slash',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  f3: 'F3',
  f5: 'F5',
};

export function normalizeGameKeyCode(code?: string | null, key?: string | null): string {
  const trimmedCode = (code ?? '').trim();
  if (trimmedCode && trimmedCode !== 'Unidentified') {
    return trimmedCode;
  }
  const rawKey = key ?? '';
  if (rawKey === ' ') return 'Space';
  const lower = rawKey.trim().toLowerCase();
  if (!lower) return '';
  if (lower.length === 1 && lower >= '1' && lower <= '9') {
    return `Digit${lower}`;
  }
  return KEY_TO_CODE[lower] ?? rawKey.trim();
}

const PREVENT_DEFAULT_PLAY_CODES = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/**
 * Prevents Space and Arrow keys from scrolling or triggering previously focused
 * HUD/menu buttons during active gameplay (especially when Pointer Lock is off).
 */
export function shouldPreventDefaultDuringPlay(normalizedCode: string): boolean {
  return PREVENT_DEFAULT_PLAY_CODES.has(normalizedCode);
}

/**
 * When the browser exits Pointer Lock because the user pressed Escape (which
 * browsers swallow before keydown reaches JS), auto-pause if still actively playing.
 */
export function shouldAutoPauseOnPointerUnlock(params: {
  wasLocked: boolean;
  isNowLocked: boolean;
  appState: string;
  chatOpen: boolean;
  programmaticUnlock: boolean;
}): boolean {
  return (
    params.wasLocked &&
    !params.isNowLocked &&
    params.appState === 'playing' &&
    !params.chatOpen &&
    !params.programmaticUnlock
  );
}
