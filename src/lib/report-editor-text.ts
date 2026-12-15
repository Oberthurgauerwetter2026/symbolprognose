/** Separate editorial fields, encoded in the existing public text without extra headings. */
export type ReportTextParts = { weather: string; temperature: string; wind: string };
const sentenceSegmenter = new Intl.Segmenter('de', { granularity: 'sentence' });

function partOf(sentence: string): keyof ReportTextParts {
  // Whole weather terms: «föhnbedingt» is not a wind observation, «gerade» not degrees.
  const wind = /(?<!\p{L})(?:[\p{L}]*wind(?:e|es|s)?|bise|föhn(?:s)?|böen)(?!\p{L})/iu.test(sentence);
  const temperature = /(?<!\p{L})(?:tiefstwerte?|höchstwerte?|temperatur(?:en)?|grad)(?!\p{L})/iu.test(sentence);
  const weather = /trocken|regen|schnee|schauer|bewölkt|wolken|nebel|sonnig|sonnenschein|aufhellung|niederschlag|gewitter/i.test(sentence);
  if (weather && (wind || temperature)) return 'weather';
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
