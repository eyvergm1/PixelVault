/**
 * Web Worker for heavy steganography operations.
 * Offloads CPU-intensive tasks (pixel manipulation, crypto, zip)
 * from the main thread to prevent UI freezing.
 */

import JSZip from 'jszip';
import { encrypt, decrypt } from './cryptoUtils';

export type WorkerRequest =
  | { type: 'lsb-embed'; pixels: Uint8ClampedArray; width: number; height: number; payload: Uint8Array; bits: number; rgba: boolean }
  | { type: 'lsb-extract'; pixels: Uint8ClampedArray; bits: number; rgba: boolean }
  | { type: 'pack-files'; files: Array<{ name: string; data: ArrayBuffer }>; password: string }
  | { type: 'unpack-files'; payload: Uint8Array; password: string }
  | { type: 'eof-embed'; carrier: ArrayBuffer; payload: Uint8Array }
  | { type: 'eof-extract'; data: ArrayBuffer }
  | { type: 'audio-embed'; audioData: ArrayBuffer; payload: Uint8Array; dataOffset: number; dataSize: number; bytesPerSample: number }
  | { type: 'audio-extract'; audioData: ArrayBuffer; dataOffset: number; dataSize: number; bytesPerSample: number };

export type WorkerResponse =
  | { type: 'success'; result: unknown }
  | { type: 'error'; message: string }
  | { type: 'progress'; message: string };

const MAGIC = new Uint8Array([0x89, 0x53, 0x54, 0x47, 0x00, 0x02, 0xF0, 0x0D]);
const AUDIO_MAGIC = new Uint8Array([0x50, 0x56, 0x41, 0x55]);

function lsbEmbed(
  pixels: Uint8ClampedArray, payload: Uint8Array, bits: number, rgba: boolean,
): Uint8ClampedArray {
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);
  const allData = new Uint8Array(header.length + payload.length);
  allData.set(header);
  allData.set(payload, 4);

  const dataBits: number[] = [];
  for (const byte of allData) {
    for (let b = 7; b >= 0; b--) dataBits.push((byte >> b) & 1);
  }

  const result = new Uint8ClampedArray(pixels);
  let bitIdx = 0;
  const mask = (0xFF << bits) & 0xFF;

  for (let i = 0; i < result.length; i++) {
    if (!rgba && i % 4 === 3) continue;
    if (bitIdx >= dataBits.length) break;
    let value = 0;
    for (let b = bits - 1; b >= 0; b--) {
      if (bitIdx < dataBits.length) { value |= dataBits[bitIdx] << b; bitIdx++; }
    }
    result[i] = (result[i] & mask) | value;
  }

  return result;
}

function lsbExtract(pixels: Uint8ClampedArray, bits: number, rgba: boolean): Uint8Array {
  const lsbBits: number[] = [];
  for (let i = 0; i < pixels.length; i++) {
    if (!rgba && i % 4 === 3) continue;
    for (let b = bits - 1; b >= 0; b--) lsbBits.push((pixels[i] >> b) & 1);
  }

  if (lsbBits.length < 32) throw new Error('Image too small');

  let dataLength = 0;
  for (let i = 0; i < 32; i++) dataLength = (dataLength << 1) | lsbBits[i];

  const neededBits = 32 + dataLength * 8;
  if (dataLength === 0 || dataLength > pixels.length || neededBits > lsbBits.length) {
    throw new Error('No valid hidden data found');
  }

  const result = new Uint8Array(dataLength);
  for (let i = 0; i < dataLength; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | lsbBits[32 + i * 8 + b];
    result[i] = byte;
  }
  return result;
}

function eofEmbed(carrier: ArrayBuffer, payload: Uint8Array): ArrayBuffer {
  const carrierData = new Uint8Array(carrier);
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);

  const total = carrierData.length + MAGIC.length + 4 + payload.length;
  const result = new Uint8Array(total);
  let offset = 0;
  result.set(carrierData, offset); offset += carrierData.length;
  result.set(MAGIC, offset); offset += MAGIC.length;
  result.set(header, offset); offset += 4;
  result.set(payload, offset);
  return result.buffer;
}

function eofExtract(data: ArrayBuffer): Uint8Array {
  const arr = new Uint8Array(data);
  let magicIdx = -1;
  for (let i = arr.length - MAGIC.length - 4; i >= 0; i--) {
    let found = true;
    for (let j = 0; j < MAGIC.length; j++) {
      if (arr[i + j] !== MAGIC[j]) { found = false; break; }
    }
    if (found) { magicIdx = i; break; }
  }
  if (magicIdx === -1) throw new Error('EOF marker not found');

  const ptr = magicIdx + MAGIC.length;
  const payloadLen = new DataView(data).getUint32(ptr, false);
  const dataStart = ptr + 4;
  if (dataStart + payloadLen > arr.length) throw new Error('Corrupt EOF data');
  return arr.slice(dataStart, dataStart + payloadLen);
}

