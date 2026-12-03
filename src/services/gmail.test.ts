import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeBase64UrlUtf8,
  decodeBase64UrlUtf8,
  encodeMimeHeaderUtf8,
  isValidEmailAddress,
  buildRawMimeEmail,
  extractPlainTextBody,
  buildCoopInviteEmailTemplate,
  buildWorldReportEmailTemplate,
  GmailAuthError,
} from './gmail';

test('encodeBase64UrlUtf8 and decodeBase64UrlUtf8 round-trip Cyrillic and emoji accurately', () => {
  const original = 'Привет, Стив! Сид мира: MINECRAFT-42 ⛏️🌍';
  const encoded = encodeBase64UrlUtf8(original);
  assert.equal(/[+/=]/.test(encoded), false);
  assert.equal(decodeBase64UrlUtf8(encoded), original);
});

test('encodeMimeHeaderUtf8 prevents CRLF injection and RFC2047-encodes non-ASCII subjects', () => {
  assert.equal(encodeMimeHeaderUtf8('Hello World'), 'Hello World');
  assert.equal(encodeMimeHeaderUtf8('Line1\r\nBcc: evil@test.com'), 'Line1 Bcc: evil@test.com');
  const ruEncoded = encodeMimeHeaderUtf8('Приглашение в Minecraft');
  assert.match(ruEncoded, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
});

test('isValidEmailAddress validates standard addresses and rejects injection attempts', () => {
  assert.equal(isValidEmailAddress('player@example.com'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('a@b.com\r\nBcc: x@y.com'), false);
});

test('buildRawMimeEmail produces valid base64url MIME payload and rejects invalid recipient', () => {
  const raw = buildRawMimeEmail({
    to: 'friend@example.com',
    subject: 'Кооп Minecraft',
    body: 'Заходи в комнату SURVIVAL-1!',
  });
  const decoded = decodeBase64UrlUtf8(raw);
  assert.match(decoded, /To: friend@example\.com/);
  assert.match(decoded, /Content-Type: text\/plain; charset="UTF-8"/);
  assert.match(decoded, /Заходи в комнату SURVIVAL-1!/);

  assert.throws(
    () => buildRawMimeEmail({ to: 'bad-email', subject: 'Test', body: 'Hello' }),
    /корректный адрес/,
  );
});

test('extractPlainTextBody prefers text/plain and safely strips HTML fallback', () => {
  const plain = extractPlainTextBody({
    mimeType: 'multipart/alternative',
    parts: [
      { mimeType: 'text/plain', body: { data: encodeBase64UrlUtf8('Чистый текст письма') } },
      { mimeType: 'text/html', body: { data: encodeBase64UrlUtf8('<p>HTML</p>') } },
    ],
  });
  assert.equal(plain, 'Чистый текст письма');

  const htmlOnly = extractPlainTextBody({
    mimeType: 'text/html',
    body: { data: encodeBase64UrlUtf8('<script>alert(1)</script><p>Привет <b>игрок</b>!</p>') },
  });
  assert.equal(htmlOnly.includes('alert(1)'), false);
  assert.match(htmlOnly, /Привет/);
  assert.match(htmlOnly, /игрок/);
});

test('Minecraft email templates include room link, coordinates, stats, and waypoints', () => {
  const ctx = {
    seed: 'MINECRAFT-42',
    mode: 'survival' as const,
    dimension: 'overworld' as const,
    dayCount: 3,
    biome: 'Plains' as const,
    x: 15,
    y: 26,
    z: -42,
    blocksMined: 88,
    blocksPlaced: 34,
    mobsDefeated: 5,
    xpLevel: 3,
    advancementsUnlocked: 2,
    advancementsTotal: 15,
    roomId: 'TEAM-7',
    connectedMultiplayer: true,
    inviteUrl: 'https://example.com/?room=TEAM-7',
    waypoints: [{ id: 'w1', name: 'База', x: 10, y: 24, z: -10, dimension: 'overworld' as const, color: '#22c55e' }],
  };

  const invite = buildCoopInviteEmailTemplate(ctx);
  assert.match(invite.subject, /TEAM-7/);
  assert.match(invite.body, /https:\/\/example\.com\/\?room=TEAM-7/);

  const report = buildWorldReportEmailTemplate(ctx);
  assert.match(report.subject, /MINECRAFT-42/);
  assert.match(report.body, /Добыто блоков: 88/);
  assert.match(report.body, /База: X 10, Y 24, Z -10/);

  const err = new GmailAuthError();
  assert.equal(err.name, 'GmailAuthError');
  assert.match(err.message, /Gmail/);
});
