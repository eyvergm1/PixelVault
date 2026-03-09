import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import DropZone from './DropZone';
import LogPanel, { type LogEntry } from './LogPanel';
import {
  embedText, getCarrierInfo, formatSize,
  type CarrierInfo, type StegoMethod,
} from '../engine/stegoEngine';

export default function TextView() {
  const [carrier, setCarrier] = useState<File | null>(null);
  const [carrierInfo, setCarrierInfo] = useState<CarrierInfo | null>(null);
  const [carrierPreview, setCarrierPreview] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [method, setMethod] = useState<StegoMethod>('auto');
  const [bits, setBits] = useState(2);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogEntry[]>([]);

  const addLog = useCallback((msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => {
    setLog(prev => [...prev, { msg, tag }]);
  }, []);

  const handleCarrier = useCallback(async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setCarrier(file);
    const info = await getCarrierInfo(file);
    setCarrierInfo(info);
    setCarrierPreview(info.isImage ? URL.createObjectURL(file) : null);
  }, []);

  const charCount = new TextEncoder().encode(message).length;

  const handleEmbed = useCallback(async () => {
    if (busy) return;
    if (!message.trim()) { addLog('Write a message to hide', 'warn'); return; }
    if (!carrier) { addLog('Select a carrier file', 'warn'); return; }
    if (password.length < 4) { addLog('Password must be at least 4 characters', 'warn'); return; }
    setBusy(true); setLog([]);
    try {
      const result = await embedText(carrier, message, password, method, bits, addLog);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url; a.download = result.filename; a.click();
      URL.revokeObjectURL(url);
      addLog(`Downloading: ${result.filename}`, 'ok');
    } catch (err) {
      addLog(err instanceof Error ? err.message : 'Unknown error', 'err');
    } finally { setBusy(false); }
  }, [busy, message, carrier, password, method, bits, addLog]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }} className="stack"
    >
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Secret Message</span>
            <span className="badge badge-info">{charCount} bytes</span>
          </div>
          <textarea
            className="input"
            placeholder="Type your secret message here..."
            value={message} onChange={e => setMessage(e.target.value)}
            rows={8}
          />
          <div className="field-hint" style={{ marginTop: 8 }}>
            No ZIP overhead — direct AES-256-GCM encryption. Ideal for short messages.
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Carrier File</span>
            {carrierInfo && <span className="badge badge-cyan">{formatSize(carrierInfo.size)}</span>}
          </div>
          <DropZone onFiles={handleCarrier} multiple={false} label="Drop the carrier here" hint="Image for LSB &middot; Any file for EOF">
            {carrierPreview && carrierInfo ? (
              <div style={{ textAlign: 'center' }}>
                <img src={carrierPreview} alt="Carrier" className="img-preview" />
                <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {carrierInfo.name} &middot; {carrierInfo.width}&times;{carrierInfo.height}
                </div>
              </div>
            ) : carrierInfo ? (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>📎</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{carrierInfo.name}</div>
                <div className="file-size">{formatSize(carrierInfo.size)}</div>
              </div>
            ) : undefined}
          </DropZone>
        </div>
      </div>

      <div className="card">
        <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>Options</span>
        <div className="options-row">
          <div className="field">
            <label className="field-label">Method</label>
            <select className="select" value={method} onChange={e => setMethod(e.target.value as StegoMethod)}>
              <option value="auto">Auto</option>
              <option value="lsb">LSB (RGB)</option>
              <option value="lsb-rgba">LSB-RGBA (+33%)</option>
              <option value="eof">EOF (Universal)</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label">Password</label>
            <input type="password" className="input" placeholder="Min 4 characters"
              value={password} onChange={e => setPassword(e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label">LSB Bits</label>
            <select className="select" value={bits} onChange={e => setBits(Number(e.target.value))}>
              <option value={1}>1 bit</option>
              <option value={2}>2 bits</option>
              <option value={3}>3 bits</option>
              <option value={4}>4 bits</option>
            </select>
          </div>
        </div>
      </div>

      <button
        className="btn btn-success btn-block"
        onClick={handleEmbed}
        disabled={busy || !message.trim() || !carrier || password.length < 4}
      >
        {busy ? <><span className="animate-spin">⏳</span> Processing...</> : 'Hide Message'}
      </button>

      {log.length > 0 && (
        <div className="card">
          <span className="card-title" style={{ display: 'block', marginBottom: 12 }}>Log</span>
          <LogPanel entries={log} />
        </div>
      )}
    </motion.div>
  );
}
