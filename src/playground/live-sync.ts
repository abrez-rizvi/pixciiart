import { parseProjectSpec } from '../project/state';
import type { ProjectSpec } from '../project/types';

export interface LiveSyncController {
  isActive(): boolean;
  getFileName(): string;
  scheduleSave(): void;
}

export function createLiveProjectSync(opts: {
  enabled: boolean;
  getProject: () => ProjectSpec;
  onSyncBadge: (visible: boolean) => void;
  onRemoteProject: (proj: ProjectSpec, fitCamera: boolean) => void;
  onAssetUpdated: () => void;
  onError: (err: unknown) => void;
}): LiveSyncController {
  let syncActive = false;
  let localRev = 0;
  let syncedFileName = 'project.json';
  let applyingRemote = false;
  let saveTimer: number | null = null;
  let eventSource: EventSource | null = null;
  const syncClientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;

  const adopt = (remote: ProjectSpec, nextRev: number, fitCamera: boolean) => {
    applyingRemote = true;
    try {
      localRev = Math.max(localRev, nextRev);
      syncActive = true;
      opts.onSyncBadge(true);
      opts.onRemoteProject(remote, fitCamera);
    } finally {
      applyingRemote = false;
    }
  };

  const scheduleSave = () => {
    if (!syncActive || applyingRemote) return;
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      saveTimer = null;
      if (!syncActive || applyingRemote) return;
      try {
        const res = await fetch('/api/project', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: opts.getProject(), clientId: syncClientId }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { rev?: number };
        if (typeof data.rev === 'number') localRev = Math.max(localRev, data.rev);
      } catch {
        // Ignore transient offline save failures
      }
    }, 180);
  };

  if (opts.enabled) {
    void (async () => {
      try {
        const res = await fetch('/api/project', { cache: 'no-store' });
        if (res.ok) {
          const payload = (await res.json()) as { exists?: boolean; rev?: number; projectPath?: string; project?: unknown };
          if (payload.projectPath) syncedFileName = payload.projectPath.split(/[\\/]/).pop() || syncedFileName;
          if (payload.exists && payload.project) adopt(parseProjectSpec(payload.project), payload.rev ?? 1, true);
        }
      } catch {
        return;
      }

      if (typeof EventSource === 'undefined') return;
      eventSource = new EventSource('/api/events');
      eventSource.addEventListener('project-updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent<string>).data) as {
            rev?: number; clientId?: string; projectPath?: string; project?: unknown;
          };
          if (data.clientId === syncClientId || (typeof data.rev === 'number' && data.rev <= localRev)) return;
          if (data.projectPath) syncedFileName = data.projectPath.split(/[\\/]/).pop() || syncedFileName;
          if (data.project) adopt(parseProjectSpec(data.project), data.rev ?? localRev + 1, false);
        } catch (err) {
          opts.onError(err);
        }
      });
      eventSource.addEventListener('project-cleared', () => {
        syncActive = false;
        opts.onSyncBadge(false);
      });
      eventSource.addEventListener('asset-updated', opts.onAssetUpdated);
      eventSource.addEventListener('project-error', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent<string>).data) as { error?: string };
          if (data.error) opts.onError(data.error);
        } catch {
          // Ignore malformed error event
        }
      });
      window.addEventListener('beforeunload', () => eventSource?.close(), { once: true });
    })();
  }

  return {
    isActive: () => syncActive,
    getFileName: () => syncedFileName,
    scheduleSave,
  };
}
