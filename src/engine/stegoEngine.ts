/**
 * Steganography Engine — LSB, LSB-RGBA, EOF & CONCAT methods
 *
 * LSB: Modifies least significant bits of RGB pixel values in Canvas.
 * LSB-RGBA: Same as LSB but uses all 4 channels (RGBA) for +33% capacity.
 * EOF: Appends encrypted payload after carrier file's end-of-file marker.
 * CONCAT: Binary concatenation of carrier + archive (no encryption).
 *
 * All operations run entirely client-side.
 */

import JSZip from 'jszip';
import { encrypt, decrypt } from './cryptoUtils';

const MAGIC = new Uint8Array([0x89, 0x53, 0x54, 0x47, 0x00, 0x02, 0xF0, 0x0D]);

export interface EmbedResult {
  method: 'LSB' | 'LSB-RGBA' | 'EOF' | 'CONCAT';
  carrierSize: number;
  outputSize: number;
  payloadSize: number;
  capacity?: number;
  usedBytes?: number;
  bits?: number;
  blob: Blob;
  filename: string;
}

export interface ExtractResult {
  method: 'LSB' | 'LSB-RGBA' | 'EOF' | 'CONCAT';
  files: ExtractedFile[];
  textMessage?: string;
}

export interface ExtractedFile {
  name: string;
  data: Uint8Array;
  size: number;
}

export interface CarrierInfo {
  name: string;
  size: number;
  isImage: boolean;
  width?: number;
  height?: number;
  type: string;
}

export type ProgressCallback = (message: string, tag: 'info' | 'ok' | 'warn' | 'err') => void;
export type StegoMethod = 'auto' | 'lsb' | 'lsb-rgba' | 'eof' | 'concat';

// ─── FILE PACKING ─────────────────────────────────────────

async function packFiles(files: File[], password: string): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of files) {
    const buffer = await file.arrayBuffer();
    zip.file(file.name, buffer);
  }
  const compressedExts = new Set([
    'zip', 'rar', '7z', 'gz', 'bz2', 'xz', 'zst', 'lz4', 'tar.gz', 'tgz', 'tar.bz2', 'tar.xz',
  ]);
  const allCompressed = files.every(f => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    return compressedExts.has(ext);
  });
  const compression = allCompressed ? 'STORE' as const : 'DEFLATE' as const;
  const zipData = await zip.generateAsync({
    type: 'uint8array',
    compression,
    ...(compression === 'DEFLATE' ? { compressionOptions: { level: 9 } } : {}),
  });
  if (!password) return zipData;
  return encrypt(zipData, password);
}

async function unpackFiles(payload: Uint8Array, password: string): Promise<ExtractedFile[]> {
  const raw = password ? await decrypt(payload, password) : payload;
  const zip = await JSZip.loadAsync(raw);
  const extracted: ExtractedFile[] = [];
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir) {
      const data = await entry.async('uint8array');
      extracted.push({ name, data, size: data.length });
    }
  }
  return extracted;
}

// ─── TEXT MESSAGE PACKING ──────────────────────────────────

async function packText(text: string, password: string): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const marked = new Uint8Array(data.length + 1);
  marked[0] = 0x01;
  marked.set(data, 1);
  if (!password) return marked;
  return encrypt(marked, password);
}

async function unpackText(payload: Uint8Array, password: string): Promise<string> {
  const raw = password ? await decrypt(payload, password) : payload;
  if (raw[0] !== 0x01) throw new Error('Not a text message');
  return new TextDecoder().decode(raw.slice(1));
}

// ─── IMAGE HELPERS ────────────────────────────────────────

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}

function imageToCanvas(img: HTMLImageElement): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not get 2D context');
  ctx.drawImage(img, 0, 0);
  return { canvas, ctx };
}

// ─── LSB STEGANOGRAPHY ────────────────────────────────────

export function getLsbCapacity(width: number, height: number, bits: number): number {
  return Math.floor((width * height * 3 * bits) / 8) - 4;
}

