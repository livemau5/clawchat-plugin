// ============================================================================
// CLAWCHAT MOBILE PLUGIN — ENTRY POINT
//
// OpenClaw plugin that bridges the ClawChat mobile app through a cloud
// relay server. Register the channel and expose a CLI command for pairing.
// ============================================================================

import type {
  ChannelPlugin,
  OpenClawPluginApi,
} from "openclaw/plugin-sdk";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";
import { clawchatMobilePlugin, getActiveRelay } from "./src/channel.js";
import { setPluginRuntime } from "./src/runtime.js";

const plugin: any = {
  id: "clawchat-mobile",
  name: "ClawChat Mobile",
  description:
    "Mobile chat channel — connects ClawChat phone app via cloud relay",
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    setPluginRuntime(api.runtime);
    api.registerChannel({ plugin: clawchatMobilePlugin as ChannelPlugin });

    // Register CLI command for manual pairing (fallback)
    if (api.registerCommand) {
      api.registerCommand({
        name: "clawchat-connect",
        description: "Connect to a mobile app by setup ID (manual fallback)",
        args: [
          {
            name: "setupId",
            description: "The setup ID displayed on the phone",
            required: true,
          },
        ],
        async execute(args: any) {
          const relay = getActiveRelay();
          if (!relay) {
            return "ClawChat plugin is not running. Start the channel first.";
          }
          const setupId = args.setupId || args._?.[0];
          if (!setupId) return "Usage: openclaw clawchat-connect <setupId>";
          relay.connectWithOffer(setupId);
          return `Connecting to mobile app with setup ID: ${setupId}...`;
        },
      } as any);
    }

    api.logger.info("[clawchat-mobile] Plugin registered");
  },
};

export default plugin;
