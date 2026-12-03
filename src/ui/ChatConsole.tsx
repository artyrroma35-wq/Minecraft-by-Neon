import React, { useEffect, useRef, useState } from 'react';
import { Send, Terminal, X } from 'lucide-react';
import { matchSlashCommands } from '../core/commands';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

interface ChatConsoleProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  initialValue?: string;
  onClose: () => void;
}

const QUICK_COMMANDS = ['/help', '/overdrive', '/summon boss', '/build spire', '/event aether_aurora'];

export const ChatConsole: React.FC<ChatConsoleProps> = ({
  snap,
  engineRef,
  initialValue = '',
  onClose,
}) => {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const suggestions = matchSlashCommands(value).slice(0, 6);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed) {
      engineRef.current?.submitChatOrCommand(trimmed);
    }
    setValue('');
    onClose();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 flex justify-start p-4">
      <div className="obsidian-panel-solid flex w-full max-w-[540px] flex-col gap-2.5 rounded-sm p-3.5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-cyan-300 uppercase">
            <Terminal className="h-3.5 w-3.5" />
            <span>Консоль и Чат (20 команд)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-slate-400 hover:text-white"
            aria-label="Закрыть чат"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* History */}
        <div className="flex max-h-40 flex-col gap-1 overflow-y-auto pr-1 text-xs">
          {snap.chat.slice(-12).map((m) => (
            <div key={m.id} className="leading-snug text-slate-200">
              <span
                className="mr-1.5 font-semibold"
                style={{ color: m.accentHex ?? (m.system ? '#38bdf8' : '#34d399') }}
              >
                {m.sender}:
              </span>
              <span>{m.text}</span>
            </div>
          ))}
        </div>

        {/* Slash Autocomplete */}
        {suggestions.length > 0 && (
          <div className="flex flex-col gap-1 rounded-xs border border-slate-800 bg-slate-950 p-1.5">
            {suggestions.map((s) => (
              <button
                key={s.command}
                type="button"
                onClick={() => {
                  setValue(`${s.command} `);
                  inputRef.current?.focus();
                }}
                className="flex cursor-pointer items-center justify-between rounded-xs px-2 py-1 text-left text-xs hover:bg-slate-800"
              >
                <span className="font-mono-num font-bold text-cyan-300">{s.usage}</span>
                <span className="truncate pl-3 text-[11px] text-slate-400">{s.descRu}</span>
              </button>
            ))}
          </div>
        )}

        {/* Quick Chips */}
        <div className="flex flex-wrap gap-1">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => {
                engineRef.current?.submitChatOrCommand(cmd);
                onClose();
              }}
              className="font-mono-num cursor-pointer rounded-xs border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-400 hover:text-cyan-200"
            >
              {cmd}
            </button>
          ))}
        </div>

        {/* Input */}
        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && suggestions.length > 0) {
                e.preventDefault();
                setValue(`${suggestions[0].command} `);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Введите сообщение или /команду..."
            className="font-mono-num flex-1 rounded-xs border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            className="bevel-primary flex cursor-pointer items-center gap-1.5 rounded-xs px-3.5 py-2 text-xs font-bold text-slate-950"
          >
            <Send className="h-3.5 w-3.5" />
            Ввод
          </button>
        </form>
      </div>
    </div>
  );
};
