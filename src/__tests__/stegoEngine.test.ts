import { describe, it, expect } from 'vitest';
import { formatSize, getLsbCapacity, getLsbCapacityRgba, hasEofMarker } from '../engine/stegoEngine';

describe('formatSize', () => {
  it('should format bytes correctly', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1024)).toBe('1.0 KB');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(1048576)).toBe('1.0 MB');
    expect(formatSize(1073741824)).toBe('1.0 GB');
  });

  it('should handle negative as unlimited', () => {
    expect(formatSize(-1)).toBe('unlimited');
  });
});

describe('getLsbCapacity', () => {
  it('should calculate RGB LSB capacity', () => {
    // 100x100 image, 1 bit: (100*100*3*1)/8 - 4 = 3746
    expect(getLsbCapacity(100, 100, 1)).toBe(3746);
    // 100x100 image, 2 bits: (100*100*3*2)/8 - 4 = 7496
    expect(getLsbCapacity(100, 100, 2)).toBe(7496);
  });

  it('should calculate RGBA LSB capacity', () => {
    // 100x100 image, 1 bit: (100*100*4*1)/8 - 4 = 4996
    expect(getLsbCapacityRgba(100, 100, 1)).toBe(4996);
    // RGBA should always be > RGB for same params
    expect(getLsbCapacityRgba(100, 100, 2)).toBeGreaterThan(getLsbCapacity(100, 100, 2));
  });

  it('should handle small images', () => {
    expect(getLsbCapacity(1, 1, 1)).toBeLessThan(1);
    expect(getLsbCapacity(10, 10, 1)).toBe(33);
  });
});

describe('hasEofMarker', () => {
  const MAGIC = new Uint8Array([0x89, 0x53, 0x54, 0x47, 0x00, 0x02, 0xF0, 0x0D]);

  it('should detect EOF marker', () => {
    const data = new Uint8Array(100);
    // Place magic at offset 50
    data.set(MAGIC, 50);
    // Add 4 bytes for length after magic
    new DataView(data.buffer).setUint32(58, 10, false);
    expect(hasEofMarker(data)).toBe(true);
  });

  it('should return false when no marker present', () => {
    const clean = new Uint8Array(100);
    expect(hasEofMarker(clean)).toBe(false);
  });

  it('should handle data too small for marker', () => {
    const tiny = new Uint8Array(5);
    expect(hasEofMarker(tiny)).toBe(false);
  });
});

describe('audioEngine', () => {
  it('should calculate audio capacity correctly', async () => {
    const { getAudioCapacity } = await import('../engine/audioEngine');
    // 44100 samples * 2 bytes = 88200 data bytes
    // Capacity = 44100 / 8 - 4 (magic) - 4 (header) = 5508.5 -> 5504
    const capacity = getAudioCapacity(88200, 16);
    expect(capacity).toBe(5504);
  });

  it('should parse WAV headers', async () => {
    const { parseWavHeader } = await import('../engine/audioEngine');

    // Create a minimal valid WAV file (need extra bytes so the parser
    // can see the 'data' chunk header within its loop condition)
    const buffer = new ArrayBuffer(60);
    const view = new DataView(buffer);

    // RIFF header
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 52, true); // file size - 8
    writeString(view, 8, 'WAVE');

    // fmt chunk
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // chunk size
    view.setUint16(20, 1, true);  // PCM format
    view.setUint16(22, 2, true);  // 2 channels
    view.setUint32(24, 44100, true); // sample rate
    view.setUint32(28, 176400, true); // byte rate
    view.setUint16(32, 4, true);  // block align
    view.setUint16(34, 16, true); // bits per sample

    // data chunk
    writeString(view, 36, 'data');
    view.setUint32(40, 16, true);  // data size (16 bytes of audio)

    const info = parseWavHeader(buffer);
    expect(info.sampleRate).toBe(44100);
    expect(info.channels).toBe(2);
    expect(info.bitsPerSample).toBe(16);
    expect(info.dataOffset).toBe(44);
    expect(info.dataSize).toBe(16);
  });

  it('should reject non-WAV files', async () => {
    const { parseWavHeader } = await import('../engine/audioEngine');
    const buffer = new ArrayBuffer(44);
    expect(() => parseWavHeader(buffer)).toThrow('Not a valid WAV file');
  });
});

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}
