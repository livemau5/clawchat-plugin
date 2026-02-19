// ============================================================================
// CLAWCHAT MOBILE PLUGIN — TYPES
// ============================================================================

import type { OpenClawConfig } from "openclaw/plugin-sdk";

/** Extend OpenClawConfig with our channel-specific section. */
export interface CoreConfig extends OpenClawConfig {
  channels?: {
    "clawchat-mobile"?: {
      enabled?: boolean;
      relayUrl?: string;
    };
    [key: string]: unknown;
  };
}

/** Inbound message from mobile app (arrives through relay). */
export interface MobileInboundMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

/** Pairing data persisted to disk. */
export interface PairingRecord {
  deviceId: string;
  instanceId: string;
  createdAt: number;
}