export function getLsbCapacityRgba(width: number, height: number, bits: number): number {
  return Math.floor((width * height * 4 * bits) / 8) - 4;
}

async function embedLsb(
  carrierFile: File, payload: Uint8Array, bits: number, log: ProgressCallback,
): Promise<EmbedResult> {
  log('Loading carrier image...', 'info');
  const img = await loadImage(carrierFile);
  const { canvas, ctx } = imageToCanvas(img);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  const capacity = getLsbCapacity(canvas.width, canvas.height, bits);
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);
  const allData = new Uint8Array(header.length + payload.length);
  allData.set(header);
  allData.set(payload, 4);

  if (allData.length > capacity) {
    throw new Error(
      `Payload (${formatSize(allData.length)}) exceeds LSB capacity (${formatSize(capacity)}).`,
    );
  }

  log(`Embedding ${formatSize(payload.length)} with LSB (${bits} bits/channel)...`, 'info');

  const dataBits: number[] = [];
  for (const byte of allData) {
    for (let b = 7; b >= 0; b--) dataBits.push((byte >> b) & 1);
  }

  let bitIdx = 0;
  const mask = (0xFF << bits) & 0xFF;
  for (let i = 0; i < pixels.length; i++) {
    if (i % 4 === 3) continue;
    if (bitIdx >= dataBits.length) break;
    let value = 0;
    for (let b = bits - 1; b >= 0; b--) {
      if (bitIdx < dataBits.length) { value |= dataBits[bitIdx] << b; bitIdx++; }
    }
    pixels[i] = (pixels[i] & mask) | value;
  }

  ctx.putImageData(imageData, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Failed to generate image')), 'image/png');
  });

  const baseName = carrierFile.name.replace(/\.[^.]+$/, '');
  return {
    method: 'LSB', carrierSize: carrierFile.size, outputSize: blob.size,
    payloadSize: payload.length, capacity, usedBytes: allData.length, bits, blob,
    filename: `${baseName}_stego.png`,
  };
}

async function extractLsb(file: File, bits: number, log: ProgressCallback): Promise<Uint8Array> {
  log('Loading stego image...', 'info');
  const img = await loadImage(file);
  const { canvas, ctx } = imageToCanvas(img);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  log(`Extracting LSB data (${bits} bits/channel)...`, 'info');
  const lsbBits: number[] = [];
  for (let i = 0; i < pixels.length; i++) {
    if (i % 4 === 3) continue;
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

// ─── LSB-RGBA STEGANOGRAPHY ──────────────────────────────

async function embedLsbRgba(
  carrierFile: File, payload: Uint8Array, bits: number, log: ProgressCallback,
): Promise<EmbedResult> {
  log('Loading carrier image (RGBA mode)...', 'info');
  const img = await loadImage(carrierFile);
  const { canvas, ctx } = imageToCanvas(img);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  const capacity = getLsbCapacityRgba(canvas.width, canvas.height, bits);
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);
  const allData = new Uint8Array(header.length + payload.length);
  allData.set(header);
  allData.set(payload, 4);

  if (allData.length > capacity) {
    throw new Error(`Payload (${formatSize(allData.length)}) exceeds RGBA capacity (${formatSize(capacity)}).`);
  }

  log(`Embedding ${formatSize(payload.length)} with LSB-RGBA (${bits} bits/channel, 4 channels)...`, 'info');

  const dataBits: number[] = [];
  for (const byte of allData) {
    for (let b = 7; b >= 0; b--) dataBits.push((byte >> b) & 1);
  }

  let bitIdx = 0;
  const mask = (0xFF << bits) & 0xFF;
  for (let i = 0; i < pixels.length; i++) {
    if (bitIdx >= dataBits.length) break;
    let value = 0;
    for (let b = bits - 1; b >= 0; b--) {
      if (bitIdx < dataBits.length) { value |= dataBits[bitIdx] << b; bitIdx++; }
    }
    pixels[i] = (pixels[i] & mask) | value;
  }

  ctx.putImageData(imageData, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Failed to generate image')), 'image/png');
  });

  const baseName = carrierFile.name.replace(/\.[^.]+$/, '');
  return {
    method: 'LSB-RGBA', carrierSize: carrierFile.size, outputSize: blob.size,
    payloadSize: payload.length, capacity, usedBytes: allData.length, bits, blob,
    filename: `${baseName}_stego.png`,
  };
}

