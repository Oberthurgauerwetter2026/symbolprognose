/** Separate editorial fields, encoded in the existing public text without extra headings. */
export type ReportTextParts = { weather: string; temperature: string; wind: string };
export function splitReportText(text: string): ReportTextParts {
  const parts: ReportTextParts = { weather: '', temperature: '', wind: '' };
  for (const paragraph of text.split(/\n\s*\n/).filter(p => p.trim())) {
    const key = /wind|bise|föhn|böen/i.test(paragraph) && !/tiefstwert|höchstwert|temperatur|grad/i.test(paragraph)
      ? 'wind' : /tiefstwert|höchstwert|temperatur|grad/i.test(paragraph) && !/wind|bise|föhn|böen/i.test(paragraph)
        ? 'temperature' : 'weather';
    parts[key] = [parts[key], paragraph].filter(Boolean).join('\n\n');
  }
  return parts;
}
export function joinReportText(parts: ReportTextParts): string {
  return [parts.weather, parts.temperature, parts.wind].map(p => p.trim()).filter(Boolean).join('\n\n');
}
