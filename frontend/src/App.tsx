import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  connectGatewayStream,
  ensureVisitorSession,
  fetchStatus,
  fetchWorkflows,
} from './api/gateway';
import { Sidebar } from './components/Sidebar';
import { StudioWorkspace } from './components/StudioWorkspace';
import { TopBar } from './components/TopBar';
import { Dashboard } from './pages/Dashboard';
import { HistoryPage } from './pages/History';
import type {
  GenerationMode,
  LocalJobSummary,
  PageId,
  StatusSnapshot,
  WorkflowMetadata,
} from './types/api';

const FALLBACK_TITLES: Record<GenerationMode, string> = {
  t2i: 'Text to Image',
  i2i: 'Image to Image',
  t2v: 'Text to Video',
  i2v: 'Image to Video',
};

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [status, setStatus] = useState<StatusSnapshot | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowMetadata[]>([]);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [latestJobByMode, setLatestJobByMode] = useState<Partial<Record<GenerationMode, LocalJobSummary>>>({});
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  const mergeJobUpdate = useCallback((job: LocalJobSummary) => {
    setLatestJobByMode((prev) => ({
      ...prev,
      [job.mode]: job,
    }));
    if (job.status === 'completed') {
      setHistoryRefreshToken((n) => n + 1);
    }
  }, []);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      await ensureVisitorSession();
      const [statusData, workflowList] = await Promise.all([
        fetchStatus(),
        fetchWorkflows(),
      ]);
      setStatus(statusData);
      setWorkflows(workflowList);
      setGatewayError(null);

      // Hydrate latest active/recent job per mode if none loaded yet
      if (statusData.localQueue.jobs.length > 0) {
        setLatestJobByMode((prev) => {
          const next = { ...prev };
          for (const job of statusData.localQueue.jobs) {
            if (!next[job.mode] || job.status === 'running' || job.status === 'queued') {
              next[job.mode] = job;
            }
          }
          return next;
        });
      }
    } catch {
      setGatewayError('Gateway is unreachable');
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);

    const disconnectStream = connectGatewayStream({
      onStatus: (snapshot) => {
        setStatus(snapshot);
        setGatewayError(null);
      },
      onJobUpdate: (job) => {
        mergeJobUpdate(job);
      },
      onQueueUpdate: (queue) => {
        setStatus((prev) => (prev ? { ...prev, localQueue: queue } : prev));
      },
      onStreamState: (connected) => {
        setStreamConnected(connected);
      },
    });

    const poll = window.setInterval(() => {
      void loadData(false);
    }, 10000);

    return () => {
      disconnectStream();
      window.clearInterval(poll);
    };
  }, [loadData, mergeJobUpdate]);

  const workflowByMode = useMemo(() => {
    const map = new Map<string, WorkflowMetadata>();
    for (const wf of workflows) {
      map.set(wf.mode, wf);
    }
    return map;
  }, [workflows]);

  const comfyConnected = Boolean(status?.comfyui.connected && !gatewayError);
  const activeQueueCount =
    (status?.localQueue.activeCount ?? 0) + (status?.localQueue.pendingCount ?? 0);

  return (
    <div className="flex min-h-screen w-full text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelect={setActivePage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        comfyConnected={comfyConnected}
        gatewayReachable={!gatewayError}
        activeQueueCount={activeQueueCount}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activePage={activePage}
          status={status}
          gatewayError={gatewayError}
          streamConnected={streamConnected}
          isRefreshing={isRefreshing}
          onRefresh={() => void loadData(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {activePage === 'dashboard' && (
            <Dashboard
              status={status}
              workflows={workflows}
              gatewayError={gatewayError}
              streamConnected={streamConnected}
              onNavigate={setActivePage}
            />
          )}

          {(activePage === 't2i' ||
            activePage === 'i2i' ||
            activePage === 't2v' ||
            activePage === 'i2v') && (
            <StudioWorkspace
              workflow={workflowByMode.get(activePage)}
              fallbackTitle={FALLBACK_TITLES[activePage]}
              fallbackMode={activePage}
              comfyConnected={comfyConnected}
              turnstileRequired={Boolean(status?.security.turnstileEnabled)}
              latestJob={latestJobByMode[activePage]}
              onJobCreated={mergeJobUpdate}
            />
          )}

          {activePage === 'history' && (
            <HistoryPage refreshToken={historyRefreshToken} />
          )}
        </main>
      </div>
    </div>
  );
}
