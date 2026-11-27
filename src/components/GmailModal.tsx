import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearServiceAccessToken,
  signInToGoogleService,
} from '../firebase';
import {
  buildCoopInviteEmailTemplate,
  buildWorldReportEmailTemplate,
  createGmailDraft,
  getGmailMessageDetail,
  GmailAuthError,
  isValidEmailAddress,
  listGmailMessages,
  markGmailMessageRead,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageDetail,
  type GmailMessageSummary,
  type GmailWorldContext,
} from '../services/gmail';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GmailModalProps {
  authUser: User | null;
  accessToken: string | null;
  worldContext: GmailWorldContext;
  initialRecipient?: string;
  onBackToIntegrations?: () => void;
  onClose: () => void;
}

type GmailTab = 'inbox' | 'compose';
type InboxFilter = 'INBOX' | 'SENT' | 'UNREAD' | 'ALL';

type PendingGmailAction =
  | { kind: 'send'; to: string; subject: string; body: string }
  | { kind: 'draft'; to: string; subject: string; body: string }
  | { kind: 'trash'; message: GmailMessageSummary };

function extractSenderEmail(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  if (match && isValidEmailAddress(match[1])) return match[1];
  const trimmed = fromHeader.trim();
  return isValidEmailAddress(trimmed) ? trimmed : '';
}

function formatShortDate(rawDate: string): string {
  if (!rawDate) return '';
  try {
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return rawDate.slice(0, 16);
    return parsed.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return rawDate.slice(0, 16);
  }
}

