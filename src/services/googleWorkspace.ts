import type { WorldWaypoint } from '../game/expansions';
import type { BiomeType } from '../game/world';
import { tBiome, tDimension } from '../game/i18n';
import { ensureMinecraftFolder } from './googleDrive';
import firebaseConfig from '../../firebase-applet-config.json';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const DOCS_API = 'https://docs.googleapis.com/v1';
const SLIDES_API = 'https://slides.googleapis.com/v1';
const TASKS_API = 'https://tasks.googleapis.com/tasks/v1';
const CHAT_API = 'https://chat.googleapis.com/v1';
const FORMS_API = 'https://forms.googleapis.com/v1';
const KEEP_API = 'https://keep.googleapis.com/v1';
const MEET_API = 'https://meet.googleapis.com/v2';
const PEOPLE_API = 'https://people.googleapis.com/v1';
const CLASSROOM_API = 'https://classroom.googleapis.com/v1';

export const CHAT_CONSOLE_CONFIG_URL = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${firebaseConfig.projectId}`;

export class WorkspaceAuthError extends Error {
  constructor(message = 'Сессия Google Workspace истекла или не выданы права. Войдите через Google снова.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

export class ChatAppNotConfiguredError extends Error {
  readonly consoleUrl: string;
  constructor(detail?: string) {
    super(
      detail ||
        'Google Chat API требует аккаунт Google Workspace (Business/Enterprise) и настройку Chat-приложения в Google Cloud Console.',
    );
    this.name = 'ChatAppNotConfiguredError';
    this.consoleUrl = CHAT_CONSOLE_CONFIG_URL;
  }
}

export interface WorkspaceWorldContext {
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
  inviteUrl: string;
  waypoints: ReadonlyArray<WorldWaypoint>;
}

// --- Pure testable utilities ---

export function sanitizeFormId(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/forms\/d\/([a-zA-Z0-9-_]{10,})/);
  if (urlMatch) return encodeURIComponent(urlMatch[1]);
  return encodeURIComponent(trimmed);
}

export function extractDocPlainText(doc: {
  body?: {
    content?: Array<{
      paragraph?: {
        elements?: Array<{ textRun?: { content?: string } }>;
      };
    }>;
  };
}): string {
  const parts: string[] = [];
  const content = doc.body?.content;
  if (!Array.isArray(content)) return '';
  for (const elem of content) {
    const runs = elem.paragraph?.elements;
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      if (typeof run.textRun?.content === 'string') {
        parts.push(run.textRun.content);
      }
    }
  }
  return parts.join('').trim();
}

export function extractSlideSummary(presentation: {
  slides?: Array<{
    objectId?: string;
    pageElements?: Array<{
      shape?: {
        text?: {
          textElements?: Array<{ textRun?: { content?: string } }>;
        };
      };
    }>;
  }>;
}): Array<{ index: number; objectId: string; previewText: string }> {
  const slides = presentation.slides ?? [];
  return slides.map((slide, idx) => {
    const snippets: string[] = [];
    for (const el of slide.pageElements ?? []) {
      for (const te of el.shape?.text?.textElements ?? []) {
        const txt = te.textRun?.content?.trim();
        if (txt) snippets.push(txt);
      }
    }
    return {
      index: idx + 1,
      objectId: slide.objectId || `slide_${idx + 1}`,
      previewText: snippets.join(' · ').slice(0, 180) || '(Пустой слайд)',
    };
  });
}

export function buildMinecraftChronicleText(ctx: WorkspaceWorldContext): string {
  const lines = [
    `Хроника мира Minecraft — ${ctx.seed}`,
    `Дата записи: ${new Date().toLocaleString('ru-RU')}`,
    '',
    `Режим игры: ${ctx.mode === 'creative' ? 'Творческий' : 'Выживание'}`,
    `Игровой день: ${ctx.dayCount}`,
    `Измерение: ${tDimension(ctx.dimension)} · Биом: ${tBiome(ctx.biome)}`,
    `Текущие координаты: X ${Math.round(ctx.x)}, Y ${Math.round(ctx.y)}, Z ${Math.round(ctx.z)}`,
    `Статистика: добыто ${ctx.blocksMined} блоков, поставлено ${ctx.blocksPlaced}, побеждено мобов ${ctx.mobsDefeated}, уровень XP ${ctx.xpLevel}, цели ${ctx.advancementsUnlocked}/${ctx.advancementsTotal}`,
    '',
    `Кооперативная комната: ${ctx.roomId}`,
    `Ссылка для друзей: ${ctx.inviteUrl}`,
  ];
  if (ctx.waypoints.length > 0) {
    lines.push('', 'Метки координат:');
    for (const wp of ctx.waypoints.slice(0, 20)) {
      lines.push(`• ${wp.name} — X ${wp.x}, Y ${wp.y}, Z ${wp.z} (${tDimension(wp.dimension)})`);
    }
  }
  return lines.join('\n') + '\n';
}

export function buildCalendarEventPayload(input: {
  summary: string;
  description: string;
  startIso: string;
  durationMinutes?: number;
}): {
  summary: string;
  description: string;
  start: { dateTime: string };
  end: { dateTime: string };
} {
  const startDate = new Date(input.startIso);
  if (Number.isNaN(startDate.getTime())) {
    throw new Error('Укажите корректную дату и время начала события.');
  }
  const mins = Math.max(15, Math.min(480, input.durationMinutes ?? 60));
  const endDate = new Date(startDate.getTime() + mins * 60_000);
  return {
    summary: input.summary.trim().slice(0, 120) || 'Совместная игра в Minecraft',
    description: input.description.trim().slice(0, 1000),
    start: { dateTime: startDate.toISOString() },
    end: { dateTime: endDate.toISOString() },
  };
}

export function detectChatNotConfiguredError(status: number, message: string): boolean {
  if (status === 404 && /chat app not found|turn on the chat api|configure the app/i.test(message)) {
    return true;
  }
  if (status === 403 && /google workspace|consumer|chat api|not allowed/i.test(message)) {
    return true;
  }
  return false;
}

export interface ContactSummary {
  resourceName: string;
  displayName: string;
  email: string;
  phone: string;
  organization: string;
}

export function formatContactSummary(person: {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  phoneNumbers?: Array<{ value?: string }>;
  organizations?: Array<{ name?: string; title?: string }>;
}): ContactSummary {
  return {
    resourceName: person.resourceName || '',
    displayName: person.names?.[0]?.displayName?.trim() || person.emailAddresses?.[0]?.value || 'Без имени',
    email: person.emailAddresses?.[0]?.value?.trim() || '',
    phone: person.phoneNumbers?.[0]?.value?.trim() || '',
    organization: person.organizations?.[0]?.name?.trim() || '',
  };
}

// --- Shared HTTP helper ---

async function workspaceFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      detail = json.error?.message || '';
    } catch {
      // ignore non-json error body
    }
    if (url.startsWith(CHAT_API) && detectChatNotConfiguredError(res.status, detail)) {
      throw new ChatAppNotConfiguredError(detail);
    }
    if (res.status === 403 && /insufficient|scope|permission/i.test(detail)) {
      throw new WorkspaceAuthError(
        `Недостаточно прав доступа (${detail}). Выйдите и войдите через Google снова, чтобы выдать новые разрешения.`,
      );
    }
    throw new Error(`Ошибка Google API (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return res;
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// ============================================================================
// 1. GOOGLE CALENDAR
// ============================================================================

export interface CalendarEventItem {
  id: string;
  summary: string;
  description: string;
  start: string;
  end: string;
  htmlLink?: string;
}

export async function listCalendarEvents(accessToken: string, maxResults = 15): Promise<CalendarEventItem[]> {
  const params = new URLSearchParams({
    timeMin: new Date().toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(maxResults),
  });
  const res = await workspaceFetch(`${CALENDAR_API}/calendars/primary/events?${params.toString()}`, accessToken);
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      htmlLink?: string;
    }>;
  };
  return (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || '(Без названия)',
    description: ev.description || '',
    start: ev.start?.dateTime || ev.start?.date || '',
    end: ev.end?.dateTime || ev.end?.date || '',
    htmlLink: ev.htmlLink,
  }));
}

