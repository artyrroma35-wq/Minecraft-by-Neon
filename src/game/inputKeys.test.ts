import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeGameKeyCode,
  shouldAutoPauseOnPointerUnlock,
  shouldPreventDefaultDuringPlay,
} from './inputKeys';

test('normalizeGameKeyCode preserves standard KeyboardEvent.code values', () => {
  assert.equal(normalizeGameKeyCode('KeyW', 'w'), 'KeyW');
  assert.equal(normalizeGameKeyCode('Space', ' '), 'Space');
  assert.equal(normalizeGameKeyCode('Escape', 'Escape'), 'Escape');
  assert.equal(normalizeGameKeyCode('Digit4', '4'), 'Digit4');
});

test('normalizeGameKeyCode falls back to e.key including Space, Esc, digits, and Russian ЙЦУКЕН', () => {
  assert.equal(normalizeGameKeyCode('', ' '), 'Space');
  assert.equal(normalizeGameKeyCode('Unidentified', 'Escape'), 'Escape');
  assert.equal(normalizeGameKeyCode('', 'Esc'), 'Escape');
  assert.equal(normalizeGameKeyCode('', 'ц'), 'KeyW');
  assert.equal(normalizeGameKeyCode('', 'Ф'), 'KeyA');
  assert.equal(normalizeGameKeyCode('', 'ы'), 'KeyS');
  assert.equal(normalizeGameKeyCode('', 'в'), 'KeyD');
  assert.equal(normalizeGameKeyCode('', '5'), 'Digit5');
  assert.equal(normalizeGameKeyCode('', 'ArrowUp'), 'ArrowUp');
});

test('shouldPreventDefaultDuringPlay guards Space and Arrow keys during gameplay', () => {
  assert.equal(shouldPreventDefaultDuringPlay('Space'), true);
  assert.equal(shouldPreventDefaultDuringPlay('ArrowUp'), true);
  assert.equal(shouldPreventDefaultDuringPlay('ArrowDown'), true);
  assert.equal(shouldPreventDefaultDuringPlay('KeyW'), false);
  assert.equal(shouldPreventDefaultDuringPlay('Escape'), false);
});

test('shouldAutoPauseOnPointerUnlock pauses only on user-initiated unlock during active play', () => {
  assert.equal(
    shouldAutoPauseOnPointerUnlock({
      wasLocked: true,
      isNowLocked: false,
      appState: 'playing',
      chatOpen: false,
      programmaticUnlock: false,
    }),
    true,
  );
  assert.equal(
    shouldAutoPauseOnPointerUnlock({
      wasLocked: true,
      isNowLocked: false,
      appState: 'playing',
      chatOpen: false,
      programmaticUnlock: true,
    }),
    false,
  );
  assert.equal(
    shouldAutoPauseOnPointerUnlock({
      wasLocked: false,
      isNowLocked: false,
      appState: 'playing',
      chatOpen: false,
      programmaticUnlock: false,
    }),
    false,
  );
  assert.equal(
    shouldAutoPauseOnPointerUnlock({
      wasLocked: true,
      isNowLocked: false,
      appState: 'inventory',
      chatOpen: false,
      programmaticUnlock: false,
    }),
    false,
  );
});
