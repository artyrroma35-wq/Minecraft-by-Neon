import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFormId,
  extractDocPlainText,
  extractSlideSummary,
  buildMinecraftChronicleText,
  buildCalendarEventPayload,
  detectChatNotConfiguredError,
  formatContactSummary,
  sanitizeCourseId,
  formatClassroomDueDate,
  buildClassroomAssignmentPayload,
  WorkspaceAuthError,
  ChatAppNotConfiguredError,
} from './googleWorkspace';
import {
  GOOGLE_SERVICE_LABELS,
  GOOGLE_SERVICE_SCOPES,
  GOOGLE_WORKSPACE_SCOPES,
  type GoogleServiceId,
} from './googleServiceScopes';

test('sanitizeFormId extracts form IDs from URLs and URL-encodes safely', () => {
  assert.equal(
    sanitizeFormId('https://docs.google.com/forms/d/1FAIpQLSeAbCdEfGhIjKlMnOpQrStUvWxYz/edit'),
    '1FAIpQLSeAbCdEfGhIjKlMnOpQrStUvWxYz',
  );
  assert.equal(sanitizeFormId('  abc/../../etc  '), 'abc%2F..%2F..%2Fetc');
});

test('extractDocPlainText joins Google Docs paragraph runs cleanly', () => {
  const text = extractDocPlainText({
    body: {
      content: [
        { paragraph: { elements: [{ textRun: { content: 'Хроника мира\n' } }] } },
        { paragraph: { elements: [{ textRun: { content: 'День 1: построена база.' } }] } },
      ],
    },
  });
  assert.equal(text, 'Хроника мира\nДень 1: построена база.');
});

test('extractSlideSummary extracts slide indices and text previews', () => {
  const summary = extractSlideSummary({
    slides: [
      {
        objectId: 's1',
        pageElements: [
          { shape: { text: { textElements: [{ textRun: { content: 'Мой мир Minecraft' } }] } } },
        ],
      },
      { objectId: 's2', pageElements: [] },
    ],
  });
  assert.equal(summary.length, 2);
  assert.equal(summary[0].previewText, 'Мой мир Minecraft');
  assert.equal(summary[1].previewText, '(Пустой слайд)');
});

test('buildCalendarEventPayload computes end time from duration and rejects invalid dates', () => {
  const ev = buildCalendarEventPayload({
    summary: 'Рейд на Дракона Энда',
    description: 'Комната SURVIVAL-1',
    startIso: '2026-12-01T18:00:00.000Z',
    durationMinutes: 90,
  });
  assert.equal(ev.summary, 'Рейд на Дракона Энда');
  assert.equal(ev.start.dateTime, '2026-12-01T18:00:00.000Z');
  assert.equal(ev.end.dateTime, '2026-12-01T19:30:00.000Z');

  assert.throws(
    () => buildCalendarEventPayload({ summary: 'Test', description: '', startIso: 'not-a-date' }),
    /корректную дату/,
  );
});

test('buildMinecraftChronicleText includes seed, stats, room link, and waypoints', () => {
  const text = buildMinecraftChronicleText({
    seed: 'MINECRAFT-42',
    mode: 'survival',
    dimension: 'overworld',
    dayCount: 4,
    biome: 'Plains',
    x: 12,
    y: 25,
    z: -7,
    blocksMined: 55,
    blocksPlaced: 21,
    mobsDefeated: 3,
    xpLevel: 2,
    advancementsUnlocked: 1,
    advancementsTotal: 15,
    roomId: 'TEAM-1',
    inviteUrl: 'https://example.com/?room=TEAM-1',
    waypoints: [{ id: 'w1', name: 'Дом', x: 5, y: 24, z: 5, dimension: 'overworld', color: '#22c55e' }],
  });
  assert.match(text, /MINECRAFT-42/);
  assert.match(text, /TEAM-1/);
  assert.match(text, /Дом — X 5, Y 24, Z 5/);
});

test('detectChatNotConfiguredError and formatContactSummary work accurately', () => {
  assert.equal(detectChatNotConfiguredError(404, 'Google Chat app not found. To create a Chat app...'), true);
  assert.equal(detectChatNotConfiguredError(500, 'Internal error'), false);

  const contact = formatContactSummary({
    resourceName: 'people/c123',
    names: [{ displayName: 'Алекс Крафтер' }],
    emailAddresses: [{ value: 'alex@example.com' }],
    phoneNumbers: [{ value: '+79990001122' }],
    organizations: [{ name: 'Minecraft Guild' }],
  });
  assert.equal(contact.displayName, 'Алекс Крафтер');
  assert.equal(contact.email, 'alex@example.com');
  assert.equal(contact.organization, 'Minecraft Guild');

  assert.equal(new WorkspaceAuthError().name, 'WorkspaceAuthError');
  assert.match(new ChatAppNotConfiguredError().consoleUrl, /chat\.googleapis\.com/);
});

test('Google Classroom helpers sanitize course IDs, format due dates, and validate assignment payloads', () => {
  assert.equal(sanitizeCourseId(' 123456/bad '), '123456%2Fbad');
  assert.equal(formatClassroomDueDate({ year: 2026, month: 5, day: 9 }), '09.05.2026');
  assert.equal(formatClassroomDueDate(undefined), '');

  const payload = buildClassroomAssignmentPayload({
    title: 'Построить замок из булыжника',
    description: 'Сид MINECRAFT-42',
    maxPoints: 100,
    inviteUrl: 'https://example.com/?room=CLASS-1',
  });
  assert.equal(payload.title, 'Построить замок из булыжника');
  assert.equal(payload.workType, 'ASSIGNMENT');
  assert.equal(payload.maxPoints, 100);
  assert.ok(Array.isArray(payload.materials));

  assert.throws(
    () => buildClassroomAssignmentPayload({ title: '   ', description: 'empty' }),
    /название задания/,
  );
});

test('per-service Google OAuth scopes are isolated and every scope is provisioned', () => {
  const provisioned = new Set<string>(GOOGLE_WORKSPACE_SCOPES);
  const serviceIds = Object.keys(GOOGLE_SERVICE_SCOPES) as GoogleServiceId[];
  assert.equal(serviceIds.length, 13);
  for (const id of serviceIds) {
    const scopes = GOOGLE_SERVICE_SCOPES[id];
    assert.ok(scopes.length >= 1, `Service ${id} must declare at least 1 scope`);
    assert.ok(scopes.length < 10, `Service ${id} must stay narrowly scoped`);
    assert.ok(GOOGLE_SERVICE_LABELS[id].length > 0);
    for (const s of scopes) {
      assert.ok(provisioned.has(s), `Scope ${s} for ${id} must exist in GOOGLE_WORKSPACE_SCOPES`);
    }
  }
  assert.ok(!GOOGLE_SERVICE_SCOPES.calendar.some((s) => s.includes('gmail')));
  assert.ok(!GOOGLE_SERVICE_SCOPES.gmail.some((s) => s.includes('classroom')));
  assert.ok(!GOOGLE_SERVICE_SCOPES.drive.some((s) => s.includes('calendar')));
});
