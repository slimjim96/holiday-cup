import type { ClientMessage, ServerMessage } from '../types/protocol';

type MessageListener = (msg: ServerMessage) => void;
type StatusListener = (status: 'connecting' | 'open' | 'closed') => void;

export class WsClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();
  private queue: ClientMessage[] = [];
  private pingInterval: number | null = null;

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.notifyStatus('connecting');

    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      this.notifyStatus('open');
      while (this.queue.length > 0) {
        const msg = this.queue.shift();
        if (msg) socket.send(JSON.stringify(msg));
      }
      if (this.pingInterval !== null) window.clearInterval(this.pingInterval);
      this.pingInterval = window.setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.send({ type: 'ping' });
        }
      }, 25000);
    };

    socket.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data as string) as ServerMessage;
        this.listeners.forEach((cb) => cb(parsed));
      } catch {
        // Ignore malformed messages
      }
    };

    socket.onclose = () => {
      this.notifyStatus('closed');
      if (this.pingInterval !== null) {
        window.clearInterval(this.pingInterval);
        this.pingInterval = null;
      }
      // Automatic reconnect after short backoff
      window.setTimeout(() => {
        if (this.ws === socket) {
          this.ws = null;
          this.connect();
        }
      }, 1500);
    };
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.queue.push(msg);
      this.connect();
    }
  }

  public onMessage(cb: MessageListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public onStatus(cb: StatusListener): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private notifyStatus(status: 'connecting' | 'open' | 'closed'): void {
    this.statusListeners.forEach((cb) => cb(status));
  }
}

export const wsClient = new WsClient();