export async function createCalendarEvent(
  accessToken: string,
  input: { summary: string; description: string; startIso: string; durationMinutes?: number },
): Promise<CalendarEventItem> {
  const payload = buildCalendarEventPayload(input);
  const res = await workspaceFetch(`${CALENDAR_API}/calendars/primary/events`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
  });
  const ev = (await res.json()) as {
    id: string;
    summary?: string;
    description?: string;
    start?: { dateTime?: string };
    end?: { dateTime?: string };
    htmlLink?: string;
  };
  return {
    id: ev.id,
    summary: ev.summary || payload.summary,
    description: ev.description || payload.description,
    start: ev.start?.dateTime || payload.start.dateTime,
    end: ev.end?.dateTime || payload.end.dateTime,
    htmlLink: ev.htmlLink,
  };
}

export async function deleteCalendarEvent(accessToken: string, eventId: string): Promise<void> {
  await workspaceFetch(
    `${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(eventId)}`,
    accessToken,
    { method: 'DELETE' },
  );
}

// ============================================================================
// 2. GOOGLE DOCS
// ============================================================================

export interface DriveDocSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export async function listGoogleDocs(accessToken: string, search = ''): Promise<DriveDocSummary[]> {
  const clauses = ["mimeType = 'application/vnd.google-apps.document'", 'trashed = false'];
  if (search.trim()) clauses.push(`name contains '${escapeDriveQuery(search.trim())}'`);
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
  });
  const res = await workspaceFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveDocSummary[] };
  return data.files || [];
}

