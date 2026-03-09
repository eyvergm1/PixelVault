import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { useStore } from '../store/useStore';
import DropZone from './DropZone';
import LogPanel from './LogPanel';
import { extract, formatSize, type ExtractedFile, type StegoMethod } from '../engine/stegoEngine';

export default function ExtractView() {
  const [stegoFile, setStegoFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [method, setMethod] = useState<StegoMethod>('auto');
  const [bits, setBits] = useState(2);
  const [busy, setBusy] = useState(false);
  const [extractedFiles, setExtractedFiles] = useState<ExtractedFile[]>([]);
  const [textMessage, setTextMessage] = useState<string | null>(null);

  const { globalLogs, addLog, clearLogs } = useStore();

  const handleLog = useCallback((msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => {
    addLog(msg, tag);
    if (tag === 'err') toast.error(msg);
    else if (tag === 'warn') toast.warning(msg);
    else if (tag === 'ok') toast.success(msg);
  }, [addLog]);

  const handleStego = useCallback((files: File[]) => {
    if (files[0]) {
      setStegoFile(files[0]);
      setExtractedFiles([]);
      setTextMessage(null);
      clearLogs();
    }
  }, []);

  const handleExtract = useCallback(async () => {
    if (busy || !stegoFile) return;
    if (method !== 'concat' && password.length > 0 && password.length < 4) {
      handleLog('Password must be at least 4 characters', 'warn'); return;
    }
    setBusy(true); clearLogs(); setExtractedFiles([]); setTextMessage(null);
    try {
      const result = await extract(stegoFile, password, method, bits, handleLog);
      if (result.textMessage) setTextMessage(result.textMessage);
      else setExtractedFiles(result.files);
      handleLog(`Detected method: ${result.method}`, 'ok');
    } catch (err) {
      handleLog(err instanceof Error ? err.message : 'Unknown error', 'err');
    } finally { setBusy(false); }
  }, [busy, stegoFile, password, method, bits, handleLog, clearLogs]);

  const downloadFile = (file: ExtractedFile) => {
    const blob = new Blob([file.data.buffer as ArrayBuffer]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = file.name; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }} className="stack"
    >
      <div className="card">
        <div className="card-header">
          <span className="card-title">File with Hidden Data</span>
          {stegoFile && <span className="badge badge-info">{formatSize(stegoFile.size)}</span>}
        </div>
        <DropZone onFiles={handleStego} multiple={false} label="Drop the stego file here" hint="Image with LSB data or any file with EOF data">
          {stegoFile ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>🔎</div>
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{stegoFile.name}</div>
              <div className="file-size">{formatSize(stegoFile.size)}</div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginTop: 4 }}>Click to change</div>
            </div>
          ) : undefined}
        </DropZone>
      </div>

      <div className="card">
        <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>Extraction Options</span>
        <div className="options-row">
          <div className="field">
            <label className="field-label">Password {method === 'concat' ? '(N/A)' : '(optional)'}</label>
            <input type="password" className="input"
              placeholder={method === 'concat' ? 'N/A in Concat' : 'Leave empty if not used'}
              value={password} onChange={e => setPassword(e.target.value)}
              disabled={method === 'concat'}
            />
          </div>
          <div className="field">
            <label className="field-label">Method</label>
            <select className="select" value={method} onChange={e => setMethod(e.target.value as StegoMethod)}>
              <option value="auto">Auto-detect</option>
              <option value="lsb">LSB (RGB)</option>
              <option value="lsb-rgba">LSB-RGBA</option>
              <option value="eof">EOF</option>
              <option value="concat">Concat</option>
            </select>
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
        className="btn btn-primary btn-block"
        onClick={handleExtract}
        disabled={busy || !stegoFile || (method !== 'concat' && password.length > 0 && password.length < 4)}
      >
        {busy ? <><span className="animate-spin">⏳</span> Extracting...</> : 'Extract Files'}
      </button>

      {extractedFiles.length > 0 && (
        <div className="card animate-in">
          <div className="card-header">
            <span className="card-title">Extracted Files</span>
            <button className="btn btn-sm btn-primary" onClick={() => extractedFiles.forEach(f => downloadFile(f))}>
              Download All
            </button>
          </div>
          <div className="file-list">
            {extractedFiles.map((file, i) => (
              <div key={i} className="file-item" style={{ cursor: 'pointer' }} onClick={() => downloadFile(file)}>
                <div className="file-icon" style={{ background: 'rgba(16,185,129,0.12)' }}>📄</div>
                <div className="file-info">
                  <div className="file-name">{file.name}</div>
                  <div className="file-size">{formatSize(file.size)}</div>
                </div>
                <button className="btn btn-sm btn-ghost" onClick={e => { e.stopPropagation(); downloadFile(file); }}>
                  ⬇
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {textMessage && (
        <div className="card animate-in">
          <div className="card-header">
            <span className="card-title">Extracted Message</span>
          </div>
          <div style={{
            background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)', padding: 16,
            fontFamily: 'var(--font-mono)', fontSize: '0.84rem',
            lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}>
            {textMessage}
          </div>
          <button className="btn btn-sm btn-primary" style={{ marginTop: 12 }}
            onClick={() => navigator.clipboard.writeText(textMessage)}>
            Copy to clipboard
          </button>
        </div>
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
