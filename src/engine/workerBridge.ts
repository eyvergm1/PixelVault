/**
 * Bridge between the main thread and the steganography Web Worker.
 * Provides a promise-based API for offloading heavy computations.
 */

import type { WorkerRequest, WorkerResponse } from './stegoWorker';

let worker: Worker | null = null;
let requestId = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./stegoWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse & { id?: number }>) => {
      const { id } = e.data as { id: number };
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);

      if (e.data.type === 'success') p.resolve((e.data as { result: unknown }).result);
      else if (e.data.type === 'error') p.reject(new Error((e.data as { message: string }).message));
    };
    worker.onerror = (e) => {
      // Reject all pending requests
      for (const [, p] of pending) p.reject(new Error(e.message || 'Worker error'));
      pending.clear();
    };
  }
  return worker;
}

function send<T>(request: WorkerRequest, transfer: Transferable[] = []): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = requestId++;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    const w = getWorker();
    w.postMessage({ ...request, id }, transfer);
  });
}

// ─── PUBLIC API ───────────────────────────────────────────

export async function workerLsbEmbed(
  pixels: Uint8ClampedArray, width: number, height: number,
  payload: Uint8Array, bits: number, rgba: boolean,
): Promise<Uint8ClampedArray> {
  return send<Uint8ClampedArray>({
    type: 'lsb-embed', pixels, width, height, payload, bits, rgba,
  }, [pixels.buffer, payload.buffer]);
}

export async function workerLsbExtract(
  pixels: Uint8ClampedArray, bits: number, rgba: boolean,
): Promise<Uint8Array> {
  return send<Uint8Array>({
    type: 'lsb-extract', pixels, bits, rgba,
  }, [pixels.buffer]);
}

export async function workerPackFiles(
  files: Array<{ name: string; data: ArrayBuffer }>, password: string,
): Promise<Uint8Array> {
  return send<Uint8Array>({ type: 'pack-files', files, password });
}

export async function workerUnpackFiles(
  payload: Uint8Array, password: string,
): Promise<Array<{ name: string; data: Uint8Array; size: number }>> {
  return send({ type: 'unpack-files', payload, password });
}

export async function workerEofEmbed(
  carrier: ArrayBuffer, payload: Uint8Array,
): Promise<ArrayBuffer> {
  return send<ArrayBuffer>({ type: 'eof-embed', carrier, payload }, [carrier, payload.buffer]);
}

export async function workerEofExtract(data: ArrayBuffer): Promise<Uint8Array> {
  return send<Uint8Array>({ type: 'eof-extract', data }, [data]);
}

export async function workerAudioEmbed(
  audioData: ArrayBuffer, payload: Uint8Array,
  dataOffset: number, dataSize: number, bytesPerSample: number,
): Promise<ArrayBuffer> {
  return send<ArrayBuffer>({
    type: 'audio-embed', audioData, payload, dataOffset, dataSize, bytesPerSample,
  }, [audioData, payload.buffer]);
}

export async function workerAudioExtract(
  audioData: ArrayBuffer, dataOffset: number, dataSize: number, bytesPerSample: number,
): Promise<Uint8Array> {
  return send<Uint8Array>({
    type: 'audio-extract', audioData, dataOffset, dataSize, bytesPerSample,
  }, [audioData]);
}

export function terminateWorker(): void {
  if (worker) { worker.terminate(); worker = null; }
  for (const [, p] of pending) p.reject(new Error('Worker terminated'));
  pending.clear();
}