export async function getGoogleDocContent(
  accessToken: string,
  documentId: string,
): Promise<{ documentId: string; title: string; text: string }> {
  const res = await workspaceFetch(`${DOCS_API}/documents/${encodeURIComponent(documentId)}`, accessToken);
  const doc = (await res.json()) as {
    documentId: string;
    title?: string;
    body?: { content?: Array<{ paragraph?: { elements?: Array<{ textRun?: { content?: string } }> } }> };
  };
  return {
    documentId: doc.documentId,
    title: doc.title || 'Документ',
    text: extractDocPlainText(doc),
  };
}

export async function createMinecraftDoc(
  accessToken: string,
  title: string,
  bodyText: string,
): Promise<{ documentId: string; title: string }> {
  const res = await workspaceFetch(`${DOCS_API}/documents`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ title: title.trim().slice(0, 100) || 'Хроника Minecraft' }),
  });
  const created = (await res.json()) as { documentId: string; title?: string };
  if (bodyText.trim()) {
    await workspaceFetch(`${DOCS_API}/documents/${encodeURIComponent(created.documentId)}:batchUpdate`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        requests: [{ insertText: { location: { index: 1 }, text: bodyText } }],
      }),
    });
  }
  return { documentId: created.documentId, title: created.title || title };
}

// ============================================================================
// 3. GOOGLE SLIDES
// ============================================================================

export async function listGoogleSlides(accessToken: string, search = ''): Promise<DriveDocSummary[]> {
  const clauses = ["mimeType = 'application/vnd.google-apps.presentation'", 'trashed = false'];
  if (search.trim()) clauses.push(`name contains '${escapeDriveQuery(search.trim())}'`);
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
  });
  const res = await workspaceFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveDocSummary[] };
  return data.files || [];
}

export async function getPresentationOverview(
  accessToken: string,
  presentationId: string,
): Promise<{
  presentationId: string;
  title: string;
  slides: Array<{ index: number; objectId: string; previewText: string }>;
}> {
  const res = await workspaceFetch(
    `${SLIDES_API}/presentations/${encodeURIComponent(presentationId)}`,
    accessToken,
  );
  const pres = (await res.json()) as {
    presentationId: string;
    title?: string;
    slides?: Array<{
      objectId?: string;
      pageElements?: Array<{
        shape?: { text?: { textElements?: Array<{ textRun?: { content?: string } }> } };
      }>;
    }>;
  };
  return {
    presentationId: pres.presentationId,
    title: pres.title || 'Презентация',
    slides: extractSlideSummary(pres),
  };
}

export async function createMinecraftPresentation(
  accessToken: string,
  title: string,
  slideBody: string,
): Promise<{ presentationId: string; title: string }> {
  const res = await workspaceFetch(`${SLIDES_API}/presentations`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ title: title.trim().slice(0, 100) || 'Презентация мира Minecraft' }),
  });
  const created = (await res.json()) as {
    presentationId: string;
    title?: string;
    slides?: Array<{ objectId?: string }>;
  };
  const slideId = `mc_slide_${Date.now()}`;
  const boxId = `mc_box_${Date.now()}`;
  await workspaceFetch(
    `${SLIDES_API}/presentations/${encodeURIComponent(created.presentationId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        requests: [
          { createSlide: { objectId: slideId, slideLayoutReference: { predefinedLayout: 'BLANK' } } },
          {
            createShape: {
              objectId: boxId,
              shapeType: 'TEXT_BOX',
              elementProperties: {
                pageObjectId: slideId,
                size: {
                  width: { magnitude: 620, unit: 'PT' },
                  height: { magnitude: 320, unit: 'PT' },
                },
                transform: {
                  scaleX: 1,
                  scaleY: 1,
                  translateX: 50,
                  translateY: 40,
                  unit: 'PT',
                },
              },
            },
          },
          { insertText: { objectId: boxId, insertionIndex: 0, text: slideBody } },
        ],
      }),
    },
  );
  return { presentationId: created.presentationId, title: created.title || title };
}

// ============================================================================
// 4. GOOGLE TASKS
// ============================================================================

export interface TaskListItem {
  id: string;
  title: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes: string;
  status: 'needsAction' | 'completed';
  due?: string;
}

export async function listTaskLists(accessToken: string): Promise<TaskListItem[]> {
  const res = await workspaceFetch(`${TASKS_API}/users/@me/lists?maxResults=20`, accessToken);
  const data = (await res.json()) as { items?: Array<{ id: string; title?: string }> };
  return (data.items || []).map((l) => ({ id: l.id, title: l.title || 'Список задач' }));
}

export async function listTasksInList(accessToken: string, taskListId: string): Promise<GoogleTaskItem[]> {
  const params = new URLSearchParams({ showCompleted: 'true', maxResults: '40' });
  const res = await workspaceFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks?${params.toString()}`,
    accessToken,
  );
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      title?: string;
      notes?: string;
      status?: 'needsAction' | 'completed';
      due?: string;
    }>;
  };
  return (data.items || []).map((t) => ({
    id: t.id,
    title: t.title || '(Без названия)',
    notes: t.notes || '',
    status: t.status === 'completed' ? 'completed' : 'needsAction',
    due: t.due,
  }));
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  input: { title: string; notes?: string },
): Promise<GoogleTaskItem> {
  const res = await workspaceFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        title: input.title.trim().slice(0, 120),
        notes: input.notes?.trim() || '',
      }),
    },
  );
  const t = (await res.json()) as { id: string; title?: string; notes?: string; status?: 'needsAction' | 'completed' };
  return {
    id: t.id,
    title: t.title || input.title,
    notes: t.notes || '',
    status: t.status === 'completed' ? 'completed' : 'needsAction',
  };
}