async function extractLsbRgba(file: File, bits: number, log: ProgressCallback): Promise<Uint8Array> {
  log('Loading stego image (RGBA mode)...', 'info');
  const img = await loadImage(file);
  const { canvas, ctx } = imageToCanvas(img);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  log(`Extracting LSB-RGBA data (${bits} bits/channel, 4 channels)...`, 'info');
  const lsbBits: number[] = [];
  for (let i = 0; i < pixels.length; i++) {
    for (let b = bits - 1; b >= 0; b--) lsbBits.push((pixels[i] >> b) & 1);
  }

  if (lsbBits.length < 32) throw new Error('Image too small');

  let dataLength = 0;
  for (let i = 0; i < 32; i++) dataLength = (dataLength << 1) | lsbBits[i];

  const neededBits = 32 + dataLength * 8;
  if (dataLength === 0 || dataLength > pixels.length || neededBits > lsbBits.length) {
    throw new Error('No valid hidden data found (RGBA)');
  }

  const result = new Uint8Array(dataLength);
  for (let i = 0; i < dataLength; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | lsbBits[32 + i * 8 + b];
    result[i] = byte;
  }
  return result;
}

// ─── EOF STEGANOGRAPHY ────────────────────────────────────

async function embedEof(
  carrierFile: File, payload: Uint8Array, log: ProgressCallback,
): Promise<EmbedResult> {
  log('Reading carrier file...', 'info');
  const carrierData = new Uint8Array(await carrierFile.arrayBuffer());

  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, payload.length, false);

  const total = carrierData.length + MAGIC.length + 4 + payload.length;
  const result = new Uint8Array(total);
  let offset = 0;
  result.set(carrierData, offset); offset += carrierData.length;
  result.set(MAGIC, offset); offset += MAGIC.length;
  result.set(header, offset); offset += 4;
  result.set(payload, offset);

  log(`Embedding ${formatSize(payload.length)} at end of file...`, 'info');

  const ext = carrierFile.name.split('.').pop()?.toLowerCase() ?? '';
  const mimeMap: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
    mp4: 'video/mp4', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
    mp3: 'audio/mpeg', wav: 'audio/wav', pdf: 'application/pdf',
  };
  const mime = mimeMap[ext] ?? 'application/octet-stream';
  const blob = new Blob([result], { type: mime });

  return {
    method: 'EOF', carrierSize: carrierData.length, outputSize: total,
    payloadSize: payload.length, blob,
    filename: `${carrierFile.name.replace(/\.[^.]+$/, '')}_stego.${ext}`,
  };
}

async function extractEof(file: File, log: ProgressCallback): Promise<Uint8Array> {
  log('Searching for EOF marker...', 'info');
  const data = new Uint8Array(await file.arrayBuffer());

  let magicIdx = -1;
  for (let i = data.length - MAGIC.length - 4; i >= 0; i--) {
    let found = true;
    for (let j = 0; j < MAGIC.length; j++) {
      if (data[i + j] !== MAGIC[j]) { found = false; break; }
    }
    if (found) { magicIdx = i; break; }
  }

  if (magicIdx === -1) throw new Error('EOF marker not found');

  const ptr = magicIdx + MAGIC.length;
  if (ptr + 4 > data.length) throw new Error('Corrupt EOF data (no length)');

  const payloadLen = new DataView(data.buffer).getUint32(ptr, false);
  const dataStart = ptr + 4;
  if (dataStart + payloadLen > data.length) throw new Error('Corrupt or incomplete EOF data');

  return data.slice(dataStart, dataStart + payloadLen);
}

// ─── CONCAT STEGANOGRAPHY ─────────────────────────────────

