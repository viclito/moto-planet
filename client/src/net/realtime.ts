import { Client, IMessage } from '@stomp/stompjs';
import { listJobs, type AuthSession, type ServiceJobDto } from './motoNet';

type RealtimeMode = 'ws' | 'poll';

function resolveRealtimeMode(): RealtimeMode {
  const configured = (import.meta.env.VITE_REALTIME_MODE as string | undefined)?.trim().toLowerCase();
  if (configured === 'poll') return 'poll';
  return 'ws';
}

function resolveWsUrl(): string {
  const configured = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (configured) return configured;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/moto`;
}

function connectPollingUpdates(
  session: AuthSession,
  onJobUpdate: (job: ServiceJobDto) => void,
  onConnectionChange: (connected: boolean) => void,
  onJobsSnapshot?: (jobs: ServiceJobDto[]) => void
): () => void {
  let cancelled = false;

  const poll = async () => {
    if (cancelled || document.visibilityState !== 'visible') return;
    try {
      const latest = await listJobs(session.accessToken);
      if (cancelled) return;
      onConnectionChange(true);
      if (onJobsSnapshot) {
        onJobsSnapshot(latest);
      } else {
        for (const job of latest) onJobUpdate(job);
      }
    } catch {
      if (!cancelled) onConnectionChange(false);
    }
  };

  void poll();
  const intervalId = window.setInterval(() => {
    void poll();
  }, 5000);

  const onVisible = () => {
    if (document.visibilityState === 'visible') void poll();
  };
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    cancelled = true;
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', onVisible);
    onConnectionChange(false);
  };
}

export function connectJobUpdates(
  session: AuthSession,
  onJobUpdate: (job: ServiceJobDto) => void,
  onConnectionChange: (connected: boolean) => void,
  onJobsSnapshot?: (jobs: ServiceJobDto[]) => void
): () => void {
  if (resolveRealtimeMode() === 'poll') {
    return connectPollingUpdates(session, onJobUpdate, onConnectionChange, onJobsSnapshot);
  }

  const client = new Client({
    brokerURL: resolveWsUrl(),
    connectHeaders: {
      Authorization: `Bearer ${session.accessToken}`,
    },
    reconnectDelay: 5000,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
    onConnect: () => {
      onConnectionChange(true);
      const isStaff = session.user.role === 'MECHANIC' || session.user.role === 'ADMIN';
      const destination = isStaff ? '/topic/jobs' : `/topic/user.${session.user.id}.jobs`;
      client.subscribe(destination, (frame: IMessage) => {
        try {
          const job = JSON.parse(frame.body) as ServiceJobDto;
          onJobUpdate(job);
        } catch {
          // ignore malformed event payload
        }
      });
    },
    onWebSocketClose: () => onConnectionChange(false),
    onStompError: () => onConnectionChange(false),
  });

  client.activate();

  return () => {
    onConnectionChange(false);
    void client.deactivate();
  };
}
