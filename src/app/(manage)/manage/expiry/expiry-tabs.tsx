'use client';

import { useState } from 'react';
import DailyView from './daily-view';
import ForecastView from './forecast-view';

/** Two ways in: the branch's daily stock file, or the weekly forecast from purchases. */
export default function ExpiryTabs({ manager }: { manager: boolean }) {
  const [tab, setTab] = useState<'daily' | 'forecast'>('daily');
  const btn = (on: boolean) =>
    `rounded-xl border-2 px-4 py-2 text-base font-semibold ${on ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong'}`;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn(tab === 'daily')} onClick={() => setTab('daily')}>
          📅 დღიური ნაშთი ვადებით
        </button>
        <button
          type="button"
          className={btn(tab === 'forecast')}
          onClick={() => setTab('forecast')}
        >
          📊 პროგნოზი შესყიდვებიდან
        </button>
      </div>
      {/* Both stay mounted, so switching tabs keeps what was loaded. */}
      <div hidden={tab !== 'daily'}>
        <DailyView manager={manager} />
      </div>
      <div hidden={tab !== 'forecast'}>
        <ForecastView manager={manager} />
      </div>
    </div>
  );
}
