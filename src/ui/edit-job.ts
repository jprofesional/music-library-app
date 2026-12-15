// Runs a metadata edit job (save, rename, undo) and follows its progress until it finishes.
import { api, type EditStatus } from './api';

const POLL_MS = 250;

export async function runEditJob(start: () => Promise<EditStatus>, onProgress?: (status: EditStatus) => void): Promise<EditStatus> {
  let status = await start();
  onProgress?.(status);
  while (status.state === 'running') {
    await new Promise((r) => setTimeout(r, POLL_MS));
    status = await api.editStatus();
    onProgress?.(status);
  }
  return status;
}