function patchZipOffsets(zipData: Uint8Array, carrierLen: number): Uint8Array {
  const patched = new Uint8Array(zipData);
  const view = new DataView(patched.buffer, patched.byteOffset, patched.byteLength);

  let eocdPos = -1;
  for (let i = patched.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
  }
  if (eocdPos === -1) return patched;

  const cdOffset = view.getUint32(eocdPos + 16, true);
  view.setUint32(eocdPos + 16, cdOffset + carrierLen, true);

  let pos = cdOffset;
  while (pos < eocdPos) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const localOff = view.getUint32(pos + 42, true);
    view.setUint32(pos + 42, localOff + carrierLen, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (eocdPos >= 20) {
    const locPos = eocdPos - 20;
    if (view.getUint32(locPos, true) === 0x07064b50) {
      const z64Off = view.getUint32(locPos + 8, true);
      view.setUint32(locPos + 8, z64Off + carrierLen, true);
    }
  }

  return patched;
}

async function packFilesRaw(files: File[]): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, await file.arrayBuffer());
  const compressedExts = new Set(['zip', 'rar', '7z', 'gz', 'bz2', 'xz', 'zst', 'lz4', 'tgz']);
  const allCompressed = files.every(f => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    return compressedExts.has(ext);
  });
  const compression = allCompressed ? 'STORE' as const : 'DEFLATE' as const;
  return zip.generateAsync({
    type: 'uint8array', compression,
    ...(compression === 'DEFLATE' ? { compressionOptions: { level: 9 } } : {}),
  });
}

async function embedConcat(
  carrierFile: File, files: File[], log: ProgressCallback,
): Promise<EmbedResult> {
  log('Reading carrier file...', 'info');
  const carrierData = new Uint8Array(await carrierFile.arrayBuffer());

  log(`Packing ${files.length} file(s) for concatenation...`, 'info');

  let archiveData: Uint8Array;
  let isRawArchive = false;
  if (files.length === 1) {
    const ext = files[0].name.split('.').pop()?.toLowerCase() ?? '';
    if (new Set(['rar', '7z']).has(ext)) {
      archiveData = new Uint8Array(await files[0].arrayBuffer());
      isRawArchive = true;
    } else {
      archiveData = await packFilesRaw(files);
    }
  } else {
    archiveData = await packFilesRaw(files);
  }

  if (!isRawArchive) {
    log('Patching ZIP offsets for external tool compatibility...', 'info');
    archiveData = patchZipOffsets(archiveData, carrierData.length);
  }

  const total = carrierData.length + archiveData.length;
  const result = new Uint8Array(total);
  result.set(carrierData, 0);
  result.set(archiveData, carrierData.length);

  const ext = carrierFile.name.split('.').pop()?.toLowerCase() ?? '';
  const mimeMap: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
  };
  const blob = new Blob([result], { type: mimeMap[ext] ?? 'application/octet-stream' });
  const baseName = carrierFile.name.replace(/\.[^.]+$/, '');

  return {
    method: 'CONCAT', carrierSize: carrierData.length, outputSize: total,
    payloadSize: archiveData.length, blob, filename: `${baseName}_stego.${ext}`,
  };
}