export async function toggleGoogleTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  completed: boolean,
): Promise<void> {
  await workspaceFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        status: completed ? 'completed' : 'needsAction',
        completed: completed ? new Date().toISOString() : null,
      }),
    },
  );
}

export async function deleteGoogleTask(accessToken: string, taskListId: string, taskId: string): Promise<void> {
  await workspaceFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    accessToken,
    { method: 'DELETE' },
  );
}

// ============================================================================
// 5. GOOGLE CHAT
// ============================================================================

export interface ChatSpaceItem {
  name: string;
  displayName: string;
  spaceType: string;
}

export interface ChatMessageItem {
  name: string;
  text: string;
  senderName: string;
  createTime: string;
}

export async function listChatSpaces(accessToken: string): Promise<ChatSpaceItem[]> {
  const res = await workspaceFetch(`${CHAT_API}/spaces?pageSize=25`, accessToken);
  const data = (await res.json()) as {
    spaces?: Array<{ name: string; displayName?: string; spaceType?: string }>;
  };
  return (data.spaces || []).map((s) => ({
    name: s.name,
    displayName: s.displayName || s.name,
    spaceType: s.spaceType || 'SPACE',
  }));
}

export async function listChatMessages(accessToken: string, spaceName: string): Promise<ChatMessageItem[]> {
  const safeSpace = spaceName.replace(/^\/+/, '');
  const res = await workspaceFetch(`${CHAT_API}/${safeSpace}/messages?pageSize=20`, accessToken);
  const data = (await res.json()) as {
    messages?: Array<{
      name: string;
      text?: string;
      sender?: { displayName?: string; name?: string };
      createTime?: string;
    }>;
  };
  return (data.messages || []).map((m) => ({
    name: m.name,
    text: m.text || '',
    senderName: m.sender?.displayName || m.sender?.name || 'Участник',
    createTime: m.createTime || '',
  }));
}

export async function sendChatMessage(accessToken: string, spaceName: string, text: string): Promise<void> {
  const safeSpace = spaceName.replace(/^\/+/, '');
  await workspaceFetch(`${CHAT_API}/${safeSpace}/messages`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ text: text.trim().slice(0, 2000) }),
  });
}

// ============================================================================
// 6. GOOGLE FORMS
// ============================================================================

export interface FormDetail {
  formId: string;
  title: string;
  description: string;
  responderUri: string;
  questions: Array<{ title: string }>;
}

export interface FormResponseSummary {
  responseId: string;
  lastSubmittedTime: string;
  answerCount: number;
}

export async function listGoogleForms(accessToken: string, search = ''): Promise<DriveDocSummary[]> {
  const clauses = ["mimeType = 'application/vnd.google-apps.form'", 'trashed = false'];
  if (search.trim()) clauses.push(`name contains '${escapeDriveQuery(search.trim())}'`);
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
  });
  const res = await workspaceFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveDocSummary[] };
  return data.files || [];
}

export async function getGoogleForm(accessToken: string, rawFormId: string): Promise<FormDetail> {
  const safeFormId = sanitizeFormId(rawFormId);
  const res = await workspaceFetch(`${FORMS_API}/forms/${safeFormId}`, accessToken);
  const form = (await res.json()) as {
    formId: string;
    info?: { title?: string; description?: string };
    responderUri?: string;
    items?: Array<{ title?: string }>;
  };
  return {
    formId: form.formId,
    title: form.info?.title || 'Форма Google',
    description: form.info?.description || '',
    responderUri: form.responderUri || `https://docs.google.com/forms/d/${form.formId}/viewform`,
    questions: (form.items || []).map((it) => ({ title: it.title || 'Вопрос' })),
  };
}

export async function listFormResponses(
  accessToken: string,
  rawFormId: string,
): Promise<FormResponseSummary[]> {
  const safeFormId = sanitizeFormId(rawFormId);
  const res = await workspaceFetch(`${FORMS_API}/forms/${safeFormId}/responses?pageSize=20`, accessToken);
  const data = (await res.json()) as {
    responses?: Array<{
      responseId: string;
      lastSubmittedTime?: string;
      answers?: Record<string, unknown>;
    }>;
  };
  return (data.responses || []).map((r) => ({
    responseId: r.responseId,
    lastSubmittedTime: r.lastSubmittedTime || '',
    answerCount: r.answers ? Object.keys(r.answers).length : 0,
  }));
}

