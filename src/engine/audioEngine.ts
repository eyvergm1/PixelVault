/**
 * Audio Steganography Engine — LSB embedding in WAV/FLAC files.
 *
 * WAV files store raw PCM samples where the least significant bits
 * can be modified without perceptible audio quality loss.
 *
 * Supports: WAV (PCM 8/16/24/32-bit)
 */

import { encrypt, decrypt } from './cryptoUtils';

// Magic bytes to identify PixelVault audio payloads
const AUDIO_MAGIC = new Uint8Array([0x50, 0x56, 0x41, 0x55]); // "PVAU"

export interface AudioEmbedResult {
  blob: Blob;
  filename: string;
  carrierSize: number;
  outputSize: number;
  payloadSize: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  capacity: number;
}

export interface AudioExtractResult {
  data: Uint8Array;
  isText: boolean;
  text?: string;
}

interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

function parseWavHeader(buffer: ArrayBuffer): WavInfo {
  const view = new DataView(buffer);

  // RIFF header
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (riff !== 'RIFF') throw new Error('Not a valid WAV file (missing RIFF header)');

  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (wave !== 'WAVE') throw new Error('Not a valid WAV file (missing WAVE format)');

  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataSize = 0;

  while (offset < buffer.byteLength - 8) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset), view.getUint8(offset + 1),
      view.getUint8(offset + 2), view.getUint8(offset + 3),
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ') {
      const audioFormat = view.getUint16(offset + 8, true);
      if (audioFormat !== 1) throw new Error('Only PCM WAV files are supported (no compression)');
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = chunkSize;
      break;
    }

    offset += 8 + chunkSize;
    if (chunkSize % 2 !== 0) offset++; // Padding byte
  }

  if (dataOffset === 0) throw new Error('WAV file has no data chunk');
  if (bitsPerSample < 8) throw new Error(`Unsupported bits per sample: ${bitsPerSample}`);

  return { sampleRate, channels, bitsPerSample, dataOffset, dataSize };
}

export function getAudioCapacity(dataSize: number, bitsPerSample: number): number {
  // Each sample gives us 1 LSB bit. Capacity in bytes = totalSamples / 8, minus header.
  const bytesPerSample = bitsPerSample / 8;
  const totalSamples = Math.floor(dataSize / bytesPerSample);
  return Math.floor(totalSamples / 8) - AUDIO_MAGIC.length - 4;
}

export async function embedAudio(
  carrierFile: File,
  payload: Uint8Array,
  password: string,
  log: (msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => void,
): Promise<AudioEmbedResult> {
  log('Reading WAV carrier...', 'info');
  const buffer = await carrierFile.arrayBuffer();
  const wavInfo = parseWavHeader(buffer);
  const capacity = getAudioCapacity(wavInfo.dataSize, wavInfo.bitsPerSample);

  // Encrypt if password provided
  const encrypted = password ? await encrypt(payload, password) : payload;

  // Build the data to embed: MAGIC + length (4 bytes) + data
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, encrypted.length, false);
  const embedData = new Uint8Array(AUDIO_MAGIC.length + 4 + encrypted.length);
  embedData.set(AUDIO_MAGIC, 0);
  embedData.set(header, AUDIO_MAGIC.length);
  embedData.set(encrypted, AUDIO_MAGIC.length + 4);

  if (embedData.length > capacity + AUDIO_MAGIC.length + 4) {
    throw new Error(
      `Payload (${formatBytes(encrypted.length)}) exceeds audio capacity (${formatBytes(capacity)}).`,
    );
  }

  log(`Embedding ${formatBytes(encrypted.length)} into ${wavInfo.channels}ch ${wavInfo.sampleRate}Hz WAV...`, 'info');

  // Clone the buffer and modify LSBs
  const output = new Uint8Array(buffer.slice(0));
  const bytesPerSample = wavInfo.bitsPerSample / 8;

  // Convert data to bits
  const bits: number[] = [];
  for (const byte of embedData) {
    for (let b = 7; b >= 0; b--) {
      bits.push((byte >> b) & 1);
    }
  }

  // Modify LSB of each sample
  for (let i = 0; i < bits.length; i++) {
    const sampleOffset = wavInfo.dataOffset + i * bytesPerSample;
    if (sampleOffset >= output.length) break;

    // Modify LSB of the first byte of each sample
    output[sampleOffset] = (output[sampleOffset] & 0xFE) | bits[i];
  }

  const blob = new Blob([output], { type: 'audio/wav' });
  const baseName = carrierFile.name.replace(/\.[^.]+$/, '');

  log(`Carrier: ${formatBytes(carrierFile.size)} | Capacity: ${formatBytes(capacity)}`, 'ok');

  return {
    blob,
    filename: `${baseName}_stego.wav`,
    carrierSize: carrierFile.size,
    outputSize: output.length,
    payloadSize: encrypted.length,
    sampleRate: wavInfo.sampleRate,
    channels: wavInfo.channels,
    bitsPerSample: wavInfo.bitsPerSample,
    capacity,
  };
}

export async function extractAudio(
  file: File,
  password: string,
  log: (msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => void,
): Promise<AudioExtractResult> {
  log('Reading WAV file...', 'info');
  const buffer = await file.arrayBuffer();
  const wavInfo = parseWavHeader(buffer);
  const data = new Uint8Array(buffer);
  const bytesPerSample = wavInfo.bitsPerSample / 8;

  log('Extracting LSB data from audio samples...', 'info');

  // Extract LSBs from all samples
  const totalSamples = Math.floor(wavInfo.dataSize / bytesPerSample);
  const lsbBits: number[] = [];
  for (let i = 0; i < totalSamples; i++) {
    const sampleOffset = wavInfo.dataOffset + i * bytesPerSample;
    if (sampleOffset >= data.length) break;
    lsbBits.push(data[sampleOffset] & 1);
  }

  // Convert first bytes and check magic
  const magicBytes = bitsToBytes(lsbBits.slice(0, AUDIO_MAGIC.length * 8));
  for (let i = 0; i < AUDIO_MAGIC.length; i++) {
    if (magicBytes[i] !== AUDIO_MAGIC[i]) {
      throw new Error('No hidden audio data found (magic mismatch)');
    }
  }

  // Read length
  const lenBits = lsbBits.slice(AUDIO_MAGIC.length * 8, (AUDIO_MAGIC.length + 4) * 8);
  const lenBytes = bitsToBytes(lenBits);
  const payloadLen = new DataView(new Uint8Array(lenBytes).buffer).getUint32(0, false);

  if (payloadLen === 0 || payloadLen > totalSamples) {
    throw new Error('Invalid payload length in audio data');
  }

  // Extract payload
  const startBit = (AUDIO_MAGIC.length + 4) * 8;
  const payloadBits = lsbBits.slice(startBit, startBit + payloadLen * 8);
  const encrypted = new Uint8Array(bitsToBytes(payloadBits));

  // Decrypt if password
  const raw = password ? await decrypt(encrypted, password) : encrypted;

  // Check if it's a text message (prefix 0x01)
  if (raw[0] === 0x01) {
    const text = new TextDecoder().decode(raw.slice(1));
    log(`Text message extracted (${text.length} chars)`, 'ok');
    return { data: raw, isText: true, text };
  }

  log(`Extracted ${formatBytes(raw.length)} from audio`, 'ok');
  return { data: raw, isText: false };
}

function bitsToBytes(bits: number[]): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8 && i + b < bits.length; b++) {
      byte = (byte << 1) | bits[i + b];
    }
    bytes.push(byte);
  }
  return bytes;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export { parseWavHeader, type WavInfo };
