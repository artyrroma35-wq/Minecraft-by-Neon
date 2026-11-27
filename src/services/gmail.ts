import type { WorldWaypoint } from '../game/expansions';
import type { BiomeType } from '../game/world';
import { tBiome, tDimension } from '../game/i18n';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  unread: boolean;
  starred: boolean;
  labelIds: string[];
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
}

export interface GmailWorldContext {
  seed: string;
  mode: 'survival' | 'creative';
  dimension: 'overworld' | 'nether' | 'end';
  dayCount: number;
  biome: BiomeType;
  x: number;
  y: number;
  z: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  xpLevel: number;
  advancementsUnlocked: number;
  advancementsTotal: number;
  roomId: string;
  connectedMultiplayer: boolean;
  inviteUrl: string;
  waypoints: ReadonlyArray<WorldWaypoint>;
}

export class GmailAuthError extends Error {
  constructor(message = 'Сессия Gmail истекла или не выданы права. Войдите через Google снова.') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

/** Encodes a UTF-8 string into RFC 4648 base64url (safe for Gmail raw messages & Cyrillic/emoji) */
export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Decodes a base64url UTF-8 string returned by Gmail API payloads */
export function decodeBase64UrlUtf8(b64url: string): string {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Strips CR/LF to prevent MIME header injection and RFC 2047 encodes non-ASCII headers */
export function encodeMimeHeaderUtf8(raw: string): string {
  const clean = raw.replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return '';
  if (/^[\x20-\x7E]+$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  if (/[\r\n\s]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/** Builds a base64url-encoded RFC 2822 MIME message ready for Gmail messages/send or drafts */
export function buildRawMimeEmail(input: { to: string; subject: string; body: string }): string {
  const cleanTo = input.to.replace(/[\r\n]+/g, '').trim();
  if (!isValidEmailAddress(cleanTo)) {
    throw new Error('Введите корректный адрес электронной почты получателя.');
  }
  const encodedSubject = encodeMimeHeaderUtf8(input.subject || 'Сообщение из Minecraft');
  const normalizedBody = input.body.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const mime = [
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    normalizedBody,
  ].join('\r\n');
  return encodeBase64UrlUtf8(mime);
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

/** Safely extracts plain-text body from a Gmail message payload without raw HTML injection */
export function extractPlainTextBody(payload?: GmailPayloadPart | null): string {
  if (!payload) return '';

  const findPart = (part: GmailPayloadPart, targetMime: string): string | null => {
    if (part.mimeType === targetMime && part.body?.data) {
      return decodeBase64UrlUtf8(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        const found = findPart(child, targetMime);
        if (found !== null) return found;
      }
    }
    return null;
  };

  const plain = findPart(payload, 'text/plain');
  if (plain !== null) return plain.trim();

  const html = findPart(payload, 'text/html');
  if (html !== null) {
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  return '';
}

export function buildCoopInviteEmailTemplate(ctx: GmailWorldContext): { subject: string; body: string } {
  const roomCode = ctx.roomId || 'SURVIVAL-1';
  const subject = `Приглашение в Minecraft — комната ${roomCode}`;
  const lines = [
    'Привет! Заходи ко мне в кооперативный мир Minecraft.',
    '',
    `Комната: ${roomCode}`,
    `Сид мира: ${ctx.seed}`,
    `Режим: ${ctx.mode === 'creative' ? 'Творческий' : 'Выживание'}`,
    `Измерение: ${tDimension(ctx.dimension)} · Биом: ${tBiome(ctx.biome)}`,
    `Мои координаты: X ${Math.round(ctx.x)}, Y ${Math.round(ctx.y)}, Z ${Math.round(ctx.z)}`,
    '',
    `Ссылка для быстрого входа: ${ctx.inviteUrl}`,
  ];
  return { subject, body: lines.join('\n') };
}

export function buildWorldReportEmailTemplate(ctx: GmailWorldContext): { subject: string; body: string } {
  const subject = `Отчёт о мире Minecraft — ${ctx.seed} (День ${ctx.dayCount})`;
  const lines = [
    `Журнал мира Minecraft (${ctx.seed})`,
    '====================================',
    `Режим: ${ctx.mode === 'creative' ? 'Творческий' : 'Выживание'}`,
    `День: ${ctx.dayCount}`,
    `Измерение: ${tDimension(ctx.dimension)}`,
    `Биом: ${tBiome(ctx.biome)}`,
    `Координаты: X ${Math.round(ctx.x)}, Y ${Math.round(ctx.y)}, Z ${Math.round(ctx.z)}`,
    `Добыто блоков: ${ctx.blocksMined}`,
    `Поставлено блоков: ${ctx.blocksPlaced}`,
    `Побеждено мобов: ${ctx.mobsDefeated}`,
    `Уровень XP: ${ctx.xpLevel}`,
    `Достижения: ${ctx.advancementsUnlocked}/${ctx.advancementsTotal}`,
  ];
  if (ctx.waypoints.length > 0) {
    lines.push('', 'Сохранённые метки координат:');
    for (const wp of ctx.waypoints.slice(0, 15)) {
      lines.push(`- ${wp.name}: X ${wp.x}, Y ${wp.y}, Z ${wp.z} (${tDimension(wp.dimension)})`);
    }
  }
  return { subject, body: lines.join('\n') };
}

async function gmailFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new GmailAuthError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson.error?.message ? `: ${errJson.error.message}` : '';
    } catch {
      // ignore non-json error body
    }
    if (res.status === 403 && /insufficient|scope|permission|not been used|disabled/i.test(detail)) {
      throw new GmailAuthError(
        `Нет разрешения на доступ к Gmail${detail}. Войдите через Google снова и подтвердите доступ.`,
      );
    }
    throw new Error(`Ошибка Gmail (${res.status})${detail}`);
  }
  return res;
}

interface RawGmailMessage {
  id: string;
  threadId?: string;
  snippet?: string;
  labelIds?: string[];
  payload?: GmailPayloadPart & {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

function getHeader(headers: Array<{ name?: string; value?: string }> | undefined, target: string): string {
  if (!Array.isArray(headers)) return '';
  const lower = target.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === lower);
  return found?.value ?? '';
}

function mapRawToSummary(raw: RawGmailMessage): GmailMessageSummary {
  const labels = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  return {
    id: raw.id,
    threadId: raw.threadId || raw.id,
    subject: getHeader(raw.payload?.headers, 'Subject') || '(Без темы)',
    from: getHeader(raw.payload?.headers, 'From') || 'Неизвестный отправитель',
    to: getHeader(raw.payload?.headers, 'To'),
    date: getHeader(raw.payload?.headers, 'Date'),
    snippet: raw.snippet || '',
    unread: labels.includes('UNREAD'),
    starred: labels.includes('STARRED'),
    labelIds: labels,
  };
}

/** Lists recent Gmail messages with metadata headers */
export async function listGmailMessages(
  accessToken: string,
  options: { query?: string; labelId?: string; maxResults?: number } = {},
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({
    maxResults: String(options.maxResults ?? 15),
  });
  if (options.query && options.query.trim().length > 0) {
    params.set('q', options.query.trim());
  }
  if (options.labelId && options.labelId !== 'ALL') {
    params.append('labelIds', options.labelId);
  }
  const listRes = await gmailFetch(`${GMAIL_API_BASE}/messages?${params.toString()}`, accessToken);
  const listJson = (await listRes.json()) as { messages?: Array<{ id: string }> };
  const ids = Array.isArray(listJson.messages) ? listJson.messages.slice(0, options.maxResults ?? 15) : [];
  if (ids.length === 0) return [];

  const metaParams = new URLSearchParams({ format: 'metadata' });
  metaParams.append('metadataHeaders', 'Subject');
  metaParams.append('metadataHeaders', 'From');
  metaParams.append('metadataHeaders', 'To');
  metaParams.append('metadataHeaders', 'Date');

  const details = await Promise.all(
    ids.map(async ({ id }) => {
      const res = await gmailFetch(
        `${GMAIL_API_BASE}/messages/${encodeURIComponent(id)}?${metaParams.toString()}`,
        accessToken,
      );
      const raw = (await res.json()) as RawGmailMessage;
      return mapRawToSummary(raw);
    }),
  );
  return details;
}

/** Fetches the full plain-text content of a single Gmail message */
export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string,
): Promise<GmailMessageDetail> {
  const res = await gmailFetch(
    `${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}?format=full`,
    accessToken,
  );
  const raw = (await res.json()) as RawGmailMessage;
  const summary = mapRawToSummary(raw);
  const bodyText = extractPlainTextBody(raw.payload) || summary.snippet;
  return { ...summary, bodyText };
}

/** Sends an email via Gmail API (call ONLY after explicit user confirmation!) */
export async function sendGmailMessage(
  accessToken: string,
  input: { to: string; subject: string; body: string },
): Promise<{ id: string }> {
  const raw = buildRawMimeEmail(input);
  const res = await gmailFetch(`${GMAIL_API_BASE}/messages/send`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ raw }),
  });
  return (await res.json()) as { id: string };
}

/** Saves an email draft in Gmail (call ONLY after explicit user confirmation!) */
export async function createGmailDraft(
  accessToken: string,
  input: { to: string; subject: string; body: string },
): Promise<{ id: string }> {
  const raw = buildRawMimeEmail(input);
  const res = await gmailFetch(`${GMAIL_API_BASE}/drafts`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ message: { raw } }),
  });
  return (await res.json()) as { id: string };
}

/** Marks a Gmail message as read */
export async function markGmailMessageRead(accessToken: string, messageId: string): Promise<void> {
  await gmailFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/modify`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ removeLabelIds: ['UNREAD'] }),
  });
}

/** Moves a Gmail message to Trash (call ONLY after explicit user confirmation!) */
export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await gmailFetch(`${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/trash`, accessToken, {
    method: 'POST',
  });
}