export function GmailModal({
  authUser,
  accessToken,
  worldContext,
  initialRecipient,
  onBackToIntegrations,
  onClose,
}: GmailModalProps) {
  const [activeTab, setActiveTab] = useState<GmailTab>(() =>
    initialRecipient && initialRecipient.trim().length > 0 ? 'compose' : 'inbox',
  );
  const [filter, setFilter] = useState<InboxFilter>('INBOX');
  const [searchText, setSearchText] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);

  const [composeTo, setComposeTo] = useState(() => initialRecipient?.trim() ?? '');
  const [composeSubject, setComposeSubject] = useState(() => buildCoopInviteEmailTemplate(worldContext).subject);
  const [composeBody, setComposeBody] = useState(() => buildCoopInviteEmailTemplate(worldContext).body);

  const [signingIn, setSigningIn] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingGmailAction | null>(null);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof GmailAuthError) {
      clearServiceAccessToken('gmail');
      setErrorMessage(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setErrorMessage(msg || 'Произошла ошибка при обращении к Gmail.');
  }, []);

  const refreshInbox = useCallback(
    async (token: string, nextFilter = filter, nextSearch = searchText) => {
      setLoadingList(true);
      setErrorMessage(null);
      try {
        const list = await listGmailMessages(token, {
          labelId: nextFilter,
          query: nextSearch,
          maxResults: 15,
        });
        setMessages(list);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingList(false);
      }
    },
    [filter, handleApiError, searchText],
  );

  useEffect(() => {
    if (accessToken) {
      void refreshInbox(accessToken, filter, searchText);
    } else {
      setMessages([]);
      setSelectedMessage(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInToGoogleService('gmail');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage('Не удалось войти в Gmail. Разрешите всплывающие окна и попробуйте снова.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = () => {
    clearServiceAccessToken('gmail');
    setMessages([]);
    setSelectedMessage(null);
    setStatusMessage(null);
  };

  const handleFilterChange = (next: InboxFilter) => {
    setFilter(next);
    setSelectedMessage(null);
    if (accessToken) {
      void refreshInbox(accessToken, next, searchText);
    }
  };

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    if (!accessToken) return;
    setLoadingDetail(true);
    setErrorMessage(null);
    try {
      const detail = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedMessage(detail);
      if (detail.unread) {
        void markGmailMessageRead(accessToken, msg.id).then(() => {
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, unread: false } : m)));
        });
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleReply = (msg: GmailMessageDetail) => {
    const replyEmail = extractSenderEmail(msg.from);
    setComposeTo(replyEmail);
    setComposeSubject(msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`);
    setComposeBody(`\n\n--- Исходное письмо от ${msg.from} ---\n${msg.bodyText.slice(0, 600)}`);
    setActiveTab('compose');
  };

  const applyCoopTemplate = () => {
    const tpl = buildCoopInviteEmailTemplate(worldContext);
    setComposeSubject(tpl.subject);
    setComposeBody(tpl.body);
    setStatusMessage('Подставлен шаблон приглашения в кооперативный мир.');
  };

  const applyReportTemplate = () => {
    const tpl = buildWorldReportEmailTemplate(worldContext);
    setComposeSubject(tpl.subject);
    setComposeBody(tpl.body);
    setStatusMessage('Подставлен отчёт о текущем мире и метках координат.');
  };

  const requestSendEmail = () => {
    setErrorMessage(null);
    if (!isValidEmailAddress(composeTo)) {
      setErrorMessage('Введите корректный email получателя (например, friend@gmail.com).');
      return;
    }
    if (!composeSubject.trim() || !composeBody.trim()) {
      setErrorMessage('Заполните тему и текст письма перед отправкой.');
      return;
    }
    setPendingConfirm({
      kind: 'send',
      to: composeTo.trim(),
      subject: composeSubject.trim(),
      body: composeBody,
    });
  };

  const requestSaveDraft = () => {
    setErrorMessage(null);
    if (!isValidEmailAddress(composeTo)) {
      setErrorMessage('Укажите корректный email получателя для сохранения черновика.');
      return;
    }
    setPendingConfirm({
      kind: 'draft',
      to: composeTo.trim(),
      subject: composeSubject.trim() || 'Черновик из Minecraft',
      body: composeBody,
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm || !accessToken) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusyAction(action.kind);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (action.kind === 'send') {
        await sendGmailMessage(accessToken, {
          to: action.to,
          subject: action.subject,
          body: action.body,
        });
        setStatusMessage(`Письмо «${action.subject}» отправлено на ${action.to}!`);
        setComposeTo('');
      } else if (action.kind === 'draft') {
        await createGmailDraft(accessToken, {
          to: action.to,
          subject: action.subject,
          body: action.body,
        });
        setStatusMessage(`Черновик «${action.subject}» сохранён в Gmail.`);
      } else if (action.kind === 'trash') {
        await trashGmailMessage(accessToken, action.message.id);
        setMessages((prev) => prev.filter((m) => m.id !== action.message.id));
        if (selectedMessage?.id === action.message.id) {
          setSelectedMessage(null);
        }
        setStatusMessage(`Письмо «${action.message.subject}» перемещено в корзину.`);
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pendingConfirm) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Gmail — Почта и приглашения"
    >
      <div
        className="mc-panel-dark relative w-full max-w-[740px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="gmail-modal"
      >
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Gmail · Почта и приглашения
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">
              Отправляйте приглашения в кооператив и отчёты о мире друзьям, читайте входящие прямо из Minecraft
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onBackToIntegrations && (
              <button
                type="button"
                data-testid="gmail-back-integrations-btn"
                onClick={onBackToIntegrations}
                className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
              >
                ← Интеграции
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="mb-3 bg-[#7f1d1d]/80 border-2 border-[#ef4444] px-3 py-2 text-xs text-[#fecaca]">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 bg-[#14532d]/80 border-2 border-[#22c55e] px-3 py-2 text-xs text-[#dcfce7]">
            {statusMessage}
          </div>
        )}

        {!accessToken ? (
          <div className="bg-[#1e293b]/90 border-2 border-[#ef4444]/60 p-4 flex flex-col items-center gap-3.5 text-center">
            <div className="text-xs text-[#e2e8f0] leading-relaxed max-w-[500px]">
              Войдите отдельно в <strong>Gmail</strong>, чтобы отправлять друзьям приглашения в кооперативную комнату и отчёты о мире, сохранять черновики и читать входящие. Запрашиваются только права Gmail.
            </div>
            <GoogleSignInButton
              testId="gmail-google-signin-btn"
              label="Войти в Gmail"
              loading={signingIn}
              onClick={() => void handleGoogleSignIn()}
            />
          </div>
        ) : (
          <>
            {/* Connected Account Bar + Tab Switcher */}
            <div className="mb-3 bg-[#1e293b]/80 border border-white/15 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#ef4444] shrink-0" />
                <span className="text-[#e2e8f0] truncate">
                  Gmail:{' '}
                  <strong className="text-white">{authUser?.email || authUser?.displayName || 'Подключено'}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('inbox')}
                  className={`${activeTab === 'inbox' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[10px] cursor-pointer`}
                >
                  Входящие
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('compose')}
                  className={`${activeTab === 'compose' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[10px] cursor-pointer`}
                >
                  Написать
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer ml-1"
                >
                  Выйти
                </button>
              </div>
            </div>

            {activeTab === 'inbox' ? (
              <div className="flex flex-col gap-3">
                {/* Search & Label Filters */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex gap-1.5 flex-1">
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void refreshInbox(accessToken, filter, searchText);
                      }}
                      placeholder="Поиск писем (например, Minecraft)..."
                      aria-label="Поиск писем Gmail"
                      className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#ef4444]"
                    />
                    <button
                      type="button"
                      disabled={loadingList}
                      onClick={() => void refreshInbox(accessToken, filter, searchText)}
                      className="mc-btn px-3 py-1.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                    >
                      {loadingList ? '...' : 'Найти'}
                    </button>
                  </div>
                  <div className="flex gap-1">
                    {(
                      [
                        ['INBOX', 'Входящие'],
                        ['UNREAD', 'Новые'],
                        ['SENT', 'Отправл.'],
                        ['ALL', 'Все'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleFilterChange(id)}
                        className={`${filter === id ? 'mc-btn-primary' : 'mc-btn'} px-2 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected Message Reader */}
                {selectedMessage && (
                  <div className="bg-[#141821] border-2 border-[#ef4444]/50 p-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2">
                      <div className="min-w-0">
                        <div className="font-pixel text-xs text-white break-words">{selectedMessage.subject}</div>
                        <div className="text-[11px] text-[#94a3b8] truncate">
                          От: {selectedMessage.from} · {formatShortDate(selectedMessage.date)}
                        </div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReply(selectedMessage)}
                          className="mc-btn-primary px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                        >
                          Ответить
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingConfirm({ kind: 'trash', message: selectedMessage })}
                          className="mc-btn px-2.5 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer"
                        >
                          В корзину
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMessage(null)}
                          className="mc-btn px-2 py-1 font-pixel text-[10px] cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs text-[#e2e8f0] max-h-[190px] overflow-y-auto leading-relaxed">
                      {loadingDetail ? 'Загрузка текста письма...' : selectedMessage.bodyText || '(Пустое письмо)'}
                    </pre>
                  </div>
                )}

                {/* Messages List */}
                <div className="max-h-[260px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {loadingList && messages.length === 0 ? (
                    <div className="text-center py-6 text-xs text-[#94a3b8]">Загрузка писем Gmail...</div>
                  ) : messages.length === 0 ? (
                    <div className="text-center py-6 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      Писем не найдено.
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isOpen = selectedMessage?.id === msg.id;
                      return (
                        <div
                          key={msg.id}
                          className={`px-3 py-2 border flex items-center justify-between gap-2 ${
                            isOpen
                              ? 'bg-[#7f1d1d]/30 border-[#ef4444]/70'
                              : msg.unread
                                ? 'bg-[#1e2433] border-white/25'
                                : 'bg-[#1a1d24] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {msg.unread && <span className="w-2 h-2 bg-[#38bdf8] shrink-0" />}
                              <span className="text-xs font-medium text-white truncate">{msg.subject}</span>
                            </div>
                            <div className="text-[10px] text-[#94a3b8] truncate">
                              {msg.from} · {formatShortDate(msg.date)}
                            </div>
                            <div className="text-[11px] text-[#cbd5e1] truncate mt-0.5">{msg.snippet}</div>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={loadingDetail}
                              onClick={() => void handleOpenMessage(msg)}
                              className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                            >
                              Открыть
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setPendingConfirm({ kind: 'trash', message: msg })}
                              className="mc-btn px-2 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer disabled:opacity-60"
                              aria-label={`Переместить в корзину: ${msg.subject}`}
                              title="Переместить в корзину"
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              /* Compose Email Tab */
              <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-pixel text-xs text-[#fca5a5]">Новое письмо Gmail</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={applyCoopTemplate}
                      className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                    >
                      Шаблон: Приглашение в кооп
                    </button>
                    <button
                      type="button"
                      onClick={applyReportTemplate}
                      className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                    >
                      Шаблон: Отчёт о мире
                    </button>
                  </div>
                </div>

                <label className="flex flex-col gap-1 text-[11px] text-[#cbd5e1]">
                  Кому (Email получателя)
                  <input
                    type="email"
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                    placeholder="friend@gmail.com"
                    className="bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#ef4444]"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-[#cbd5e1]">
                  Тема письма
                  <input
                    type="text"
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    maxLength={140}
                    placeholder="Тема письма..."
                    className="bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#ef4444]"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-[#cbd5e1]">
                  Текст письма
                  <textarea
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    rows={7}
                    className="bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#ef4444] resize-y"
                  />
                </label>

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="gmail-save-draft-btn"
                    disabled={busyAction !== null}
                    onClick={requestSaveDraft}
                    className="mc-btn px-3.5 py-2 font-pixel text-xs cursor-pointer disabled:opacity-60"
                  >
                    {busyAction === 'draft' ? 'Сохранение...' : 'Сохранить черновик'}
                  </button>
                  <button
                    type="button"
                    data-testid="gmail-send-btn"
                    disabled={busyAction !== null}
                    onClick={requestSendEmail}
                    className="mc-btn-primary px-4 py-2 font-pixel text-xs cursor-pointer disabled:opacity-60"
                  >
                    {busyAction === 'send' ? 'Отправка...' : 'Отправить письмо'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Mandatory Explicit Confirmation Dialog before ANY Gmail send, draft creation, or trash */}
        {pendingConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="Подтверждение действия Gmail"
            data-testid="gmail-confirm-dialog"
          >
            <div className="mc-panel-dark w-full max-w-[450px] p-4 border-2 border-[#f59e0b] text-white">
              <h3 className="font-pixel text-sm text-[#fde047] mb-2">
                {pendingConfirm.kind === 'send' && 'Подтвердите отправку письма'}
                {pendingConfirm.kind === 'draft' && 'Сохранить черновик в Gmail?'}
                {pendingConfirm.kind === 'trash' && 'Переместить письмо в корзину?'}
              </h3>
              <p className="text-xs text-[#e2e8f0] leading-relaxed mb-4 break-words">
                {pendingConfirm.kind === 'send' && (
                  <>
                    Отправить письмо получателю <strong>{pendingConfirm.to}</strong> с темой{' '}
                    <strong>«{pendingConfirm.subject}»</strong> от имени вашего аккаунта Gmail?
                  </>
                )}
                {pendingConfirm.kind === 'draft' && (
                  <>
                    Создать черновик для <strong>{pendingConfirm.to}</strong> с темой{' '}
                    <strong>«{pendingConfirm.subject}»</strong> в вашем Gmail?
                  </>
                )}
                {pendingConfirm.kind === 'trash' && (
                  <>
                    Переместить письмо <strong>«{pendingConfirm.message.subject}»</strong> (от{' '}
                    {pendingConfirm.message.from}) в корзину Gmail?
                  </>
                )}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  data-testid="gmail-confirm-accept-btn"
                  onClick={() => void executeConfirmedAction()}
                  className="mc-btn-primary px-3.5 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  {pendingConfirm.kind === 'send'
                    ? 'Отправить'
                    : pendingConfirm.kind === 'draft'
                      ? 'Сохранить'
                      : 'В корзину'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
