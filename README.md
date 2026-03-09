<div id="quick-start"></div><div id="features"></div><div id="tech-stack"></div>

# PixelVault

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT license">
  <a href="https://github.com/eyvergm1/PixelVault/commits/main"><img src="https://img.shields.io/github/last-commit/eyvergm1/PixelVault" alt="Last Commit"></a>
</p>

<p align="center">
  <code>PixelVault</code> Advanced steganography suite — hide files, text, and data inside images and audio files with AES-256 encryption. 100% client-side.
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#features">Features</a> ·
  <a href="#tech-stack">Tech Stack</a> ·
  <a href="#improvements">Improvements</a>
</p>

<h2 id="tech-stack">Keywords</h2>

`React 19` · `TypeScript` · `Vite` · `Framer Motion` · `JSZip` · `Web Workers` · `WebCrypto API` · `Vitest`

---

<h2 id="quick-start">Quick Start</h2>

```sh
git clone https://github.com/eyvergm1/PixelVault.git
cd PixelVault
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Build for production

```sh
npm run build
npm run preview
```

The `dist/` folder is ready to deploy on Vercel, Netlify, Cloudflare Pages, or any static hosting.

### Run tests

```sh
npm test
```

<h2 id="features">What can you do with PixelVault?</h2>

- **Hide files inside images** — LSB, LSB-RGBA, EOF, and Concat steganography methods
- **Hide text messages** — Direct AES-256-GCM encryption without ZIP overhead
- **Audio steganography** — Embed data in WAV audio files using LSB on PCM samples
- **Extract hidden data** — Auto-detect method and recover files or messages
- **Steganalysis tools** — Chi-squared test, RGB histogram, LSB visual map, pixel diff comparison
- **AES-256-GCM encryption** — PBKDF2 key derivation with 480K iterations
- **Folder drag & drop** — Drag entire directories to embed all files at once
- **100% client-side** — Your files never leave your device

<h2 id="improvements">Improvements over Stegano</h2>

| Feature | Description |
|---------|-------------|
| **Folder drag & drop** | Drop entire directories — recursive file reading via `webkitGetAsEntry()` API |
| **Web Worker acceleration** | Heavy operations (LSB bit manipulation, crypto, ZIP, audio) run off the main thread |
| **Audio steganography** | New engine for hiding data in WAV files (PCM 8/16/24/32-bit) |
| **Automated tests** | 17 tests with Vitest covering crypto, capacity calculations, WAV parsing, and EOF detection |
| **New UI** | Redesigned interface with purple/cyan theme, 5-section navigation, and responsive layout |

## Architecture

```mermaid
graph TD
    A[User] -->|Interacts| B(React UI)
    B --> C{Steganography Engine}
    C -->|Image| D[LSB / LSB-RGBA / EOF / Concat]
    C -->|Audio| E[WAV LSB Embedding]
    C -->|Crypto| F[AES-256-GCM + PBKDF2]
    D --> G[Web Worker]
    E --> G
    F --> G
    G -->|Returns| H[Processed Output]
```

## Project structure

```
src/
├── engine/
│   ├── cryptoUtils.ts      # AES-256-GCM + PBKDF2
│   ├── stegoEngine.ts       # LSB, LSB-RGBA, EOF, Concat
│   ├── audioEngine.ts       # Audio steganography (WAV)
│   ├── stegoWorker.ts       # Web Worker
│   └── workerBridge.ts      # Promise-based Worker API
├── components/
│   ├── EmbedView.tsx        # Hide files
│   ├── ExtractView.tsx      # Extract files
│   ├── TextView.tsx         # Hide text messages
│   ├── AudioView.tsx        # Audio steganography
│   ├── AnalyzeView.tsx      # Steganalysis tools
│   ├── DropZone.tsx         # Drag & drop + folders
│   └── LogPanel.tsx         # Operation log
├── __tests__/               # 17 Vitest tests
├── styles/global.css        # Design system
└── App.tsx                  # Main app
```

## License

This project is licensed under the [MIT License](https://github.com/eyvergm1/PixelVault/blob/main/LICENSE).
