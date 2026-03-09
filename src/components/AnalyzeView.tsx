import { useState, useCallback, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import DropZone from './DropZone';
import ImageCompareSlider from './ImageCompareSlider';
import {
  getCarrierInfo, getLsbCapacity, getLsbCapacityRgba, formatSize,
  computeHistogram, generateLsbMap, hasEofMarker, chiSquaredTest, generateDiffMap,
  type RgbHistogram, type SteganalysisResult,
} from '../engine/stegoEngine';

interface AnalysisResult {
  name: string; size: number; isImage: boolean;
  width?: number; height?: number; type: string;
  lsbCapacity?: string; lsbRgbaCapacity?: string; hasEofData: boolean;
}

export default function AnalyzeView() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [lsbMapUrl, setLsbMapUrl] = useState<string | null>(null);
  const [histogram, setHistogram] = useState<RgbHistogram | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [bits, setBits] = useState(2);
  const [steganalysis, setSteganalysis] = useState<SteganalysisResult | null>(null);
  const [diffFile, setDiffFile] = useState<File | null>(null);
  const [diffUrl, setDiffUrl] = useState<string | null>(null);
  const [results, setResults] = useState<AnalysisResult | null>(null);

  const handleFile = useCallback(async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    setFile(f); setAnalyzing(true);
    setLsbMapUrl(null); setHistogram(null); setSteganalysis(null);
    setDiffFile(null); setDiffUrl(null);

    try {
      const info = await getCarrierInfo(f);
      const data = new Uint8Array(await f.arrayBuffer());
      const eofFound = hasEofMarker(data);

      const result: AnalysisResult = {
        name: info.name, size: info.size, isImage: info.isImage,
        width: info.width, height: info.height, type: info.type, hasEofData: eofFound,
      };

      if (info.isImage && info.width && info.height) {
        result.lsbCapacity = formatSize(getLsbCapacity(info.width, info.height, bits));
        result.lsbRgbaCapacity = formatSize(getLsbCapacityRgba(info.width, info.height, bits));
        setPreview(URL.createObjectURL(f));

        const [hist, steg] = await Promise.all([computeHistogram(f), chiSquaredTest(f)]);
        setHistogram(hist); setSteganalysis(steg);
        const mapBlob = await generateLsbMap(f, bits);
        setLsbMapUrl(URL.createObjectURL(mapBlob));
      } else {
        setPreview(null);
      }
      setResults(result);
      toast.success('Analysis complete');
    } catch {
      setResults(null);
      toast.error('Failed to analyze file');
    }
    finally { setAnalyzing(false); }
  }, [bits]);

  const regenerateLsbMap = useCallback(async (newBits: number) => {
    setBits(newBits);
    if (!file) return;
    const info = await getCarrierInfo(file);
    if (info.isImage) {
      const mapBlob = await generateLsbMap(file, newBits);
      setLsbMapUrl(URL.createObjectURL(mapBlob));
    }
  }, [file]);

  const handleDiffFile = useCallback(async (files: File[]) => {
    const f2 = files[0];
    if (!f2 || !file) return;
    setDiffFile(f2);
    try {
      const blob = await generateDiffMap(file, f2);
      setDiffUrl(URL.createObjectURL(blob));
      toast.success('Difference map generated');
    } catch {
      toast.error('Failed to generate difference map');
    }
  }, [file]);

  const verdictColor = (v: string) =>
    v === 'clean' ? 'var(--green)' : v === 'suspicious' ? 'var(--orange)' : 'var(--red)';
  const verdictLabel = (v: string) =>
    v === 'clean' ? 'Clean' : v === 'suspicious' ? 'Suspicious' : 'Likely Stego';

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }} className="stack">

      <div className="card">
        <div className="card-header"><span className="card-title">Analyze File</span></div>
        <DropZone onFiles={handleFile} multiple={false} label="Drop a file to analyze"
          hint="Detects hidden data, shows RGB histogram, LSB map & Chi-squared test">
          {file ? (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>🔬</div>
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{file.name}</div>
              <div className="file-size">{formatSize(file.size)}</div>
            </div>
          ) : undefined}
        </DropZone>
      </div>

      {analyzing && (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <div className="animate-spin" style={{ fontSize: '2rem', marginBottom: 12 }}>⏳</div>
          <div style={{ color: 'var(--text-secondary)' }}>Analyzing file...</div>
        </div>
      )}

      {results && !analyzing && (
        <>
          <div className="card animate-in">
            <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>Results</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
              <StatCard label="Size" value={formatSize(results.size)} />
              <StatCard label="Type" value={results.type || 'Unknown'} />
              {results.isImage && results.width && results.height && (
                <StatCard label="Dimensions" value={`${results.width}x${results.height}`} />
              )}
              {results.lsbCapacity && <StatCard label={`RGB Cap (${bits}b)`} value={results.lsbCapacity} />}
              {results.lsbRgbaCapacity && <StatCard label={`RGBA Cap (${bits}b)`} value={results.lsbRgbaCapacity} />}
              <StatCard label="EOF Data" value={results.hasEofData ? 'Detected' : 'Not detected'} highlight={results.hasEofData} />
            </div>
          </div>

          {steganalysis && (
            <div className="card animate-in">
              <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>Chi-Squared Steganalysis</span>
              <div style={{
                display: 'flex', alignItems: 'center', gap: 16, padding: 16,
                background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)', marginBottom: 16,
              }}>
                <div style={{
                  width: 56, height: 56, borderRadius: '50%',
                  background: `${verdictColor(steganalysis.verdict)}15`,
                  border: `2px solid ${verdictColor(steganalysis.verdict)}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '1.2rem', fontWeight: 800,
                  color: verdictColor(steganalysis.verdict), flexShrink: 0,
                }}>
                  {Math.round(steganalysis.probability * 100)}%
                </div>
                <div>
                  <div style={{ fontSize: '0.92rem', fontWeight: 700, color: verdictColor(steganalysis.verdict) }}>
                    {verdictLabel(steganalysis.verdict)}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    {steganalysis.details}
                  </div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
                <StatCard label="Avg Chi" value={steganalysis.chiSquared.toFixed(1)} />
                <StatCard label="Even/Odd R" value={steganalysis.lsbEvenOddRatio.r.toFixed(4)} />
                <StatCard label="Even/Odd G" value={steganalysis.lsbEvenOddRatio.g.toFixed(4)} />
                <StatCard label="Even/Odd B" value={steganalysis.lsbEvenOddRatio.b.toFixed(4)} />
              </div>
            </div>
          )}

          {results.isImage && (
            <div className="grid-2 animate-in">
              {preview && lsbMapUrl ? (
                <div className="card" style={{ gridColumn: '1 / -1' }}>
                  <div className="card-header">
                    <span className="card-title">LSB Analysis (Interactive)</span>
                    <select className="select" value={bits} onChange={e => regenerateLsbMap(Number(e.target.value))} style={{ width: 'auto' }}>
                      <option value={1}>1 bit</option>
                      <option value={2}>2 bits</option>
                      <option value={3}>3 bits</option>
                      <option value={4}>4 bits</option>
                    </select>
                  </div>
                  <ImageCompareSlider original={preview} modified={lsbMapUrl} modifiedLabel="LSB Map" />
                  <div className="field-hint" style={{ marginTop: 12 }}>
                    Drag the slider to compare original image with the LSB visualization. Uniform patterns in the LSB map may indicate hidden data.
                  </div>
                </div>
              ) : (
                <>
                  {preview && (
                    <div className="card">
                      <span className="card-title" style={{ display: 'block', marginBottom: 12 }}>Original Image</span>
                      <img src={preview} alt="Original" className="img-preview" style={{ width: '100%' }} />
                    </div>
                  )}
                  {lsbMapUrl && (
                    <div className="card">
                      <div className="card-header">
                        <span className="card-title">LSB Map</span>
                        <select className="select" value={bits} onChange={e => regenerateLsbMap(Number(e.target.value))} style={{ width: 'auto' }}>
                          <option value={1}>1 bit</option>
                          <option value={2}>2 bits</option>
                          <option value={3}>3 bits</option>
                          <option value={4}>4 bits</option>
                        </select>
                      </div>
                      <img src={lsbMapUrl} alt="LSB Map" className="img-preview" style={{ width: '100%' }} />
                      <div className="field-hint" style={{ marginTop: 8 }}>
                        Amplified visualization of least significant bits. Uniform patterns may indicate hidden data.
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {results.isImage && (
            <div className="card animate-in">
              <span className="card-title" style={{ display: 'block', marginBottom: 12 }}>Compare with Another Image</span>
              <DropZone onFiles={handleDiffFile} multiple={false} label="Drop another version to compare"
                hint="Shows amplified pixel differences between both images">
                {diffFile ? (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '1.5rem', marginBottom: 4 }}>🔍</div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>{diffFile.name}</div>
                  </div>
                ) : undefined}
              </DropZone>
              {diffUrl && (
                <div style={{ marginTop: 16 }}>
                  <span className="card-title" style={{ display: 'block', marginBottom: 8 }}>Difference Map (x50)</span>
                  {preview ? (
                    <ImageCompareSlider original={preview} modified={diffUrl} modifiedLabel="Difference" />
                  ) : (
                    <img src={diffUrl} alt="Diff" className="img-preview" style={{ width: '100%' }} />
                  )}
                  <div className="field-hint" style={{ marginTop: 8 }}>
                    Bright pixels = differences. Black = identical. Compare original vs stego.
                  </div>
                </div>
              )}
            </div>
          )}

          {histogram && (
            <div className="card animate-in">
              <span className="card-title" style={{ display: 'block', marginBottom: 16 }}>RGB Histogram</span>
              <div className="histogram-grid">
                <HistogramCanvas data={histogram.r} color="#f87171" label="Red (R)" />
                <HistogramCanvas data={histogram.g} color="#34d399" label="Green (G)" />
                <HistogramCanvas data={histogram.b} color="#60a5fa" label="Blue (B)" />
              </div>
              <div className="field-hint" style={{ marginTop: 12 }}>
                Anomalies in even/odd values may indicate LSB modification.
              </div>
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}

function StatCard({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`stat-card ${highlight ? 'highlight' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value" style={highlight ? { color: 'var(--orange)' } : undefined}>{value}</div>
    </div>
  );
}

function HistogramCanvas({ data, color, label }: { data: number[]; color: string; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    const max = Math.max(...data);
    if (max === 0) return;
    ctx.clearRect(0, 0, w, h);
    const barWidth = w / 256;
    for (let i = 0; i < 256; i++) {
      const barHeight = (data[i] / max) * h;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(i * barWidth, h - barHeight, barWidth, barHeight);
    }
  }, [data, color]);

  return (
    <div className="histogram-channel">
      <div className="histogram-label" style={{ color }}>{label}</div>
      <canvas ref={canvasRef} width={512} height={120}
        style={{ width: '100%', height: 80, borderRadius: 6 }} />
    </div>
  );
}