export async function createMinecraftPollForm(
  accessToken: string,
  title: string,
  questionTitle: string,
  options: string[],
): Promise<FormDetail> {
  const cleanTitle = title.trim().slice(0, 100) || 'Опрос игроков Minecraft';
  const createRes = await workspaceFetch(`${FORMS_API}/forms`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ info: { title: cleanTitle, documentTitle: cleanTitle } }),
  });
  const created = (await createRes.json()) as { formId: string; responderUri?: string };
  const safeFormId = sanitizeFormId(created.formId);
  const cleanOptions = options
    .map((o) => o.trim())
    .filter(Boolean)
    .slice(0, 8);
  await workspaceFetch(`${FORMS_API}/forms/${safeFormId}:batchUpdate`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      requests: [
        {
          createItem: {
            item: {
              title: questionTitle.trim() || 'Во что играем на следующей сессии Minecraft?',
              questionItem: {
                question: {
                  required: true,
                  choiceQuestion: {
                    type: 'RADIO',
                    options: (cleanOptions.length >= 2
                      ? cleanOptions
                      : ['Выживание и поход в Незер', 'Строительство базы в творчестве', 'Победа над Драконом Энда']
                    ).map((value) => ({ value })),
                  },
                },
              },
            },
            location: { index: 0 },
          },
        },
      ],
    }),
  });
  return getGoogleForm(accessToken, created.formId);
}

// ============================================================================
// 7. GOOGLE KEEP (Enterprise Keep API + Drive Notes sync for consumer Gmail)
// ============================================================================

export interface KeepOrDriveNote {
  id: string;
  title: string;
  body: string;
  source: 'keep' | 'drive';
  modifiedTime?: string;
}

export async function listMinecraftNotes(accessToken: string): Promise<{
  notes: KeepOrDriveNote[];
  keepApiAvailable: boolean;
}> {
  // First attempt Enterprise Google Keep API
  try {
    const res = await fetch(`${KEEP_API}/notes?pageSize=20`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        notes?: Array<{
          name: string;
          title?: string;
          body?: { text?: { text?: string } };
          updateTime?: string;
        }>;
      };
      return {
        keepApiAvailable: true,
        notes: (data.notes || []).map((n) => ({
          id: n.name,
          title: n.title || 'Заметка Keep',
          body: n.body?.text?.text || '',
          source: 'keep' as const,
          modifiedTime: n.updateTime,
        })),
      };
    }
  } catch {
    // Fall through to Google Drive-synced notes for consumer @gmail.com accounts
  }

  // Consumer-safe synced notes in "Minecraft Миры" Google Drive folder
  const folderId = await ensureMinecraftFolder(accessToken);
  const q = `'${escapeDriveQuery(folderId)}' in parents and name contains '.mcnote.txt' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
  });
  const listRes = await workspaceFetch(`${DRIVE_API}/files?${params.toString()}`, accessToken);
  const listJson = (await listRes.json()) as { files?: Array<{ id: string; name: string; modifiedTime?: string }> };
  const files = listJson.files || [];
  const notes = await Promise.all(
    files.slice(0, 12).map(async (f) => {
      const contentRes = await workspaceFetch(`${DRIVE_API}/files/${encodeURIComponent(f.id)}?alt=media`, accessToken);
      const body = await contentRes.text();
      return {
        id: f.id,
        title: f.name.replace(/\.mcnote\.txt$/i, ''),
        body,
        source: 'drive' as const,
        modifiedTime: f.modifiedTime,
      };
    }),
  );
  return { notes, keepApiAvailable: false };
}

export async function createMinecraftNote(
  accessToken: string,
  title: string,
  body: string,
  useKeepApi: boolean,
): Promise<KeepOrDriveNote> {
  const cleanTitle = title.trim().slice(0, 80) || 'Заметка Minecraft';
  if (useKeepApi) {
    const res = await workspaceFetch(`${KEEP_API}/notes`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        title: cleanTitle,
        body: { text: { text: body } },
      }),
    });
    const created = (await res.json()) as { name: string; title?: string; updateTime?: string };
    return {
      id: created.name,
      title: created.title || cleanTitle,
      body,
      source: 'keep',
      modifiedTime: created.updateTime,
    };
  }

  const folderId = await ensureMinecraftFolder(accessToken);
  const fileName = `${cleanTitle.replace(/[\\/:*?"<>|]/g, '')}.mcnote.txt`;
  const boundary = `mc_note_boundary_${Date.now()}`;
  const metadata = { name: fileName, mimeType: 'text/plain', parents: [folderId] };
  const multipart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
    `${body}\r\n` +
    `--${boundary}--`;
  const res = await workspaceFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: multipart,
    },
  );
  const f = (await res.json()) as { id: string; name: string; modifiedTime?: string };
  return {
    id: f.id,
    title: cleanTitle,
    body,
    source: 'drive',
    modifiedTime: f.modifiedTime,
  };
}

