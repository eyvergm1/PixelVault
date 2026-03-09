import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { useStore } from '../store/useStore';
import DropZone, { FileList } from './DropZone';
import LogPanel from './LogPanel';
import {
  embed, getCarrierInfo, getLsbCapacity, getLsbCapacityRgba, formatSize,
  type CarrierInfo, type StegoMethod,
} from '../engine/stegoEngine';

export default function EmbedView() {
  const [filesToHide, setFilesToHide] = useState<File[]>([]);
  const [carrier, setCarrier] = useState<File | null>(null);
  const [carrierInfo, setCarrierInfo] = useState<CarrierInfo | null>(null);
  const [carrierPreview, setCarrierPreview] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [method, setMethod] = useState<StegoMethod>('auto');
  const [bits, setBits] = useState(2);
  const [busy, setBusy] = useState(false);

  const { globalLogs, addLog, clearLogs } = useStore();

  const handleLog = useCallback((msg: string, tag: 'info' | 'ok' | 'warn' | 'err') => {
    addLog(msg, tag);
    if (tag === 'err') toast.error(msg);
    else if (tag === 'warn') toast.warning(msg);
    else if (tag === 'ok') toast.success(msg);
  }, [addLog]);

  const handleAddFiles = useCallback((files: File[]) => {
    setFilesToHide(prev => {
      const existing = new Set(prev.map(f => f.name));
      return [...prev, ...files.filter(f => !existing.has(f.name))];
    });
  }, []);

  const handleRemoveFile = useCallback((index: number) => {
    setFilesToHide(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleCarrier = useCallback(async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setCarrier(file);
    const info = await getCarrierInfo(file);
    setCarrierInfo(info);
    setCarrierPreview(info.isImage ? URL.createObjectURL(file) : null);
  }, []);

  const capacityText = (): string => {
    if (!carrierInfo) return '';
    if (method === 'concat') return 'Concat: unlimited (no encryption)';
    if (method === 'eof') return 'EOF: unlimited capacity';
    if (carrierInfo.isImage && carrierInfo.width && carrierInfo.height) {
      if (method === 'lsb-rgba') return `RGBA capacity (${bits}b): ${formatSize(getLsbCapacityRgba(carrierInfo.width, carrierInfo.height, bits))}`;
      const cap = getLsbCapacity(carrierInfo.width, carrierInfo.height, bits);
      if (cap > 0) return `LSB capacity (${bits}b): ${formatSize(cap)}`;
      if (method === 'lsb') return 'Not a valid image for LSB';
    }
    if (method === 'auto') return 'EOF: unlimited capacity';
    return '';
  };

  const totalPayload = filesToHide.reduce((s, f) => s + f.size, 0);

  const handleEmbed = useCallback(async () => {
    if (busy) return;
    if (filesToHide.length === 0) { handleLog('Add files to hide', 'warn'); return; }
    if (!carrier) { handleLog('Select a carrier file', 'warn'); return; }
    if (method !== 'concat' && password.length > 0 && password.length < 4) {
      handleLog('Password must be at least 4 characters', 'warn'); return;
    }
    setBusy(true); clearLogs();
    try {
      const result = await embed(carrier, filesToHide, password, method, bits, handleLog);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url; a.download = result.filename; a.click();
      URL.revokeObjectURL(url);
      handleLog(`Downloading: ${result.filename}`, 'ok');
    } catch (err) {
      handleLog(err instanceof Error ? err.message : 'Unknown error', 'err');
    } finally { setBusy(false); }
  }, [busy, filesToHide, carrier, password, method, bits, handleLog, clearLogs]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="stack"
    >
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Files to Hide</span>
            {filesToHide.length > 0 && (
              <span className="badge badge-info">{filesToHide.length} files &middot; {formatSize(totalPayload)}</span>
            )}
          </div>
          <DropZone
            onFiles={handleAddFiles}
            allowFolders
            label="Drop files or folders here"
            hint="Click to browse &middot; Drag entire folders &middot; Any file type"
          />
          <div style={{ marginTop: 12 }}>
            <FileList files={filesToHide} onRemove={handleRemoveFile} />
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Carrier File</span>
            {carrierInfo && <span className="badge badge-cyan">{formatSize(carrierInfo.size)}</span>}
          </div>
          <DropZone
            onFiles={handleCarrier}
            multiple={false}
            label="Drop the carrier here"
            hint="Image (PNG, BMP) for LSB &middot; Any file for EOF"
          >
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
          {carrierInfo && (
            <div style={{ marginTop: 8, textAlign: 'center' }}>
              <span className="badge badge-success">{capacityText()}</span>
            </div>
          )}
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
              <option value="concat">Concat (Fast, no encryption)</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label">Password {method === 'concat' ? '(N/A)' : '(optional)'}</label>
            <input
              type="password" className="input"
              placeholder={method === 'concat' ? 'Not available in Concat' : 'Leave empty for no encryption'}
              value={password} onChange={e => setPassword(e.target.value)}
              disabled={method === 'concat'}
            />
          </div>
          <div className="field">
            <label className="field-label">LSB Bits</label>
            <select className="select" value={bits} onChange={e => setBits(Number(e.target.value))}>
              <option value={1}>1 bit (subtle)</option>
              <option value={2}>2 bits (balanced)</option>
              <option value={3}>3 bits (more capacity)</option>
              <option value={4}>4 bits (maximum)</option>
            </select>
          </div>
        </div>
      </div>

      <button
        className="btn btn-success btn-block"
        onClick={handleEmbed}
        disabled={busy || filesToHide.length === 0 || !carrier || (method !== 'concat' && password.length > 0 && password.length < 4)}
      >
        {busy ? <><span className="animate-spin">⏳</span> Processing...</> : 'Hide Files'}
      </button>

      {globalLogs.length > 0 && (
        <div className="card animate-in">
          <span className="card-title" style={{ display: 'block', marginBottom: 12 }}>Log</span>
          <LogPanel entries={globalLogs} />
        </div>
      )}
    </motion.div>
  );
}
