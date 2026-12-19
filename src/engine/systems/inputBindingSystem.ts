import * as THREE from 'three/webgpu';
import { BlockId } from '../../game/blocks';
import { HOTBAR_SIZE } from '../../game/crafting';
import { computeMouseLookStep, type PlayerSettings } from '../../game/playerSettings';
import {
  registerForwardTap,
  releaseForwardKey,
  type DoubleTapState,
} from '../../game/gameplayPolish';
import type { PlayerPhysicsState } from '../../game/physics';
import type { VoxelHit } from '../../game/raycast';
import {
  normalizeGameKeyCode,
  shouldAutoPauseOnPointerUnlock,
  shouldPreventDefaultDuringPlay,
} from '../../game/inputKeys';
import type { WeatherType } from '../sky';

export interface InputBindingHost {
  readonly domElement: HTMLCanvasElement;
  readonly keys: Set<string>;
  readonly player: PlayerPhysicsState;
  readonly playerSettings: PlayerSettings;
  readonly touchMode: boolean;
  readonly isSoftwareGl: boolean;
  readonly disposed: boolean;

  getAppState(): string;
  getMode(): 'survival' | 'creative';
  getChatOpen(): boolean;
  getSelectedSlot(): number;
  getHeldItem(): BlockId | null;
  getCurrentTarget(): VoxelHit | null;
  getPointerLocked(): boolean;
  setPointerLocked(locked: boolean): void;
  consumeProgrammaticPointerUnlock(): boolean;
  getWeather(): WeatherType;
  setWeather(weather: WeatherType): void;

  getSpyglassZooming(): boolean;
  getQuickZooming(): boolean;
  setQuickZooming(active: boolean): void;
  getDoubleTapSprint(): DoubleTapState;
  setDoubleTapSprint(state: DoubleTapState): void;
  getLastSpaceTapTime(): number;
  setLastSpaceTapTime(ms: number): void;

  setLeftMouseDown(down: boolean): void;
  setRightMouseHeld(held: boolean): void;
  setRightMouseJustPressed(pressed: boolean): void;
  setJumpJustPressed(pressed: boolean): void;
  setSwingTimer(t: number): void;

  getBowCharging(): boolean;
  setBowCharging(charging: boolean): void;
  getBowCharge(): number;
  setBowCharge(charge: number): void;

  isRidingHorse(): boolean;
  isHorseJumpCharging(): boolean;
  beginHorseJumpCharge(): void;
  releaseHorseJump(): void;

  unlockSound(): void;
  playSwingSound(): void;
  silenceAmbientSound(): void;

  startGame(): void;
  pauseGame(): void;
  resumeGame(): void;
  setChatOpen(open: boolean): void;
  openInventory(craftingTable: boolean): void;
  openWorldMap(): void;
  openAdvancements(): void;
  toggleCameraView(): void;
  toggleMute(): void;
  selectHotbarSlot(slot: number): void;
  swapOffhand(): void;
  dropActiveItem(): void;
  toggleShaderPack(): void;
  pickTargetBlock(): void;
  undoLastBuild(): void;
  showToast(msg: string): void;
  requestPointerLockSafe(): void;
  tryBreakMinecart(): boolean;
  tryAttackMob(): void;
  resetMining(): void;
  shootArrow(charge: number): void;
  clearAllInputs(): void;
  emitHud(force: boolean): void;

  onTabVisibilityChanged(hidden: boolean): void;
}

const ESCAPE_CLOSABLE_STATES = new Set<string>([
  'inventory',
  'furnace',
  'chest',
  'enchant',
  'trade',
  'anvil',
  'beacon',
  'smithing',
  'brewing',
  'quests',
  'worldmap',
  'advancements',
  'multiplayer',
  'gdrive',
  'gsheets',
  'gmail',
  'gmaps',
  'workspace',
]);

const KEY_E_TOGGLE_STATES = new Set<string>([
  'playing',
  'inventory',
  'furnace',
  'chest',
  'enchant',
  'trade',
  'anvil',
  'beacon',
  'smithing',
  'brewing',
  'quests',
  'worldmap',
  'advancements',
  'multiplayer',
]);

/**
 * Manages all DOM, window, pointer-lock, keyboard, mouse, touch, and page-visibility
 * event bindings for MinecraftEngine, isolating input/lifecycle plumbing from core simulation.
 */
export class InputBindingSystem {
  private readonly host: InputBindingHost;
  private bound = false;

  private dragLooking = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLockGraceMoves = 0;

  private lookTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;

  constructor(host: InputBindingHost) {
    this.host = host;
  }

  clearPointerAndTouch(): void {
    this.dragLooking = false;
    this.lookTouchId = null;
  }

  bind(): void {
    if (this.bound) return;
    this.bound = true;
    const el = this.host.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    el.addEventListener('webglcontextlost', this.onContextLost);
    el.addEventListener('touchstart', this.onTouchStart, { passive: false });
    el.addEventListener('touchmove', this.onTouchMove, { passive: false });
    el.addEventListener('touchend', this.onTouchEnd);
    el.addEventListener('touchcancel', this.onTouchEnd);
  }

