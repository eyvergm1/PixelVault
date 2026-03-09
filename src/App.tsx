import React, { useState, Suspense, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Toaster } from 'sonner';

const EmbedView = React.lazy(() => import('./components/EmbedView'));
const ExtractView = React.lazy(() => import('./components/ExtractView'));
const TextView = React.lazy(() => import('./components/TextView'));
const AudioView = React.lazy(() => import('./components/AudioView'));
const AnalyzeView = React.lazy(() => import('./components/AnalyzeView'));

type View = 'embed' | 'extract' | 'text' | 'audio' | 'analyze';

const NAV_ITEMS: { id: View; icon: string; label: string }[] = [
  { id: 'embed', icon: '🔐', label: 'Hide' },
  { id: 'text', icon: '💬', label: 'Text' },
  { id: 'audio', icon: '🎵', label: 'Audio' },
  { id: 'extract', icon: '🔓', label: 'Extract' },
  { id: 'analyze', icon: '🔬', label: 'Analyze' },
];

export default function App() {
  const [activeView, setActiveView] = useState<View>('embed');

  // Panic Mode: Double Esc reloads the app to wipe memory
  useEffect(() => {
    let lastEsc = 0;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const now = Date.now();
        if (now - lastEsc < 500) {
          window.location.reload();
        }
        lastEsc = now;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="app-layout">
      <Toaster position="top-center" richColors />
      {/* Header */}
      <header className="app-header">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="app-logo">PixelVault</h1>
        </motion.div>
        <motion.p
          className="app-subtitle"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.5 }}
        >
          Advanced steganography with AES-256 encryption &middot; Image &amp; Audio &middot; 100% client-side
        </motion.p>
        <motion.div
          className="security-pill"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4, duration: 0.3 }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          Your files never leave your device
        </motion.div>
      </header>

      {/* Navigation */}
      <motion.nav
        className="nav-bar"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3, duration: 0.4 }}
      >
        {NAV_ITEMS.map(item => (
          <button
            key={item.id}
            className={`nav-item ${activeView === item.id ? 'active' : ''}`}
            onClick={() => setActiveView(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </motion.nav>

      {/* Content */}
      <main style={{ flex: 1 }}>
        <AnimatePresence mode="wait">
          <Suspense fallback={<div style={{ textAlign: 'center', padding: '2rem' }}>Loading view...</div>}>
            {activeView === 'embed' && <EmbedView key="embed" />}
            {activeView === 'text' && <TextView key="text" />}
            {activeView === 'audio' && <AudioView key="audio" />}
            {activeView === 'extract' && <ExtractView key="extract" />}
            {activeView === 'analyze' && <AnalyzeView key="analyze" />}
          </Suspense>
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="app-footer">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0, flexWrap: 'wrap' }}>
          <span>LSB &middot; LSB-RGBA &middot; EOF &middot; Concat &middot; Audio LSB</span>
          <span className="divider">|</span>
          <span>AES-256-GCM &middot; PBKDF2</span>
          <span className="divider">|</span>
          <span>Chi-Squared Steganalysis &middot; Pixel Diff</span>
          <span className="divider">|</span>
          <span>Web Worker Accelerated</span>
        </div>
      </footer>
    </div>
  );
}
