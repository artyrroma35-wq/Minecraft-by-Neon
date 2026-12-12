import { useEffect, useMemo, useRef, useState } from 'react';
import { getChatAutocompleteSuggestions, navigateCommandHistory } from '../game/debugHud';
import { ChatMessage } from '../game/multiplayerProtocol';

interface ChatConsoleProps {
  open: boolean;
  messages: ChatMessage[];
  onSubmit: (text: string) => void;
  onClose: () => void;
}

const QUICK_COMMANDS = [
  { label: '/help', cmd: '/help' },
  { label: 'Пагода', cmd: '/build pagoda' },
  { label: 'Обсерватория', cmd: '/build observatory' },
  { label: 'Пирамида', cmd: '/pyramid sandstone 7' },
  { label: 'Замок', cmd: '/build castle' },
  { label: '/undo', cmd: '/undo' },
  { label: 'Золотой LUT', cmd: '/grade golden' },
  { label: 'Шейдер Neo', cmd: '/shader neo' },
  { label: 'Сводка мира', cmd: '/worldinfo' },
];

export function ChatConsole({ open, messages, onSubmit, onClose }: ChatConsoleProps) {
  const [text, setText] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState(-1);
  const draftRef = useRef('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const visibleMessages = open ? messages.slice(-10) : messages.slice(-3);

  const suggestions = useMemo(
    () => (open ? getChatAutocompleteSuggestions(text, 5) : []),
    [open, text],
  );

  useEffect(() => {
    if (open) {
      setHistoryCursor(-1);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  if (!open && visibleMessages.length === 0) return null;

  const handleSend = () => {
    const trimmed = text.trim();
    if (trimmed) {
      setHistory((prev) => (prev[prev.length - 1] === trimmed ? prev : [...prev, trimmed].slice(-40)));
      onSubmit(trimmed);
      setText('');
      draftRef.current = '';
      setHistoryCursor(-1);
    }
    onClose();
  };

  const applySuggestion = (command: string) => {
    const needsArg =
      command === '/tp' ||
      command === '/give' ||
      command === '/time' ||
      command === '/weather' ||
      command === '/gamemode' ||
      command === '/difficulty' ||
      command === '/gamerule' ||
      command === '/effect' ||
      command === '/build' ||
      command === '/fill' ||
      command === '/sphere' ||
      command === '/pyramid' ||
      command === '/shader' ||
      command === '/grade' ||
      command === '/kit' ||
      command === '/xp' ||
      command === '/summon' ||
      command === '/dim' ||
      command === '/waypoint';
    setText(needsArg ? `${command} ` : command);
    setHistoryCursor(-1);
    inputRef.current?.focus();
  };

  return (
    <div
      className={`fixed left-3 bottom-[122px] z-30 w-[min(480px,calc(100vw-24px))] ${
        open ? 'block pointer-events-auto' : 'hidden sm:block pointer-events-none'
      }`}
    >
      {/* Message feed */}
      <div className="flex flex-col gap-1 mb-1.5">
        {visibleMessages.map((msg) => {
          const accent =
            msg.color ?? (msg.kind === 'system' ? '#38bdf8' : msg.kind === 'command' ? '#c084fc' : '#facc15');
          return (
            <div
              key={msg.id}
              className="bg-black/65 border-l-2 px-2.5 py-1 text-xs leading-snug text-white shadow-sm"
              style={{ borderLeftColor: accent }}
            >
              <span className="font-bold mr-1.5" style={{ color: accent }}>
                {msg.kind === 'system' || msg.kind === 'command' ? `[${msg.sender}]` : `<${msg.sender}>`}
              </span>
              <span className="text-[#f1f5f9] break-words">{msg.text}</span>
            </div>
          );
        })}
      </div>

      {/* Input box when active */}
      {open && (
        <div className="bg-[#12151c]/95 border-2 border-[#475569] p-2 shadow-xl">
          {/* Live slash-command autocomplete bar */}
          {suggestions.length > 0 && (
            <div className="flex flex-col gap-0.5 mb-1.5 bg-black/75 border border-white/15 p-1">
              {suggestions.map((s, idx) => (
                <button
                  key={s.command}
                  type="button"
                  onClick={() => applySuggestion(s.command)}
                  className={`flex items-center justify-between gap-2 px-1.5 py-0.5 text-left text-[11px] cursor-pointer ${
                    idx === 0 ? 'bg-[#1e3a5f] text-white' : 'hover:bg-white/10 text-[#cbd5e1]'
                  }`}
                >
                  <span className="font-mono text-[#7dd3fc]">{s.usage}</span>
                  <span className="text-[10px] text-[#94a3b8] truncate">{s.description}</span>
                </button>
              ))}
              <div className="text-[9px] text-[#64748b] px-1.5 pt-0.5">
                Tab — автодополнение · ↑/↓ — история команд
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1 mb-1.5">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q.cmd}
                type="button"
                onClick={() => {
                  onSubmit(q.cmd);
                  onClose();
                }}
                className="bg-[#1e293b] hover:bg-[#334155] border border-white/15 px-1.5 py-0.5 text-[10px] text-[#cbd5e1] cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setHistoryCursor(-1);
                draftRef.current = e.target.value;
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                } else if (e.key === 'Tab' && suggestions.length > 0) {
                  e.preventDefault();
                  applySuggestion(suggestions[0].command);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (historyCursor === -1) draftRef.current = text;
                  const next = navigateCommandHistory(history, historyCursor, 'up', draftRef.current);
                  setHistoryCursor(next.cursor);
                  setText(next.value);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = navigateCommandHistory(history, historyCursor, 'down', draftRef.current);
                  setHistoryCursor(next.cursor);
                  setText(next.value);
                }
              }}
              placeholder="Сообщение или команда (/help, /seed, /heal, /give, /tp)..."
              className="flex-1 bg-black/80 border border-white/25 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#4ade80]"
            />
            <button
              type="button"
              onClick={handleSend}
              className="mc-btn mc-btn-primary px-3 py-1 font-pixel text-[11px] cursor-pointer"
            >
              Отпр.
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