function audioEmbed(
  audioData: ArrayBuffer, payload: Uint8Array,
  dataOffset: number, bytesPerSample: number,
): ArrayBuffer {
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);
  const embedData = new Uint8Array(AUDIO_MAGIC.length + 4 + payload.length);
  embedData.set(AUDIO_MAGIC, 0);
  embedData.set(header, AUDIO_MAGIC.length);
  embedData.set(payload, AUDIO_MAGIC.length + 4);

  const bits: number[] = [];
  for (const byte of embedData) {
    for (let b = 7; b >= 0; b--) bits.push((byte >> b) & 1);
  }

  const output = new Uint8Array(audioData.slice(0));
  for (let i = 0; i < bits.length; i++) {
    const sampleOffset = dataOffset + i * bytesPerSample;
    if (sampleOffset >= output.length) break;
    output[sampleOffset] = (output[sampleOffset] & 0xFE) | bits[i];
  }
  return output.buffer;
}

function audioExtract(
  audioData: ArrayBuffer, dataOffset: number, dataSize: number, bytesPerSample: number,
): Uint8Array {
  const data = new Uint8Array(audioData);
  const totalSamples = Math.floor(dataSize / bytesPerSample);

  const lsbBits: number[] = [];
  for (let i = 0; i < totalSamples; i++) {
    const off = dataOffset + i * bytesPerSample;
    if (off >= data.length) break;
    lsbBits.push(data[off] & 1);
  }

  // Check magic
  const magicBytes: number[] = [];
  for (let i = 0; i < AUDIO_MAGIC.length * 8; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | lsbBits[i + b];
    magicBytes.push(byte);
  }
  for (let i = 0; i < AUDIO_MAGIC.length; i++) {
    if (magicBytes[i] !== AUDIO_MAGIC[i]) throw new Error('No hidden audio data found');
  }

  // Read length
  const lenStart = AUDIO_MAGIC.length * 8;
  let payloadLen = 0;
  for (let i = 0; i < 32; i++) payloadLen = (payloadLen << 1) | lsbBits[lenStart + i];

  if (payloadLen === 0 || payloadLen > totalSamples) throw new Error('Invalid audio payload length');

  const startBit = (AUDIO_MAGIC.length + 4) * 8;
  const result = new Uint8Array(payloadLen);
  for (let i = 0; i < payloadLen; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | lsbBits[startBit + i * 8 + b];
    result[i] = byte;
  }
  return result;
}

async function packFiles(
  files: Array<{ name: string; data: ArrayBuffer }>, password: string,
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.data);

  const compressedExts = new Set(['zip', 'rar', '7z', 'gz', 'bz2', 'xz', 'zst', 'lz4', 'tgz']);
  const allCompressed = files.every(f => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    return compressedExts.has(ext);
  });
  const compression = allCompressed ? 'STORE' as const : 'DEFLATE' as const;
  const zipData = await zip.generateAsync({
    type: 'uint8array', compression,
    ...(compression === 'DEFLATE' ? { compressionOptions: { level: 9 } } : {}),
  });
  if (!password) return zipData;
  return encrypt(zipData, password);
}

async function unpackFiles(
  payload: Uint8Array, password: string,
): Promise<Array<{ name: string; data: Uint8Array; size: number }>> {
  const raw = password ? await decrypt(payload, password) : payload;
  const zip = await JSZip.loadAsync(raw);
  const extracted: Array<{ name: string; data: Uint8Array; size: number }> = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir) {
      const data = await entry.async('uint8array');
      extracted.push({ name, data, size: data.length });
    }
  }
  return extracted;
}

// ─── MESSAGE HANDLER ──────────────────────────────────────

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    switch (req.type) {
      case 'lsb-embed': {
        const result = lsbEmbed(req.pixels, req.payload, req.bits, req.rgba);
        self.postMessage({ type: 'success', result }, { transfer: [result.buffer] });
        break;
      }
      case 'lsb-extract': {
        const result = lsbExtract(req.pixels, req.bits, req.rgba);
        self.postMessage({ type: 'success', result }, { transfer: [result.buffer] });
        break;
      }
      case 'pack-files': {
        const result = await packFiles(req.files, req.password);
        self.postMessage({ type: 'success', result }, { transfer: [result.buffer] });
        break;
      }
      case 'unpack-files': {
        const result = await unpackFiles(req.payload, req.password);
        self.postMessage({ type: 'success', result });
        break;
      }
      case 'eof-embed': {
        const result = eofEmbed(req.carrier, req.payload);
        self.postMessage({ type: 'success', result }, { transfer: [result] });
        break;
      }
      case 'eof-extract': {
        const result = eofExtract(req.data);
        self.postMessage({ type: 'success', result }, { transfer: [result.buffer] });
        break;
      }
      case 'audio-embed': {
        const result = audioEmbed(req.audioData, req.payload, req.dataOffset, req.bytesPerSample);
        self.postMessage({ type: 'success', result }, { transfer: [result] });
        break;
      }
      case 'audio-extract': {
        const result = audioExtract(req.audioData, req.dataOffset, req.dataSize, req.bytesPerSample);
        self.postMessage({ type: 'success', result }, { transfer: [result.buffer] });
        break;
      }
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : 'Unknown worker error' });
  }
};
