import { useEffect, useRef, useState } from 'react';
import { ChatMessage } from '../game/multiplayerProtocol';

interface ChatConsoleProps {
  open: boolean;
  messages: ChatMessage[];
  onSubmit: (text: string) => void;
  onClose: () => void;
}

const QUICK_COMMANDS = [
  { label: '/help', cmd: '/help' },
  { label: 'Незерит меч', cmd: '/give netherite_sword 1' },
  { label: 'Тотем', cmd: '/give totem 1' },
  { label: 'Трезубец', cmd: '/give trident 1' },
  { label: 'Рейд', cmd: '/raid' },
  { label: 'Закат', cmd: '/time sunset' },
  { label: 'Структуры', cmd: '/locate' },
];

export function ChatConsole({ open, messages, onSubmit, onClose }: ChatConsoleProps) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const visibleMessages = open ? messages.slice(-10) : messages.slice(-3);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  if (!open && visibleMessages.length === 0) return null;

  const handleSend = () => {
    const trimmed = text.trim();
    if (trimmed) {
      onSubmit(trimmed);
      setText('');
    }
    onClose();
  };

  return (
    <div
      className={`fixed left-3 bottom-[122px] z-30 w-[min(460px,calc(100vw-24px))] ${
        open ? 'pointer-events-auto' : 'pointer-events-none'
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
              className="bg-black/62 border-l-2 px-2.5 py-1 text-xs leading-snug text-white shadow-sm"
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
          <div className="flex flex-wrap gap-1 mb-1.5">
            {QUICK_COMMANDS.map((q) => (
              <button
                key={q.cmd}
                type="button"
                onClick={() => {
                  onSubmit(q.cmd);
                  onClose();
                }}
                className="bg-[#1e293b] hover:bg-[#334155] border border-white/15 px-1.5 py-0.5 text-[10px] text-[#cbd5e1]"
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
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                }
              }}
              placeholder="Сообщение или команда (/help, /give, /tp, /raid)..."
              className="flex-1 bg-black/80 border border-white/25 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#4ade80]"
            />
            <button
              type="button"
              onClick={handleSend}
              className="mc-btn mc-btn-primary px-3 py-1 font-pixel text-[11px]"
            >
              Отпр.
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