// ============================================================================
// 8. GOOGLE MEET
// ============================================================================

export interface MeetSpaceInfo {
  name: string;
  meetingUri: string;
  meetingCode: string;
}

export interface MeetConferenceRecord {
  name: string;
  startTime: string;
  endTime: string;
}

export async function createMeetSpace(accessToken: string): Promise<MeetSpaceInfo> {
  const res = await workspaceFetch(`${MEET_API}/spaces`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({}),
  });
  const data = (await res.json()) as { name?: string; meetingUri?: string; meetingCode?: string };
  return {
    name: data.name || '',
    meetingUri: data.meetingUri || '',
    meetingCode: data.meetingCode || '',
  };
}

export async function listMeetConferenceRecords(accessToken: string): Promise<MeetConferenceRecord[]> {
  const res = await workspaceFetch(`${MEET_API}/conferenceRecords?pageSize=12`, accessToken);
  const data = (await res.json()) as {
    conferenceRecords?: Array<{ name: string; startTime?: string; endTime?: string }>;
  };
  return (data.conferenceRecords || []).map((r) => ({
    name: r.name,
    startTime: r.startTime || '',
    endTime: r.endTime || '',
  }));
}

// ============================================================================
// 9. GOOGLE CONTACTS (PEOPLE API)
// ============================================================================

export async function listGoogleContacts(accessToken: string, query = ''): Promise<ContactSummary[]> {
  if (query.trim()) {
    const params = new URLSearchParams({
      query: query.trim(),
      readMask: 'names,emailAddresses,phoneNumbers,organizations',
      pageSize: '25',
    });
    const res = await workspaceFetch(`${PEOPLE_API}/people:searchContacts?${params.toString()}`, accessToken);
    const data = (await res.json()) as {
      results?: Array<{ person?: Parameters<typeof formatContactSummary>[0] }>;
    };
    return (data.results || [])
      .map((r) => r.person)
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map(formatContactSummary);
  }
  const params = new URLSearchParams({
    personFields: 'names,emailAddresses,phoneNumbers,organizations',
    pageSize: '30',
    sortOrder: 'FIRST_NAME_ASCENDING',
  });
  const res = await workspaceFetch(`${PEOPLE_API}/people/me/connections?${params.toString()}`, accessToken);
  const data = (await res.json()) as {
    connections?: Array<Parameters<typeof formatContactSummary>[0]>;
  };
  return (data.connections || []).map(formatContactSummary);
}

export async function createGoogleContact(
  accessToken: string,
  input: { givenName: string; email?: string; phone?: string },
): Promise<ContactSummary> {
  const body: Record<string, unknown> = {
    names: [{ givenName: input.givenName.trim().slice(0, 60) }],
  };
  if (input.email?.trim()) body.emailAddresses = [{ value: input.email.trim() }];
  if (input.phone?.trim()) body.phoneNumbers = [{ value: input.phone.trim() }];
  const res = await workspaceFetch(
    `${PEOPLE_API}/people:createContact?personFields=names,emailAddresses,phoneNumbers,organizations`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(body),
    },
  );
  const person = (await res.json()) as Parameters<typeof formatContactSummary>[0];
  return formatContactSummary(person);
}

// ============================================================================
// 10. GOOGLE CLASSROOM API
// ============================================================================

export interface ClassroomCourse {
  id: string;
  name: string;
  section: string;
  room: string;
  courseState: string;
  enrollmentCode: string;
  alternateLink: string;
}

export interface ClassroomAnnouncement {
  id: string;
  courseId: string;
  text: string;
  state: string;
  updateTime: string;
  alternateLink: string;
}

export interface ClassroomCourseWork {
  id: string;
  courseId: string;
  title: string;
  description: string;
  state: string;
  maxPoints?: number;
  dueDateLabel: string;
  alternateLink: string;
}

export interface ClassroomCourseWorkMaterial {
  id: string;
  courseId: string;
  title: string;
  description: string;
  state: string;
  updateTime: string;
  alternateLink: string;
}

export interface ClassroomStudent {
  userId: string;
  fullName: string;
  emailAddress: string;
}

export function sanitizeCourseId(raw: string): string {
  return encodeURIComponent(raw.trim());
}

export function formatClassroomDueDate(dueDate?: {
  year?: number;
  month?: number;
  day?: number;
}): string {
  if (!dueDate || !dueDate.year || !dueDate.month || !dueDate.day) return '';
  const dd = String(dueDate.day).padStart(2, '0');
  const mm = String(dueDate.month).padStart(2, '0');
  return `${dd}.${mm}.${dueDate.year}`;
}

