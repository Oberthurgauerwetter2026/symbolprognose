/// <reference lib="webworker" />
// Rundet die Konturen abseits des Hauptfadens, damit die Wiedergabe nicht stockt.
import { roundFieldContours } from "./field-contours";

export type ContourRequest = { id: number; w: number; h: number; band: Uint8Array; phase: Uint8Array };
export type ContourReply = { id: number; band: Uint8Array; phase: Uint8Array };

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (event: MessageEvent<ContourRequest>) => {
  const { id, w, h, band, phase } = event.data;
  const out = roundFieldContours(band, phase, w, h);
  const reply: ContourReply = { id, band: out.band, phase: out.phase };
  const transfer = out.band === band ? [band.buffer, phase.buffer] : [out.band.buffer, out.phase.buffer];
  scope.postMessage(reply, transfer as Transferable[]);
};
