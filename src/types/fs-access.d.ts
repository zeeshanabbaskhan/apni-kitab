// Minimal type shim for File System Access API browser-specific methods
// This helps TypeScript recognize window.showDirectoryPicker in projects where lib.dom doesn't include it yet.

interface Window {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
}
