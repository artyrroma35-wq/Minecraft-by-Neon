import { useEffect, type MutableRefObject } from 'react';
import type { HudSnapshot } from '../engine/MinecraftEngine';

interface UseModalHotkeysOptions {
  hudRef: MutableRefObject<HudSnapshot>;
  onToggleQuestJournal: () => void;
}

/**
 * Extracted modal hotkey hook (v4.1 refactoring): keeps keyboard modal bindings
 * decoupled from App.tsx and safely ignores text inputs or open chat.
 */
export function useModalHotkeys({ hudRef, onToggleQuestJournal }: UseModalHotkeysOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.code === 'KeyQ') {
        const cur = hudRef.current;
        if (cur.chatOpen) return;
        if (cur.appState === 'playing' || cur.appState === 'quests') {
          e.preventDefault();
          onToggleQuestJournal();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hudRef, onToggleQuestJournal]);
}