async function extractConcat(file: File, log: ProgressCallback): Promise<ExtractedFile[]> {
  log('Searching for concatenated archive...', 'info');
  const data = new Uint8Array(await file.arrayBuffer());

  const rarSig = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07];
  const sevenzSig = [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C];

  type ArchiveType = 'zip' | 'rar' | '7z';
  let archiveOffset = -1;
  let archiveType: ArchiveType = 'zip';
  const minOffset = 8;

  for (let i = minOffset; i < data.length - 6; i++) {
    if (data[i] === rarSig[0] && data[i + 1] === rarSig[1] &&
      data[i + 2] === rarSig[2] && data[i + 3] === rarSig[3] &&
      data[i + 4] === rarSig[4] && data[i + 5] === rarSig[5]) {
      archiveOffset = i; archiveType = 'rar'; break;
    }
    if (data[i] === sevenzSig[0] && data[i + 1] === sevenzSig[1] &&
      data[i + 2] === sevenzSig[2] && data[i + 3] === sevenzSig[3] &&
      data[i + 4] === sevenzSig[4] && data[i + 5] === sevenzSig[5]) {
      archiveOffset = i; archiveType = '7z'; break;
    }
  }

  if (archiveOffset === -1) {
    try {
      const zip = await JSZip.loadAsync(data);
      const extracted: ExtractedFile[] = [];
      for (const [name, entry] of Object.entries(zip.files)) {
        if (!entry.dir) {
          const fileData = await entry.async('uint8array');
          extracted.push({ name, data: fileData, size: fileData.length });
        }
      }
      if (extracted.length > 0) {
        log(`Found ZIP with patched offsets (${extracted.length} files)`, 'ok');
        return extracted;
      }
    } catch { /* Not a valid zip */ }
    throw new Error('No concatenated archive found (ZIP/RAR/7z)');
  }

  const archiveData = data.slice(archiveOffset);
  log(`Found ${archiveType.toUpperCase()} at offset ${archiveOffset} (${formatSize(archiveData.length)})`, 'ok');

  const extMap: Record<ArchiveType, string> = { zip: 'zip', rar: 'rar', '7z': '7z' };
  return [{ name: `hidden_archive.${extMap[archiveType]}`, data: archiveData, size: archiveData.length }];
}

// ─── CARRIER ANALYSIS ─────────────────────────────────────

export async function getCarrierInfo(file: File): Promise<CarrierInfo> {
  const info: CarrierInfo = {
    name: file.name, size: file.size,
    isImage: file.type.startsWith('image/'), type: file.type || 'unknown',
  };
  if (info.isImage) {
    try {
      const img = await loadImage(file);
      info.width = img.naturalWidth;
      info.height = img.naturalHeight;
    } catch { info.isImage = false; }
  }
  return info;
}

export function hasEofMarker(data: Uint8Array): boolean {
  for (let i = data.length - MAGIC.length - 4; i >= 0; i--) {
    let found = true;
    for (let j = 0; j < MAGIC.length; j++) {
      if (data[i + j] !== MAGIC[j]) { found = false; break; }
    }
    if (found) return true;
  }
  return false;
}

// ─── ANALYSIS ─────────────────────────────────────────────

export interface RgbHistogram { r: number[]; g: number[]; b: number[]; }

export async function computeHistogram(file: File): Promise<RgbHistogram> {
  const img = await loadImage(file);
  const { ctx, canvas } = imageToCanvas(img);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const r = new Array(256).fill(0);
  const g = new Array(256).fill(0);
  const b = new Array(256).fill(0);
  for (let i = 0; i < pixels.length; i += 4) {
    r[pixels[i]]++; g[pixels[i + 1]]++; b[pixels[i + 2]]++;
  }
  return { r, g, b };
}

export async function generateLsbMap(file: File, bits: number): Promise<Blob> {
  const img = await loadImage(file);
  const { canvas, ctx } = imageToCanvas(img);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;
  const mask = (1 << bits) - 1;
  const scale = 255 / mask;
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = (pixels[i] & mask) * scale;
    pixels[i + 1] = (pixels[i + 1] & mask) * scale;
    pixels[i + 2] = (pixels[i + 2] & mask) * scale;
    pixels[i + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Error generating LSB map')), 'image/png');
  });
}

export interface SteganalysisResult {
  chiSquared: number;
  probability: number;
  verdict: 'clean' | 'suspicious' | 'likely-stego';
  details: string;
  lsbEvenOddRatio: { r: number; g: number; b: number };
}