  unbind(): void {
    if (!this.bound) return;
    this.bound = false;
    const el = this.host.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    el.removeEventListener('webglcontextlost', this.onContextLost);
    el.removeEventListener('touchstart', this.onTouchStart);
    el.removeEventListener('touchmove', this.onTouchMove);
    el.removeEventListener('touchend', this.onTouchEnd);
    el.removeEventListener('touchcancel', this.onTouchEnd);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const h = this.host;
    h.unlockSound();

    const code = normalizeGameKeyCode(e.code, e.key);
    if (!code) return;

    const appState = h.getAppState();
    if (appState === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        h.startGame();
      }
      return;
    }

    if (code === 'Escape') {
      e.preventDefault();
      if (h.getChatOpen()) {
        h.setChatOpen(false);
        return;
      }
      if (ESCAPE_CLOSABLE_STATES.has(appState)) {
        h.resumeGame();
      } else if (appState === 'playing') {
        h.pauseGame();
      } else if (appState === 'paused') {
        h.resumeGame();
      }
      return;
    }

    if (h.getChatOpen()) return;

    if (code === 'KeyP' && (appState === 'playing' || appState === 'paused')) {
      e.preventDefault();
      if (appState === 'playing') h.pauseGame();
      else h.resumeGame();
      return;
    }

    if (code === 'KeyE' && KEY_E_TOGGLE_STATES.has(appState)) {
      e.preventDefault();
      h.openInventory(false);
      return;
    }

    if (code === 'KeyM' && (appState === 'playing' || appState === 'worldmap')) {
      e.preventDefault();
      h.openWorldMap();
      return;
    }

    if (code === 'KeyL' && (appState === 'playing' || appState === 'advancements')) {
      e.preventDefault();
      h.openAdvancements();
      return;
    }

    if ((code === 'KeyT' || code === 'Slash') && appState === 'playing') {
      e.preventDefault();
      h.setChatOpen(true);
      return;
    }

    if (code === 'F5' && appState === 'playing') {
      e.preventDefault();
      h.toggleCameraView();
      return;
    }

    if (code === 'KeyV' && appState === 'playing' && !e.repeat) {
      e.preventDefault();
      const cur = h.getWeather();
      const next: WeatherType = cur === 'clear' ? 'rain' : cur === 'rain' ? 'snow' : 'clear';
      h.setWeather(next);
      return;
    }

    if (code === 'KeyN') {
      h.toggleMute();
      return;
    }

    if (appState !== 'playing') return;

    if (shouldPreventDefaultDuringPlay(code)) {
      e.preventDefault();
    }

    if (code.startsWith('Digit')) {
      const num = parseInt(code.slice(5), 10);
      if (num >= 1 && num <= 9) {
        h.selectHotbarSlot(num - 1);
      }
    }

    if (code === 'KeyF' && !e.repeat) {
      e.preventDefault();
      h.swapOffhand();
    }

    if (code === 'KeyG' && !e.repeat) {
      h.setRightMouseJustPressed(true);
    }

    if (code === 'KeyQ' && e.shiftKey && !e.repeat) {
      e.preventDefault();
      h.dropActiveItem();
    }

    if (code === 'KeyO' && !e.repeat) {
      e.preventDefault();
      h.toggleShaderPack();
    }

    if (code === 'KeyX' && !e.repeat) {
      e.preventDefault();
      h.pickTargetBlock();
    }

    if (code === 'KeyZ' && (e.ctrlKey || e.metaKey) && !e.repeat) {
      e.preventDefault();
      h.undoLastBuild();
    }

    if (code === 'Space' && !e.repeat) {
      if (h.isRidingHorse()) {
        h.beginHorseJumpCharge();
      } else {
        const now = performance.now();
        if (h.getMode() === 'creative' && now - h.getLastSpaceTapTime() < 280) {
          h.player.flying = !h.player.flying;
          h.player.vy = 0;
          h.setLastSpaceTapTime(0);
          h.showToast(h.player.flying ? 'Полёт включён' : 'Полёт выключен');
        } else {
          h.setLastSpaceTapTime(now);
          h.setJumpJustPressed(true);
        }
      }
    }

    if (code === 'KeyW' && !e.repeat) {
      h.setDoubleTapSprint(registerForwardTap(h.getDoubleTapSprint(), performance.now()));
    }

