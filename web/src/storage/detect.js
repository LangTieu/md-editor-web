import { FileSystemProvider } from './fs-access.js';
import { DownloadProvider } from './download.js';
export function availableProviders() {
  const download = new DownloadProvider();
  const fsa = new FileSystemProvider();
  return { primary: window.showOpenFilePicker && window.isSecureContext ? fsa : download, fsa, download };
}
