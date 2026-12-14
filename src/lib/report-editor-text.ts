/** Separate editorial fields, encoded in the existing public text without extra headings. */
export type ReportTextParts = { weather: string; temperature: string; wind: string };
const sentenceSegmenter = new Intl.Segmenter('de', { granularity: 'sentence' });

function partOf(sentence: string): keyof ReportTextParts {
  const wind = /wind|bise|föhn|böen/i.test(sentence);
  const temperature = /tiefstwert|höchstwert|temperatur|grad/i.test(sentence);
  return wind && !temperature ? 'wind' : temperature && !wind ? 'temperature' : 'weather';
}

export function splitReportText(text: string): ReportTextParts {
  const parts: ReportTextParts = { weather: '', temperature: '', wind: '' };
  for (const paragraph of text.split(/\n\s*\n/).filter(p => p.trim())) {
    const inParagraph: ReportTextParts = { weather: '', temperature: '', wind: '' };
    for (const { segment } of sentenceSegmenter.segment(paragraph.trim())) {
      const sentence = segment.trim();
      if (!sentence) continue;
      const key = partOf(sentence);
      inParagraph[key] = [inParagraph[key], sentence].filter(Boolean).join(' ');
    }
    for (const key of ['weather', 'temperature', 'wind'] as const) {
      parts[key] = [parts[key], inParagraph[key]].filter(Boolean).join('\n\n');
    }
  }
  return parts;
}
export function joinReportText(parts: ReportTextParts): string {
  return [parts.weather, parts.temperature, parts.wind].map(p => p.trim()).filter(Boolean).join('\n\n');
}
