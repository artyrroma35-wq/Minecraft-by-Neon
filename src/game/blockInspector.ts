import { BlockId, getItemDef, getMiningDuration, type ToolKind } from './blocks';
import { tItemName } from './i18n';
import { RU_CATEGORY_LABELS } from './inventorySort';

export const BLOCK_INSPECTOR_PREF_STORAGE_KEY = 'blockcraft_block_inspector_v1';

const TOOL_LABELS_RU: Record<ToolKind, string> = {
  none: 'Рука',
  pickaxe: 'Кирка',
  axe: 'Топор',
  shovel: 'Лопата',
  sword: 'Меч',
  hoe: 'Мотыга',
};

export interface TargetBlockInspection {
  blockId: BlockId;
  name: string;
  categoryLabel: string;
  preferredTool: ToolKind;
  preferredToolLabel: string;
  unbreakable: boolean;
  /** True when the currently held item is the optimal tool (or no special tool is required) */
  optimalHeld: boolean;
  /** Estimated break duration in seconds (0 in Creative, Infinity for Bedrock) */
  breakSeconds: number;
  /** Formatted break time badge (e.g. "0.4с", "Мгновенно", "Неразрушим") */
  breakLabel: string;
  lightLevel: number;
}

export function inspectTargetBlock(
  blockId: BlockId | null | undefined,
  heldItemId: BlockId | null | undefined,
  creative: boolean,
  efficiencyMultiplier = 1,
): TargetBlockInspection | null {
  if (blockId === null || blockId === undefined || blockId === BlockId.Air) return null;
  const def = getItemDef(blockId);
  const unbreakable = def.hardness < 0;
  const preferredTool = def.preferredTool;
  const preferredToolLabel = TOOL_LABELS_RU[preferredTool] ?? 'Рука';

  let optimalHeld = preferredTool === 'none';
  if (!optimalHeld && heldItemId !== null && heldItemId !== undefined) {
    const heldDef = getItemDef(heldItemId);
    if (heldDef.toolKind === preferredTool) {
      optimalHeld = true;
    } else if (heldDef.toolKind === 'sword' && def.cutout) {
      optimalHeld = true;
    }
  }
  if (creative) optimalHeld = true;

  const breakSeconds = getMiningDuration(blockId, heldItemId ?? null, creative, efficiencyMultiplier);
  let breakLabel: string;
  if (unbreakable && !creative) {
    breakLabel = 'Неразрушим';
  } else if (creative || breakSeconds <= 0.08) {
    breakLabel = 'Мгновенно';
  } else {
    breakLabel = `${breakSeconds.toFixed(1)}с`;
  }

  return {
    blockId,
    name: tItemName(blockId),
    categoryLabel: RU_CATEGORY_LABELS[def.category] ?? 'Блок',
    preferredTool,
    preferredToolLabel,
    unbreakable: unbreakable && !creative,
    optimalHeld,
    breakSeconds,
    breakLabel,
    lightLevel: def.lightLevel ?? 0,
  };
}

export function parseBlockInspectorPref(raw: string | null | undefined, fallback = true): boolean {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}

export function serializeBlockInspectorPref(visible: boolean): string {
  return visible ? '1' : '0';
}
