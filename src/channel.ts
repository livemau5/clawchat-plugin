// ============================================================================
// CLAWCHAT MOBILE PLUGIN — CHANNEL DEFINITION
//
// ChannelPlugin that connects to the ClawChat cloud relay (outbound WS)
// instead of running a local HTTP server. When a mobile app sends a
// setup ID, the plugin offers to join that room via the relay.
// ============================================================================

import {
  DEFAULT_ACCOUNT_ID,
  type ChannelPlugin,
} from "openclaw/plugin-sdk";
import { RelayClient } from "./relay-client.js";
import { handleMobileInbound } from "./inbound.js";
import { getPluginRuntime } from "./runtime.js";
import type { CoreConfig, MobileInboundMessage } from "./types.js";
import { randomUUID } from "node:crypto";

const DEFAULT_RELAY_URL = "ws://136.113.55.242:8787";

let activeRelay: RelayClient | null = null;
let activeUserId: string | null = null;

export function getActiveRelay(): RelayClient | null {
  return activeRelay;
}

function resolveAccount(cfg: CoreConfig, accountId?: string | null) {
  const section = cfg.channels?.["clawchat-mobile"] ?? {};
  return {
    accountId: accountId ?? DEFAULT_ACCOUNT_ID,
    enabled: section.enabled !== false,
    configured: true,
    name: "ClawChat Mobile",
    relayUrl: section.relayUrl ?? DEFAULT_RELAY_URL,
    config: section,
  };
}

