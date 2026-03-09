import { useRef, useEffect } from 'react';

export interface LogEntry {
  msg: string;
  tag: 'info' | 'ok' | 'warn' | 'err';
}

const TAG_LABELS: Record<string, string> = {
  info: 'INFO', ok: ' OK ', warn: 'WARN', err: 'ERR!',
};

export default function LogPanel({ entries }: { entries: LogEntry[] }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [entries]);

  if (entries.length === 0) return null;

  return (
    <div className="log-container" ref={ref}>
      {entries.map((entry, i) => (
        <div key={i} className="log-line">
          <span className={`log-tag ${entry.tag}`}>[{TAG_LABELS[entry.tag]}]</span>
          <span className="log-msg">{entry.msg}</span>
        </div>
      ))}
    </div>
  );
}