export async function chiSquaredTest(file: File): Promise<SteganalysisResult> {
  const img = await loadImage(file);
  const { ctx, canvas } = imageToCanvas(img);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const channels = [new Array(256).fill(0), new Array(256).fill(0), new Array(256).fill(0)];
  for (let i = 0; i < pixels.length; i += 4) {
    channels[0][pixels[i]]++;
    channels[1][pixels[i + 1]]++;
    channels[2][pixels[i + 2]]++;
  }

  let totalChi = 0;
  const ratios = { r: 0, g: 0, b: 0 };
  const names: ('r' | 'g' | 'b')[] = ['r', 'g', 'b'];

  for (let c = 0; c < 3; c++) {
    let chi = 0, evenCount = 0, oddCount = 0;
    for (let k = 0; k < 128; k++) {
      const f2k = channels[c][2 * k];
      const f2k1 = channels[c][2 * k + 1];
      evenCount += f2k; oddCount += f2k1;
      const expected = (f2k + f2k1) / 2;
      if (expected > 0) {
        chi += ((f2k - expected) ** 2) / expected;
        chi += ((f2k1 - expected) ** 2) / expected;
      }
    }
    totalChi += chi;
    ratios[names[c]] = evenCount > 0 ? oddCount / evenCount : 0;
  }

  const avgChi = totalChi / 3;
  let probability: number, verdict: 'clean' | 'suspicious' | 'likely-stego', details: string;

  if (avgChi < 50) {
    probability = 0.9; verdict = 'likely-stego';
    details = 'Highly equalized pair distribution. High probability of LSB modification.';
  } else if (avgChi < 100) {
    probability = 0.5; verdict = 'suspicious';
    details = 'Partially equalized distribution. Possible LSB modification.';
  } else {
    probability = 0.1; verdict = 'clean';
    details = 'Natural pair distribution. No evidence of LSB modification.';
  }

  return { chiSquared: avgChi, probability, verdict, details, lsbEvenOddRatio: ratios };
}

export async function generateDiffMap(file1: File, file2: File, amplify = 50): Promise<Blob> {
  const img1 = await loadImage(file1);
  const img2 = await loadImage(file2);
  const { canvas: c1, ctx: ctx1 } = imageToCanvas(img1);
  const { canvas: c2, ctx: ctx2 } = imageToCanvas(img2);
  const w = Math.min(c1.width, c2.width);
  const h = Math.min(c1.height, c2.height);
  const d1 = ctx1.getImageData(0, 0, w, h);
  const d2 = ctx2.getImageData(0, 0, w, h);

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const diff = ctx.createImageData(w, h);

  for (let i = 0; i < d1.data.length; i += 4) {
    diff.data[i] = Math.min(255, Math.abs(d1.data[i] - d2.data[i]) * amplify);
    diff.data[i + 1] = Math.min(255, Math.abs(d1.data[i + 1] - d2.data[i + 1]) * amplify);
    diff.data[i + 2] = Math.min(255, Math.abs(d1.data[i + 2] - d2.data[i + 2]) * amplify);
    diff.data[i + 3] = 255;
  }

  ctx.putImageData(diff, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Error generating diff')), 'image/png');
  });
}

// ─── PUBLIC API ───────────────────────────────────────────

export async function embed(
  carrierFile: File, filesToHide: File[], password: string,
  method: StegoMethod, bits: number, log: ProgressCallback,
): Promise<EmbedResult> {
  if (method === 'concat') {
    const result = await embedConcat(carrierFile, filesToHide, log);
    log(`Carrier: ${formatSize(result.carrierSize)} -> Output: ${formatSize(result.outputSize)}`, 'ok');
    log(`Generated: ${result.filename}`, 'ok');
    log('Tip: Rename extension to .zip/.rar/.7z to see hidden files', 'info');
    return result;
  }

  log(`Packing ${filesToHide.length} file(s)...`, 'info');
  const payload = await packFiles(filesToHide, password);
  log(`Payload${password ? ' encrypted' : ''}: ${formatSize(payload.length)}`, 'info');

  const carrierInfo = await getCarrierInfo(carrierFile);
  let result: EmbedResult;

  if (method === 'lsb-rgba') {
    result = await embedLsbRgba(carrierFile, payload, bits, log);
  } else if (method === 'lsb') {
    result = await embedLsb(carrierFile, payload, bits, log);
  } else if (method === 'eof') {
    result = await embedEof(carrierFile, payload, log);
  } else {
    let useLsb = false;
    if (carrierInfo.isImage) {
      const cap = getLsbCapacity(carrierInfo.width!, carrierInfo.height!, bits);
      if (cap > 0 && payload.length + 4 <= cap) useLsb = true;
      else log(`LSB insufficient (${formatSize(cap)}). Using EOF.`, 'warn');
    }
    result = useLsb
      ? await embedLsb(carrierFile, payload, bits, log)
      : await embedEof(carrierFile, payload, log);
  }

  const delta = result.outputSize - result.carrierSize;
  log(`Carrier: ${formatSize(result.carrierSize)} -> Output: ${formatSize(result.outputSize)} (+${formatSize(delta)})`, 'ok');
  log(`Generated: ${result.filename}`, 'ok');
  return result;
}

