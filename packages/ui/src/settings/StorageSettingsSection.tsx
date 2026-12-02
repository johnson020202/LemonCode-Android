import { useMemo } from "react";
import type {
  StorageCleanRequest,
  StorageCleanResult,
  StorageManagementBridge,
  StorageUsageSnapshot,
} from "@lcode/shared";
import { StorageSection } from "@/resource-manager/storage/StorageSection.js";

function createHttpStorageBridge(): StorageManagementBridge {
  const listeners = new Set<(snapshot: StorageUsageSnapshot) => void>();
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let activeJobId: string | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const emitSnapshot = (snapshot: StorageUsageSnapshot) => {
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const pollSnapshot = (jobId: string) => {
    stopPolling();
    const tick = async () => {
      if (activeJobId !== jobId) return;
      try {
        const res = await fetch("/api/storage/snapshot", { credentials: "same-origin" });
        if (res.ok) {
          const snapshot = (await res.json()) as StorageUsageSnapshot | null;
          if (snapshot && snapshot.jobId === jobId) {
            emitSnapshot(snapshot);
            if (snapshot.status !== "scanning") {
              activeJobId = null;
              return;
            }
          }
        }
      } catch {
        // 单次轮询网络抖动不终止，继续下一次调度。
      }
      if (activeJobId === jobId) {
        pollTimer = setTimeout(() => {
          void tick();
        }, 250);
      }
    };
    pollTimer = setTimeout(() => {
      void tick();
    }, 60);
  };

  return {
    async startScan() {
      const res = await fetch("/api/storage/scan", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { jobId: string };
      activeJobId = data.jobId;
      pollSnapshot(data.jobId);
      return data;
    },

    async cancelScan(jobId: string) {
      if (activeJobId === jobId) {
        activeJobId = null;
        stopPolling();
      }
      await fetch("/api/storage/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ jobId }),
      });
    },

    async getSnapshot() {
      const res = await fetch("/api/storage/snapshot", { credentials: "same-origin" });
      if (!res.ok) return null;
      return (await res.json()) as StorageUsageSnapshot | null;
    },

    async clean(request: StorageCleanRequest): Promise<StorageCleanResult> {
      const res = await fetch("/api/storage/clean", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      return (await res.json()) as StorageCleanResult;
    },

    subscribeScanProgress(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          activeJobId = null;
          stopPolling();
        }
      };
    },

    async revealPath(absolutePath: string) {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(absolutePath).catch(() => {});
      }
    },
  };
}

export function StorageSettingsSection({ active }: { active: boolean }) {
  const bridge = useMemo(() => {
    if (typeof window === "undefined") return undefined;
    const desktopStorage = (
      window as { resourceManager?: { storage?: StorageManagementBridge } }
    ).resourceManager?.storage;
    return desktopStorage ?? createHttpStorageBridge();
  }, []);

  return <StorageSection bridge={bridge} active={active} />;
}