export function buildClassroomAssignmentPayload(input: {
  title: string;
  description: string;
  maxPoints?: number;
  inviteUrl?: string;
}): Record<string, unknown> {
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) {
    throw new Error('Введите название задания для Google Класса.');
  }
  const body: Record<string, unknown> = {
    title: cleanTitle,
    description: input.description.trim().slice(0, 3000),
    workType: 'ASSIGNMENT',
    state: 'PUBLISHED',
  };
  if (typeof input.maxPoints === 'number' && Number.isFinite(input.maxPoints) && input.maxPoints > 0) {
    body.maxPoints = Math.min(1000, Math.round(input.maxPoints));
  }
  const cleanUrl = input.inviteUrl?.trim();
  if (cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
    body.materials = [{ link: { url: cleanUrl, title: 'Открыть мир Minecraft' } }];
  }
  return body;
}

export async function listClassroomCourses(accessToken: string): Promise<ClassroomCourse[]> {
  const res = await workspaceFetch(`${CLASSROOM_API}/courses?pageSize=25`, accessToken);
  const data = (await res.json()) as {
    courses?: Array<{
      id: string;
      name?: string;
      section?: string;
      room?: string;
      courseState?: string;
      enrollmentCode?: string;
      alternateLink?: string;
    }>;
  };
  return (data.courses || []).map((c) => ({
    id: c.id,
    name: c.name || 'Курс без названия',
    section: c.section || '',
    room: c.room || '',
    courseState: c.courseState || 'ACTIVE',
    enrollmentCode: c.enrollmentCode || '',
    alternateLink: c.alternateLink || 'https://classroom.google.com',
  }));
}

export async function createClassroomCourse(
  accessToken: string,
  input: { name: string; section?: string; descriptionHeading?: string; room?: string },
): Promise<ClassroomCourse> {
  const cleanName = input.name.trim().slice(0, 100);
  if (!cleanName) throw new Error('Введите название курса.');
  const payload: Record<string, unknown> = {
    name: cleanName,
    ownerId: 'me',
  };
  if (input.section?.trim()) payload.section = input.section.trim().slice(0, 80);
  if (input.descriptionHeading?.trim()) payload.descriptionHeading = input.descriptionHeading.trim().slice(0, 120);
  if (input.room?.trim()) payload.room = input.room.trim().slice(0, 60);

  const res = await workspaceFetch(`${CLASSROOM_API}/courses`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
  });
  const c = (await res.json()) as {
    id: string;
    name?: string;
    section?: string;
    room?: string;
    courseState?: string;
    enrollmentCode?: string;
    alternateLink?: string;
  };
  return {
    id: c.id,
    name: c.name || cleanName,
    section: c.section || '',
    room: c.room || '',
    courseState: c.courseState || 'PROVISIONED',
    enrollmentCode: c.enrollmentCode || '',
    alternateLink: c.alternateLink || 'https://classroom.google.com',
  };
}

export async function listCourseAnnouncements(
  accessToken: string,
  courseId: string,
): Promise<ClassroomAnnouncement[]> {
  const safeId = sanitizeCourseId(courseId);
  const res = await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeId}/announcements?pageSize=20`,
    accessToken,
  );
  const data = (await res.json()) as {
    announcements?: Array<{
      id: string;
      courseId?: string;
      text?: string;
      state?: string;
      updateTime?: string;
      alternateLink?: string;
    }>;
  };
  return (data.announcements || []).map((a) => ({
    id: a.id,
    courseId: a.courseId || courseId,
    text: a.text || '',
    state: a.state || 'PUBLISHED',
    updateTime: a.updateTime || '',
    alternateLink: a.alternateLink || '',
  }));
}

export async function createCourseAnnouncement(
  accessToken: string,
  courseId: string,
  text: string,
  inviteUrl?: string,
): Promise<ClassroomAnnouncement> {
  const cleanText = text.trim();
  if (!cleanText) throw new Error('Введите текст объявления.');
  const safeId = sanitizeCourseId(courseId);
  const payload: Record<string, unknown> = {
    text: cleanText.slice(0, 3000),
    state: 'PUBLISHED',
  };
  const cleanUrl = inviteUrl?.trim();
  if (cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
    payload.materials = [{ link: { url: cleanUrl, title: 'Присоединиться к миру Minecraft' } }];
  }
  const res = await workspaceFetch(`${CLASSROOM_API}/courses/${safeId}/announcements`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
  });
  const a = (await res.json()) as {
    id: string;
    text?: string;
    state?: string;
    updateTime?: string;
    alternateLink?: string;
  };
  return {
    id: a.id,
    courseId,
    text: a.text || cleanText,
    state: a.state || 'PUBLISHED',
    updateTime: a.updateTime || '',
    alternateLink: a.alternateLink || '',
  };
}

export async function deleteCourseAnnouncement(
  accessToken: string,
  courseId: string,
  announcementId: string,
): Promise<void> {
  const safeCourse = sanitizeCourseId(courseId);
  const safeAnn = encodeURIComponent(announcementId.trim());
  await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeCourse}/announcements/${safeAnn}`,
    accessToken,
    { method: 'DELETE' },
  );
}

