// ============================================================================
// CLAWCHAT MOBILE PLUGIN — RELAY CLIENT
//
// Outbound WebSocket connection to the ClawChat cloud relay server.
// Connects on startup and registers as available. The relay auto-matches
// with a waiting mobile app. Includes auto-reconnect with exponential backoff.
// ============================================================================

import WebSocket from "ws";

export type RelayClientOptions = {
  relayUrl: string;
  instanceId: string;
  onMessage: (data: Record<string, unknown>) => void;
  onMatched: () => void;
  onError: (err: string) => void;
  onClose: () => void;
  log?: { info: (msg: string) => void; error: (msg: string) => void };
};

export class RelayClient {
  private ws: WebSocket | null = null;
  private opts: RelayClientOptions;
  private _matched = false;
  private _closed = false;
  private _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private _reconnectAttempts = 0;
  private static readonly MAX_RECONNECT_ATTEMPTS = 20;

  constructor(opts: RelayClientOptions) {
    this.opts = opts;
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  get isMatched(): boolean {
    return this._matched;
  }

  /**
   * Connect to relay and register as available plugin.
   * Relay will auto-match with any waiting app.
   * Auto-reconnects on disconnect with exponential backoff.
   */
  connectAndListen(): void {
    this._closed = false;
    this._connect("plugin_available");
  }

  /** Connect to relay and send "offer" to join a setup room. */
  connectWithOffer(setupId: string): void {
    this._closed = false;
    this.close();
    this._matched = false;

    this.opts.log?.info(`[clawchat] Connecting to relay: ${this.opts.relayUrl}`);
    this.ws = new WebSocket(this.opts.relayUrl);

    this.ws.on("open", () => {
      this.opts.log?.info(`[clawchat] Connected to relay, sending offer for setupId=${setupId}`);
      this.send({
        type: "offer",
        setupId,
        instanceId: this.opts.instanceId,
      });
    });

    this._attachListeners();
  }

  /** Send a JSON message to the relay (forwarded to the mobile app). */
  send(data: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  /** Close the relay connection permanently (no auto-reconnect). */
  close(): void {
    this._closed = true;
    this._cancelReconnect();
    if (this.ws) {
      this.ws.removeAllListeners();
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.close();
      }
      this.ws = null;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PRIVATE
  // ══════════════════════════════════════════════════════════════════════════

  private _connect(handshakeType: "plugin_available" | "resume"): void {
    if (this._closed) return;

    if (this.ws) {
      this.ws.removeAllListeners();
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.close();
      }
      this.ws = null;
    }

    this._matched = false;
    this.opts.log?.info(
      `[clawchat] Connecting to relay: ${this.opts.relayUrl} (${handshakeType})`
    );
    this.ws = new WebSocket(this.opts.relayUrl);

    this.ws.on("open", () => {
      this._reconnectAttempts = 0;
      this.opts.log?.info(
        `[clawchat] Connected to relay, sending ${handshakeType} for instanceId=${this.opts.instanceId}`
      );
      this.send({
        type: handshakeType,
        instanceId: this.opts.instanceId,
      });
    });

    this._attachListeners();
  }

  private _attachListeners(): void {
    if (!this.ws) return;

    this.ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString()) as Record<string, unknown>;
        if (msg.type === "matched") {
          this._matched = true;
          this.opts.onMatched();
        } else if (msg.type === "error") {
          this.opts.onError(msg.message as string);
        } else {
          this.opts.onMessage(msg);
        }
      } catch (err) {
        this.opts.log?.error(`[clawchat] Failed to parse relay message: ${err}`);
      }
    });

    this.ws.on("error", (err) => {
      this.opts.log?.error(`[clawchat] Relay WS error: ${err.message}`);
    });

    this.ws.on("close", () => {
      this.opts.log?.info("[clawchat] Relay connection closed");
      this.opts.onClose();
      this._scheduleReconnect();
    });
  }

  private _scheduleReconnect(): void {
    if (this._closed) return;
    if (this._reconnectAttempts >= RelayClient.MAX_RECONNECT_ATTEMPTS) {
      this.opts.log?.error(
        `[clawchat] Max reconnect attempts (${RelayClient.MAX_RECONNECT_ATTEMPTS}) reached, giving up`
      );
      return;
    }

    const delay = Math.min(1000 * Math.pow(2, this._reconnectAttempts), 30000);
    this._reconnectAttempts++;

    this.opts.log?.info(
      `[clawchat] Reconnecting in ${delay}ms (attempt ${this._reconnectAttempts})`
    );

    this._reconnectTimer = setTimeout(() => {
      this._connect("plugin_available");
    }, delay);
  }

  private _cancelReconnect(): void {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }
}
