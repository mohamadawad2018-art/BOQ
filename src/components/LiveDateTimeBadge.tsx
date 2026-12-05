import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';

interface LiveDateTimeBadgeProps {
  compact?: boolean;
}

export const LiveDateTimeBadge: React.FC<LiveDateTimeBadgeProps> = ({ compact = false }) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dayName = now.toLocaleDateString('ar-SA', { weekday: 'long' });
  const dateStr = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const timeStr = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-slate-800/80 bg-[#111827]/90 px-2.5 py-1 text-[11px] text-slate-300 whitespace-nowrap">
        <CalendarDays className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
        <span className="font-semibold text-cyan-300">{dayName}</span>
        <span className="font-num text-slate-200">{dateStr}</span>
        <span aria-hidden="true" className="text-slate-600">|</span>
        <Clock className="h-3 w-3 text-emerald-400 shrink-0" />
        <span className="font-num text-emerald-300 font-semibold">{timeStr}</span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-xl border border-slate-800/80 bg-[#111827]/90 px-3 py-1.5 text-xs text-slate-200 whitespace-nowrap">
      <div className="flex items-center gap-1.5">
        <CalendarDays className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
        <span className="font-bold text-cyan-300">{dayName}</span>
        <span className="font-num text-slate-300">{dateStr}</span>
      </div>
      <span aria-hidden="true" className="text-slate-600">·</span>
      <div className="flex items-center gap-1">
        <Clock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
        <span className="font-num font-bold text-emerald-300">{timeStr}</span>
      </div>
    </div>
  );
};