export async function embedText(
  carrierFile: File, text: string, password: string,
  method: StegoMethod, bits: number, log: ProgressCallback,
): Promise<EmbedResult> {
  log('Encrypting text message...', 'info');
  const payload = await packText(text, password);
  log(`Text payload: ${formatSize(payload.length)}`, 'info');

  const carrierInfo = await getCarrierInfo(carrierFile);
  let result: EmbedResult;

  if (method === 'lsb-rgba') result = await embedLsbRgba(carrierFile, payload, bits, log);
  else if (method === 'lsb' || (method === 'auto' && carrierInfo.isImage)) result = await embedLsb(carrierFile, payload, bits, log);
  else result = await embedEof(carrierFile, payload, log);

  log(`Message hidden in: ${result.filename}`, 'ok');
  return result;
}

export async function extract(
  stegoFile: File, password: string, method: StegoMethod,
  bits: number, log: ProgressCallback,
): Promise<ExtractResult> {
  if (method === 'concat') {
    const files = await extractConcat(stegoFile, log);
    log(`Extracted ${files.length} file(s) (concatenation)`, 'ok');
    return { method: 'CONCAT', files };
  }

  let payload: Uint8Array | null = null;
  let detectedMethod: 'LSB' | 'LSB-RGBA' | 'EOF' | 'CONCAT' = 'EOF';

  if (method === 'auto') {
    try {
      const concatFiles = await extractConcat(stegoFile, log);
      if (concatFiles.length > 0) return { method: 'CONCAT', files: concatFiles };
    } catch { /* Not concat */ }
    try { payload = await extractEof(stegoFile, log); detectedMethod = 'EOF'; }
    catch {
      try { payload = await extractLsbRgba(stegoFile, bits, log); detectedMethod = 'LSB-RGBA'; }
      catch {
        try { payload = await extractLsb(stegoFile, bits, log); detectedMethod = 'LSB'; }
        catch { /* No data */ }
      }
    }
  } else if (method === 'eof') {
    payload = await extractEof(stegoFile, log); detectedMethod = 'EOF';
  } else if (method === 'lsb-rgba') {
    payload = await extractLsbRgba(stegoFile, bits, log); detectedMethod = 'LSB-RGBA';
  } else {
    payload = await extractLsb(stegoFile, bits, log); detectedMethod = 'LSB';
  }

  if (!payload) throw new Error('No hidden data found in this file');

  log(`Payload: ${formatSize(payload.length)}`, 'info');
  log(password ? 'Decrypting and decompressing...' : 'Decompressing...', 'info');

  try {
    const text = await unpackText(payload, password);
    log('Text message extracted', 'ok');
    return { method: detectedMethod, files: [], textMessage: text };
  } catch {
    const files = await unpackFiles(payload, password);
    log(`Extracted ${files.length} file(s)`, 'ok');
    return { method: detectedMethod, files };
  }
}

// ─── UTILS ────────────────────────────────────────────────

export function formatSize(size: number): string {
  if (size < 0) return 'unlimited';
  const units = ['B', 'KB', 'MB', 'GB'];
  let s = size;
  for (const u of units) {
    if (Math.abs(s) < 1024 || u === 'GB') return u === 'B' ? `${Math.round(s)} B` : `${s.toFixed(1)} ${u}`;
    s /= 1024;
  }
  return `${s.toFixed(1)} TB`;
}