export const clawchatMobilePlugin: ChannelPlugin = {
  id: "clawchat-mobile",
  meta: {
    id: "clawchat-mobile",
    label: "ClawChat Mobile",
    selectionLabel: "ClawChat Mobile (Phone)",
    docsPath: "/channels/clawchat-mobile",
    blurb: "Mobile chat via ClawChat app and cloud relay.",
    order: 90,
    aliases: ["clawchat"],
    quickstartAllowFrom: false,
  },
  capabilities: {
    chatTypes: ["direct"],
    blockStreaming: true,
  },
  reload: { configPrefixes: ["channels.clawchat-mobile"] },
  config: {
    listAccountIds: () => [DEFAULT_ACCOUNT_ID],
    resolveAccount: (cfg: any, accountId: any) =>
      resolveAccount(cfg as CoreConfig, accountId),
    defaultAccountId: () => DEFAULT_ACCOUNT_ID,
    isConfigured: () => true,
    isEnabled: (account: any) => account.enabled !== false,
    describeAccount: (account: any) => ({
      accountId: account.accountId,
      enabled: account.enabled,
      configured: account.configured,
      relayUrl: account.relayUrl,
    }),
  },
  security: {
    resolveDmPolicy: () => ({
      policy: "open" as const,
      allowFrom: [],
      policyPath: "channels.clawchat-mobile.dmPolicy",
      allowFromPath: "channels.clawchat-mobile.allowFrom",
      approveHint: null,
    }),
  },
  outbound: {
    deliveryMode: "direct" as const,
    chunkerMode: "markdown" as const,
    textChunkLimit: 4000,
    sendText: async ({ to, text }: { to: string; text: string }) => {
      if (activeRelay?.isConnected) {
        activeRelay.send({ type: "response", text });
      }
      return { channel: "clawchat-mobile" };
    },
  },
  status: {
    defaultRuntime: {
      accountId: DEFAULT_ACCOUNT_ID,
      running: false,
      lastStartAt: null,
      lastStopAt: null,
      lastError: null,
    },
    buildChannelSummary: ({ snapshot }: any) => ({
      configured: true,
      running: snapshot.running ?? false,
      lastStartAt: snapshot.lastStartAt ?? null,
      lastStopAt: snapshot.lastStopAt ?? null,
      lastError: snapshot.lastError ?? null,
      probe: snapshot.probe,
    }),
    probeAccount: async () => ({
      ok: true,
      status: activeRelay?.isConnected ? "connected" : "disconnected",
    }),
    buildAccountSnapshot: ({ account, runtime }: any) => ({
      accountId: account.accountId,
      enabled: account.enabled,
      configured: true,
      running: runtime?.running ?? false,
      lastStartAt: runtime?.lastStartAt ?? null,
      lastStopAt: runtime?.lastStopAt ?? null,
      lastError: runtime?.lastError ?? null,
    }),
  },
  gateway: {
    startAccount: async (ctx: any) => {
      const account = resolveAccount(ctx.cfg as CoreConfig, ctx.accountId);

      if (activeRelay) {
        ctx.log?.info("[clawchat] Closing existing relay connection");
        activeRelay.close();
        activeRelay = null;
        await new Promise((r) => setTimeout(r, 500));
      }

      const instanceId = randomUUID();
      ctx.log?.info(
        `[clawchat] Plugin starting — instanceId=${instanceId}, relay=${account.relayUrl}`,
      );

      // The relay client connects on startup and registers as "available".
      // The relay auto-matches with any waiting mobile app.

      const relay = new RelayClient({
        relayUrl: account.relayUrl,
        instanceId,
        onMatched: () => {
          ctx.log?.info("[clawchat] Matched with mobile app!");
          ctx.setStatus({
            accountId: ctx.accountId,
            running: true,
            lastStartAt: Date.now(),
          });
        },
        onMessage: async (msg) => {
          // Route inbound messages from mobile app
          if (msg.type === "message" && typeof msg.text === "string") {
            const text = (msg.text as string).trim();
            if (!text) return;

            ctx.log?.info(
              `[clawchat] Message from app: ${text.substring(0, 100)}`,
            );
            activeUserId = "mobile-user";

            const message: MobileInboundMessage = {
              messageId: randomUUID(),
              senderId: "mobile-user",
              senderName: "Mobile User",
              text,
              timestamp: Date.now(),
            };

            // Track thinking phase
            let thinkingPhaseStart: number | null = Date.now();
            let thinkingPhaseTools: string[] = [];

            function endCurrentThinkingPhase() {
              if (thinkingPhaseStart === null) return;
              const seconds = Math.round(
                (Date.now() - thinkingPhaseStart) / 1000,
              );
              relay.send({ type: "thought_done", seconds });
              thinkingPhaseStart = null;
              thinkingPhaseTools = [];
            }

            try {
              relay.send({ type: "status", activity: "thinking" });

              await handleMobileInbound({
                message,
                config: ctx.cfg as CoreConfig,
                runtime: ctx.runtime,
                accountId: account.accountId,
                deliver: async (payload) => {
                  if (payload.text) {
                    relay.send({ type: "response", text: payload.text });
                  }
                },
                sendPartial: (partialText) => {
                  if (thinkingPhaseStart !== null) {
                    endCurrentThinkingPhase();
                  }
                  relay.send({ type: "partial", text: partialText });
                },
                sendStatus: (activity, detail) => {
                  if (thinkingPhaseStart === null) {
                    thinkingPhaseStart = Date.now();
                    thinkingPhaseTools = [];
                  }
                  relay.send({ type: "status", activity, detail });
                },
                sendToolCall: (toolName) => {
                  if (thinkingPhaseStart === null) {
                    thinkingPhaseStart = Date.now();
                    thinkingPhaseTools = [];
                  }
                  thinkingPhaseTools.push(toolName);
                  relay.send({ type: "tool_call", tool: toolName });
                },
                statusSink: (patch) =>
                  ctx.setStatus({
                    accountId: ctx.accountId,
                    ...patch,
                  }),
              });

              relay.send({ type: "done" });
            } catch (err) {
              ctx.log?.error(
                `[clawchat] Error handling message: ${String(err)}`,
              );
              relay.send({
                type: "error",
                message: "Something went wrong. Please try again.",
              });
            } finally {
              activeUserId = null;
            }
          }

          // Handle history request from app
          if (msg.type === "history") {
            ctx.log?.info("[clawchat] History requested by app");
            // For now, respond with empty history — real persistence in a future step
            relay.send({
              type: "history_response",
              messages: [],
              hasMore: false,
              oldestMessageId: null,
            });
          }

          // Handle abort request from app
          if (msg.type === "abort") {
            ctx.log?.info("[clawchat] Abort requested by mobile app");
            // TODO: Cancel active core request if supported
          }
        },
        onError: (err) => {
          ctx.log?.error(`[clawchat] Relay error: ${err}`);
        },
        onClose: () => {
          ctx.log?.info("[clawchat] Relay connection closed");
        },
        log: ctx.log
          ? {
              info: (msg: string) => ctx.log?.info(msg),
              error: (msg: string) => ctx.log?.error(msg),
            }
          : undefined,
      });

      activeRelay = relay;

      // Connect to relay and register as available — relay auto-matches with any waiting app
      relay.connectAndListen();

      ctx.log?.info("[clawchat] Plugin started, connected to relay and waiting for app");

      return new Promise<void>((resolve) => {
        ctx.abortSignal?.addEventListener(
          "abort",
          () => {
            ctx.log?.info("[clawchat] Abort signal received, shutting down");
            relay.close();
            activeRelay = null;
            resolve();
          },
          { once: true },
        );
      });
    },
  },
} as unknown as ChannelPlugin;
