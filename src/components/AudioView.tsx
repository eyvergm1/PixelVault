import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { useStore } from '../store/useStore';
import DropZone, { FileList } from './DropZone';
import LogPanel from './LogPanel';
import {
  embedAudio, extractAudio, getAudioCapacity, parseWavHeader,
} from '../engine/audioEngine';
import { formatSize } from '../engine/stegoEngine';
import { encrypt } from '../engine/cryptoUtils';

type AudioMode = 'embed' | 'extract';

export default function AudioView() {
  const [mode, setMode] = useState<AudioMode>('embed');
  const [carrier, setCarrier] = useState<File | null>(null);
  const [wavInfo, setWavInfo] = useState<{ sampleRate: number; channels: number; bitsPerSample: number; capacity: number } | null>(null);
  const [filesToHide, setFilesToHide] = useState<File[]>([]);
  const [textMsg, setTextMsg] = useState('');
  const [payloadType, setPayloadType] = useState<'files' | 'text'>('text');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [extractedText, setExtractedText] = useState<string | null>(null);

  const { globalLogs, addLog, clearLogs } = useStore();

  const handleLog = useCallback((msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => {
    addLog(msg, tag);
    if (tag === 'err') toast.error(msg);
    else if (tag === 'warn') toast.warning(msg);
    else if (tag === 'ok') toast.success(msg);
  }, [addLog]);

  const handleCarrier = useCallback(async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'wav') { handleLog('Only WAV files are supported as audio carriers', 'warn'); return; }
    setCarrier(file);
    try {
      const buffer = await file.arrayBuffer();
      const info = parseWavHeader(buffer);
      const capacity = getAudioCapacity(info.dataSize, info.bitsPerSample);
      setWavInfo({ sampleRate: info.sampleRate, channels: info.channels, bitsPerSample: info.bitsPerSample, capacity });
    } catch (err) {
      handleLog(err instanceof Error ? err.message : 'Failed to parse WAV', 'err');
      setWavInfo(null);
    }
  }, [handleLog]);

  const handleEmbed = useCallback(async () => {
    if (busy || !carrier) return;
    setBusy(true); clearLogs();
    try {
      let payload: Uint8Array;
      if (payloadType === 'text') {
        if (!textMsg.trim()) { handleLog('Write a message', 'warn'); setBusy(false); return; }
        const enc = new TextEncoder();
        const data = enc.encode(textMsg);
        const marked = new Uint8Array(data.length + 1);
        marked[0] = 0x01;
        marked.set(data, 1);
        payload = password ? await encrypt(marked, password) : marked;
      } else {
        if (filesToHide.length === 0) { handleLog('Add files to hide', 'warn'); setBusy(false); return; }
        // Simple: use first file's raw bytes for now
        const raw = new Uint8Array(await filesToHide[0].arrayBuffer());
        payload = password ? await encrypt(raw, password) : raw;
      }

      const result = await embedAudio(carrier, payload, '', handleLog);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url; a.download = result.filename; a.click();
      URL.revokeObjectURL(url);
      handleLog(`Downloading: ${result.filename}`, 'ok');
    } catch (err) {
      handleLog(err instanceof Error ? err.message : 'Unknown error', 'err');
    } finally { setBusy(false); }
  }, [busy, carrier, payloadType, textMsg, filesToHide, password, handleLog, clearLogs]);

  const handleExtract = useCallback(async () => {
    if (busy || !carrier) return;
    setBusy(true); clearLogs(); setExtractedText(null);
    try {
      const result = await extractAudio(carrier, password, handleLog);
      if (result.isText && result.text) {
        setExtractedText(result.text);
      } else {
        handleLog(`Extracted ${formatSize(result.data.length)} of raw data`, 'ok');
        const blob = new Blob([result.data.buffer as ArrayBuffer]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'extracted_data.bin'; a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      handleLog(err instanceof Error ? err.message : 'Unknown error', 'err');
    } finally { setBusy(false); }
  }, [busy, carrier, password, handleLog, clearLogs]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }} className="stack"
    >
      {/* Mode toggle */}
      <div style={{ display: 'flex', gap: 4, padding: 4, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
        <button className={`nav-item ${mode === 'embed' ? 'active' : ''}`} onClick={() => setMode('embed')} style={{ flex: 1 }}>
          Hide in Audio
        </button>
        <button className={`nav-item ${mode === 'extract' ? 'active' : ''}`} onClick={() => setMode('extract')} style={{ flex: 1 }}>
          Extract from Audio
        </button>
      </div>

      {/* WAV carrier */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">WAV Audio Carrier</span>
          {wavInfo && <span className="badge badge-cyan">Capacity: {formatSize(wavInfo.capacity)}</span>}
        </div>
        <DropZone onFiles={handleCarrier} multiple={false} label="Drop a WAV file here" hint="PCM WAV files only (8/16/24/32-bit)">
          {carrier ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>🎵</div>
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{carrier.name}</div>
              <div className="file-size">{formatSize(carrier.size)}</div>
              {wavInfo && (
                <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
                  {wavInfo.sampleRate}Hz &middot; {wavInfo.channels}ch &middot; {wavInfo.bitsPerSample}-bit
                </div>
              )}
            </div>
          ) : undefined}
        </DropZone>
      </div>

      {mode === 'embed' && (
        <>
          <div className="card">
            <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>Payload</span>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button className={`btn btn-sm ${payloadType === 'text' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPayloadType('text')}>
                Text Message
              </button>
              <button className={`btn btn-sm ${payloadType === 'files' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPayloadType('files')}>
                File
              </button>
            </div>
            {payloadType === 'text' ? (
              <textarea className="input" placeholder="Type your secret message..." value={textMsg} onChange={e => setTextMsg(e.target.value)} rows={5} />
            ) : (
              <>
                <DropZone onFiles={f => setFilesToHide(f)} multiple={false} label="Drop a file to hide" hint="Single file embedding in audio" />
                {filesToHide.length > 0 && <div style={{ marginTop: 12 }}><FileList files={filesToHide} onRemove={() => setFilesToHide([])} /></div>}
              </>
            )}
          </div>

          <div className="card">
            <div className="field">
              <label className="field-label">Password (optional)</label>
              <input type="password" className="input" placeholder="Leave empty for no encryption"
                value={password} onChange={e => setPassword(e.target.value)} />
            </div>
          </div>

          <button className="btn btn-success btn-block" onClick={handleEmbed} disabled={busy || !carrier}>
            {busy ? <><span className="animate-spin">⏳</span> Processing...</> : 'Hide in Audio'}
          </button>
        </>
      )}

      {mode === 'extract' && (
        <>
          <div className="card">
            <div className="field">
              <label className="field-label">Password (if encrypted)</label>
              <input type="password" className="input" placeholder="Leave empty if not used"
                value={password} onChange={e => setPassword(e.target.value)} />
            </div>
          </div>

          <button className="btn btn-primary btn-block" onClick={handleExtract} disabled={busy || !carrier}>
            {busy ? <><span className="animate-spin">⏳</span> Extracting...</> : 'Extract from Audio'}
          </button>

          {extractedText && (
            <div className="card animate-in">
              <div className="card-header"><span className="card-title">Extracted Message</span></div>
              <div style={{
                background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)', padding: 16,
                fontFamily: 'var(--font-mono)', fontSize: '0.84rem',
                lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
                {extractedText}
              </div>
              <button className="btn btn-sm btn-primary" style={{ marginTop: 12 }}
                onClick={() => navigator.clipboard.writeText(extractedText)}>
                Copy to clipboard
              </button>
            </div>
          )}
        </>
      )}

      {globalLogs.length > 0 && (
        <div className="card">
          <span className="card-title" style={{ display: 'block', marginBottom: 12 }}>Log</span>
          <LogPanel entries={globalLogs} />
        </div>
      )}
    </motion.div>
  );
}