    h.keys.add(code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    const h = this.host;
    const code = normalizeGameKeyCode(e.code, e.key);
    if (!code) return;
    if (code === 'KeyW') {
      h.setDoubleTapSprint(releaseForwardKey(h.getDoubleTapSprint()));
    }
    if (code === 'Space' && h.isHorseJumpCharging() && h.isRidingHorse()) {
      h.releaseHorseJump();
    }
    h.keys.delete(code);
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    const h = this.host;
    h.unlockSound();
    if (h.getAppState() !== 'playing') return;
    if (e.target !== h.domElement) return;

    if (h.touchMode) {
      if (e.button === 0) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
      return;
    }

    if (!h.getPointerLocked()) {
      h.requestPointerLockSafe();
    }

    if (e.button === 0) {
      h.setLeftMouseDown(true);
      h.setSwingTimer(0.24);
      h.playSwingSound();
      if (!h.tryBreakMinecart()) {
        h.tryAttackMob();
      }
      if (!h.getPointerLocked()) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    } else if (e.button === 2) {
      e.preventDefault();
      h.setRightMouseHeld(true);
      const heldId = h.getHeldItem();
      if (heldId === BlockId.Bow) {
        h.setBowCharging(true);
        h.setBowCharge(0.15);
      } else if (heldId !== BlockId.Spyglass) {
        h.setRightMouseJustPressed(true);
      }
      if (!h.getPointerLocked()) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    } else if (e.button === 1 && h.getCurrentTarget()) {
      e.preventDefault();
      h.pickTargetBlock();
    }
  };

  private readonly onMouseUp = (e: MouseEvent) => {
    const h = this.host;
    if (e.button === 0) {
      h.setLeftMouseDown(false);
      this.dragLooking = false;
      h.resetMining();
    } else if (e.button === 2) {
      h.setRightMouseHeld(false);
      this.dragLooking = false;
      if (h.getBowCharging() && h.getAppState() === 'playing' && h.getHeldItem() === BlockId.Bow) {
        h.shootArrow(Math.max(0.25, h.getBowCharge()));
      }
      h.setBowCharging(false);
      h.setBowCharge(0);
    }
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    const h = this.host;
    if (h.getAppState() !== 'playing') return;
    const zoomMode = h.getSpyglassZooming() ? 'spyglass' : h.getQuickZooming() ? 'quick' : 'none';
    const { yawRadPerPx, pitchRadPerPx } = computeMouseLookStep(h.playerSettings, zoomMode);
    if (h.getPointerLocked()) {
      if (this.pointerLockGraceMoves > 0) {
        this.pointerLockGraceMoves--;
        return;
      }
      if (Math.abs(e.movementX) > 180 || Math.abs(e.movementY) > 180) {
        return;
      }
      h.player.yaw -= e.movementX * yawRadPerPx;
      h.player.pitch = THREE.MathUtils.clamp(
        h.player.pitch - e.movementY * pitchRadPerPx,
        -Math.PI / 2 + 0.03,
        Math.PI / 2 - 0.03,
      );
    } else if (this.dragLooking) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      h.player.yaw -= dx * yawRadPerPx * 1.4;
      h.player.pitch = THREE.MathUtils.clamp(
        h.player.pitch - dy * pitchRadPerPx * 1.4,
        -Math.PI / 2 + 0.03,
        Math.PI / 2 - 0.03,
      );
    }
  };

  private readonly onWheel = (e: WheelEvent) => {
    const h = this.host;
    if (h.getAppState() !== 'playing') return;
    const dir = e.deltaY > 0 ? 1 : -1;
    h.selectHotbarSlot((h.getSelectedSlot() + dir + HOTBAR_SIZE) % HOTBAR_SIZE);
  };

  private readonly onContextMenu = (e: MouseEvent) => {
    if (this.host.getAppState() === 'playing') {
      e.preventDefault();
    }
  };

  private readonly onPointerLockChange = () => {
    const h = this.host;
    const wasLocked = h.getPointerLocked();
    const locked = document.pointerLockElement === h.domElement;
    if (locked && !wasLocked) {
      this.pointerLockGraceMoves = 2;
    }
    const programmaticUnlock = h.consumeProgrammaticPointerUnlock();
    h.setPointerLocked(locked);
    if (
      shouldAutoPauseOnPointerUnlock({
        wasLocked,
        isNowLocked: locked,
        appState: h.getAppState(),
        chatOpen: h.getChatOpen(),
        programmaticUnlock,
      })
    ) {
      h.pauseGame();
      return;
    }
    h.emitHud(true);
  };

  private readonly onWindowBlur = () => {
    const h = this.host;
    h.clearAllInputs();
    h.setDoubleTapSprint({ lastTapMs: 0, active: false });
    h.setQuickZooming(false);
    this.dragLooking = false;
  };

  private readonly onTouchStart = (e: TouchEvent) => {
    const h = this.host;
    h.unlockSound();
    if (h.getAppState() !== 'playing') return;
    if (e.target !== h.domElement) return;
    e.preventDefault();
    if (this.lookTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
    }
  };

  private readonly onTouchMove = (e: TouchEvent) => {
    const h = this.host;
    if (h.getAppState() !== 'playing' || this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        e.preventDefault();
        const dx = t.clientX - this.lastTouchX;
        const dy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        const sens = 0.0046;
        h.player.yaw -= dx * sens;
        h.player.pitch = THREE.MathUtils.clamp(
          h.player.pitch - dy * sens,
          -Math.PI / 2 + 0.03,
          Math.PI / 2 - 0.03,
        );
        break;
      }
    }
  };

  private readonly onTouchEnd = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        break;
      }
    }
  };

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private readonly onVisibilityChange = () => {
    this.host.onTabVisibilityChanged(document.hidden);
  };
}