export async function listCourseWork(
  accessToken: string,
  courseId: string,
): Promise<ClassroomCourseWork[]> {
  const safeId = sanitizeCourseId(courseId);
  const res = await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeId}/courseWork?pageSize=20`,
    accessToken,
  );
  const data = (await res.json()) as {
    courseWork?: Array<{
      id: string;
      courseId?: string;
      title?: string;
      description?: string;
      state?: string;
      maxPoints?: number;
      dueDate?: { year?: number; month?: number; day?: number };
      alternateLink?: string;
    }>;
  };
  return (data.courseWork || []).map((w) => ({
    id: w.id,
    courseId: w.courseId || courseId,
    title: w.title || 'Задание без названия',
    description: w.description || '',
    state: w.state || 'PUBLISHED',
    maxPoints: w.maxPoints,
    dueDateLabel: formatClassroomDueDate(w.dueDate),
    alternateLink: w.alternateLink || '',
  }));
}

export async function createCourseWork(
  accessToken: string,
  courseId: string,
  input: { title: string; description: string; maxPoints?: number; inviteUrl?: string },
): Promise<ClassroomCourseWork> {
  const safeId = sanitizeCourseId(courseId);
  const payload = buildClassroomAssignmentPayload(input);
  const res = await workspaceFetch(`${CLASSROOM_API}/courses/${safeId}/courseWork`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
  });
  const w = (await res.json()) as {
    id: string;
    title?: string;
    description?: string;
    state?: string;
    maxPoints?: number;
    alternateLink?: string;
  };
  return {
    id: w.id,
    courseId,
    title: w.title || input.title,
    description: w.description || input.description,
    state: w.state || 'PUBLISHED',
    maxPoints: w.maxPoints,
    dueDateLabel: '',
    alternateLink: w.alternateLink || '',
  };
}

export async function deleteCourseWork(
  accessToken: string,
  courseId: string,
  workId: string,
): Promise<void> {
  const safeCourse = sanitizeCourseId(courseId);
  const safeWork = encodeURIComponent(workId.trim());
  await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeCourse}/courseWork/${safeWork}`,
    accessToken,
    { method: 'DELETE' },
  );
}

export async function listCourseWorkMaterials(
  accessToken: string,
  courseId: string,
): Promise<ClassroomCourseWorkMaterial[]> {
  const safeId = sanitizeCourseId(courseId);
  const res = await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeId}/courseWorkMaterials?pageSize=20`,
    accessToken,
  );
  const data = (await res.json()) as {
    courseWorkMaterial?: Array<{
      id: string;
      courseId?: string;
      title?: string;
      description?: string;
      state?: string;
      updateTime?: string;
      alternateLink?: string;
    }>;
  };
  return (data.courseWorkMaterial || []).map((m) => ({
    id: m.id,
    courseId: m.courseId || courseId,
    title: m.title || 'Материал',
    description: m.description || '',
    state: m.state || 'PUBLISHED',
    updateTime: m.updateTime || '',
    alternateLink: m.alternateLink || '',
  }));
}

export async function createCourseWorkMaterial(
  accessToken: string,
  courseId: string,
  title: string,
  description: string,
  inviteUrl?: string,
): Promise<ClassroomCourseWorkMaterial> {
  const cleanTitle = title.trim().slice(0, 120);
  if (!cleanTitle) throw new Error('Введите название учебного материала.');
  const safeId = sanitizeCourseId(courseId);
  const payload: Record<string, unknown> = {
    title: cleanTitle,
    description: description.trim().slice(0, 3000),
    state: 'PUBLISHED',
  };
  const cleanUrl = inviteUrl?.trim();
  if (cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
    payload.materials = [{ link: { url: cleanUrl, title: 'Ссылка на мир Minecraft' } }];
  }
  const res = await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeId}/courseWorkMaterials`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload),
    },
  );
  const m = (await res.json()) as {
    id: string;
    title?: string;
    description?: string;
    state?: string;
    updateTime?: string;
    alternateLink?: string;
  };
  return {
    id: m.id,
    courseId,
    title: m.title || cleanTitle,
    description: m.description || description,
    state: m.state || 'PUBLISHED',
    updateTime: m.updateTime || '',
    alternateLink: m.alternateLink || '',
  };
}

export async function listCourseStudents(
  accessToken: string,
  courseId: string,
): Promise<ClassroomStudent[]> {
  const safeId = sanitizeCourseId(courseId);
  const res = await workspaceFetch(
    `${CLASSROOM_API}/courses/${safeId}/students?pageSize=30`,
    accessToken,
  );
  const data = (await res.json()) as {
    students?: Array<{
      userId: string;
      profile?: {
        name?: { fullName?: string };
        emailAddress?: string;
      };
    }>;
  };
  return (data.students || []).map((s) => ({
    userId: s.userId,
    fullName: s.profile?.name?.fullName || `Ученик #${s.userId.slice(0, 6)}`,
    emailAddress: s.profile?.emailAddress || '',
  }));
}
