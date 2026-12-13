import { useEffect, useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { joinReportText, splitReportText, type ReportTextParts } from '@/lib/report-editor-text';

/** Keeps editing spaces locally; only explicit external text changes replace the fields. */
export function ReportTextFields({ id, name, text, maxLength, onChange }: { id: string; name: string; text: string; maxLength: number; onChange: (text: string) => void }) {
  const [parts, setParts] = useState(() => splitReportText(text));
  useEffect(() => { setParts(previous => joinReportText(previous) === text ? previous : splitReportText(text)); }, [text]);
  function change(key: keyof ReportTextParts, value: string) {
    const next = { ...parts, [key]: value };
    setParts(next); onChange(joinReportText(next));
  }
  return <div className="mt-3 space-y-3">
    {([{ key: 'weather', label: 'Wetter', rows: 5 }, { key: 'temperature', label: 'Temperatur', rows: 3 }, { key: 'wind', label: 'Wind', rows: 3 }] as const).map(item => <div key={item.key}>
      <label htmlFor={`${id}-${item.key}`} className="mb-1.5 block text-sm font-semibold text-muted-foreground">{item.label}</label>
      <Textarea id={`${id}-${item.key}`} aria-label={`${name}: ${item.label}`} rows={item.rows} value={parts[item.key]} maxLength={Math.max(parts[item.key].length, maxLength - joinReportText({ ...parts, [item.key]: '' }).length - 4)} onChange={e => change(item.key, e.target.value)} className="text-lg leading-7 md:text-lg" />
    </div>)}
    <p className="text-xs text-muted-foreground">Im Bericht erscheinen Wetter, Temperatur und Wind zusammen in diesem Block.</p>
  </div>;
}
