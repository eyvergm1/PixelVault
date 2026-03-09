import { useState, useCallback, useRef, type DragEvent } from 'react';
import { formatSize } from '../engine/stegoEngine';

interface DropZoneProps {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  allowFolders?: boolean;
  label: string;
  hint?: string;
  children?: React.ReactNode;
}

/** Recursively read all files from a dropped directory entry */
async function readDirectoryEntries(entry: FileSystemDirectoryEntry): Promise<File[]> {
  const files: File[] = [];
  const reader = entry.createReader();

  const readBatch = (): Promise<FileSystemEntry[]> =>
    new Promise((resolve, reject) => reader.readEntries(resolve, reject));

  let batch: FileSystemEntry[];
  do {
    batch = await readBatch();
    for (const e of batch) {
      if (e.isFile) {
        const file = await new Promise<File>((resolve, reject) =>
          (e as FileSystemFileEntry).file(resolve, reject),
        );
        files.push(file);
      } else if (e.isDirectory) {
        const nested = await readDirectoryEntries(e as FileSystemDirectoryEntry);
        files.push(...nested);
      }
    }
  } while (batch.length > 0);

  return files;
}

/** Extract files from DataTransfer, supporting folder drops */
async function extractFilesFromDrop(dataTransfer: DataTransfer, allowFolders: boolean): Promise<File[]> {
  if (allowFolders && dataTransfer.items) {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const entry = dataTransfer.items[i].webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }

    if (entries.some(e => e.isDirectory)) {
      const allFiles: File[] = [];
      for (const entry of entries) {
        if (entry.isDirectory) {
          const nested = await readDirectoryEntries(entry as FileSystemDirectoryEntry);
          allFiles.push(...nested);
        } else {
          const file = await new Promise<File>((resolve, reject) =>
            (entry as FileSystemFileEntry).file(resolve, reject),
          );
          allFiles.push(file);
        }
      }
      return allFiles;
    }
  }

  return Array.from(dataTransfer.files);
}

export default function DropZone({
  onFiles, accept, multiple = true, allowFolders = false, label, hint, children,
}: DropZoneProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  const handleDragEnter = useCallback((e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounter.current++;
    setIsDragActive(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) setIsDragActive(false);
  }, []);

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
  }, []);

  const handleDrop = useCallback(async (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    dragCounter.current = 0;
    setIsDragActive(false);

    const files = await extractFilesFromDrop(e.dataTransfer, allowFolders);
    if (files.length > 0) onFiles(multiple ? files : [files[0]]);
  }, [onFiles, multiple, allowFolders]);

  const handleClick = () => inputRef.current?.click();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 0) onFiles(multiple ? selected : [selected[0]]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleFolderClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    folderInputRef.current?.click();
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length > 0) onFiles(selected);
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  return (
    <div
      className={`dropzone ${isDragActive ? 'active' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onClick={handleClick}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleInputChange}
        style={{ display: 'none' }}
      />
      {allowFolders && (
        <input
          ref={folderInputRef}
          type="file"
          // @ts-expect-error webkitdirectory is not in the standard types
          webkitdirectory=""
          directory=""
          multiple
          onChange={handleFolderChange}
          style={{ display: 'none' }}
        />
      )}
      {children || (
        <>
          <div className="dropzone-icon"><UploadIcon /></div>
          <span className="dropzone-text">{label}</span>
          {hint && <span className="dropzone-hint">{hint}</span>}
          {allowFolders && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={handleFolderClick}
              style={{ marginTop: 4 }}
            >
              Select Folder
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function FileList({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (files.length === 0) return null;
  return (
    <div className="file-list">
      {files.map((file, i) => (
        <div key={`${file.name}-${i}`} className="file-item animate-in">
          <div className="file-icon" style={{ background: getFileColor(file.name) }}>
            {getFileEmoji(file.name)}
          </div>
          <div className="file-info">
            <div className="file-name">{file.name}</div>
            <div className="file-size">{formatSize(file.size)}</div>
          </div>
          <button className="file-remove" onClick={e => { e.stopPropagation(); onRemove(i); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

function getFileEmoji(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', bmp: '🖼', webp: '🖼', svg: '🖼',
    mp4: '🎬', avi: '🎬', mkv: '🎬', mov: '🎬',
    mp3: '🎵', wav: '🎵', flac: '🎵', ogg: '🎵', aac: '🎵',
    pdf: '📄', doc: '📄', docx: '📄', txt: '📝', md: '📝',
    zip: '📦', rar: '📦', '7z': '📦', tar: '📦', gz: '📦',
    py: '🐍', js: '⚡', ts: '💎', html: '🌐', css: '🎨',
    exe: '⚙', bat: '⚙', sh: '⚙',
  };
  return map[ext] ?? '📎';
}

function getFileColor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    png: 'rgba(139,92,246,0.12)', jpg: 'rgba(245,158,11,0.12)', jpeg: 'rgba(245,158,11,0.12)',
    gif: 'rgba(236,72,153,0.12)', bmp: 'rgba(6,182,212,0.12)',
    mp4: 'rgba(239,68,68,0.12)', mp3: 'rgba(16,185,129,0.12)',
    wav: 'rgba(6,182,212,0.12)', flac: 'rgba(6,182,212,0.12)',
    pdf: 'rgba(239,68,68,0.12)', zip: 'rgba(245,158,11,0.12)',
    py: 'rgba(16,185,129,0.12)', js: 'rgba(245,158,11,0.12)',
  };
  return map[ext] ?? 'rgba(255,255,255,0.04)';
}

function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}
