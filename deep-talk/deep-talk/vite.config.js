// Runs the local page and a small private endpoint that turns your API key
// into a one-time session token. Your key stays here, on your computer;
// the browser page only ever sees the short-lived session token.

import { defineConfig, loadEnv } from "vite";
import fs from "node:fs";
import path from "node:path";

const NUANCE_API = "https://api.nuancelabs.ai/session-tokens";

function readEnv(mode) {
  // Re-read .env on every request, so a newly pasted key works without a restart.
  return loadEnv(mode, process.cwd(), "");
}

function sendText(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(message);
}

function nuanceTokenEndpoint(mode) {
  return {
    name: "nuance-token-endpoint",
    configureServer(server) {
      server.middlewares.use("/api/nuance-token", async (req, res) => {
        if (req.method !== "POST") return sendText(res, 405, "Use POST.");

        const env = readEnv(mode);
        const key = (env.NUANCE_API_KEY || "").trim();
        if (!key) {
          return sendText(res, 500,
            "No API key yet. Create a file named .env (copy .env.example), paste your key after NUANCE_API_KEY=, save, and try again.");
        }
        if (!key.startsWith("nk_")) {
          return sendText(res, 500,
            "The key in .env doesn't start with nk_. Check that you copied the server API key from Nuance Labs.");
        }

        let systemPrompt;
        try {
          // persona.md is read fresh each time, so edits apply to your next conversation.
          systemPrompt = fs.readFileSync(path.resolve("persona.md"), "utf8").trim();
        } catch {
          return sendText(res, 500, "Couldn't read persona.md. Make sure it's in the project folder.");
        }

        const expressiveness = Number(env.NUANCE_EXPRESSIVENESS ?? 1);
        const body = {
          end_user_id: (env.NUANCE_USER_ID || "local-user-1").trim(),
          personality: {
            system_prompt: systemPrompt.slice(0, 64000),
            persona_id: (env.NUANCE_PERSONA || "sam").trim().toLowerCase(),
          },
          interface_setup: {
            // The persona just talks; it doesn't hand tasks off to this page.
            delegation: { type: "none" },
            // Voice only: the persona never sees your camera.
            video: { input: { camera: false } },
            runtime_tools: { stay_quiet: true, end_call: true, call_time: true },
          },
          expressiveness: Number.isFinite(expressiveness)
            ? Math.min(2, Math.max(0, expressiveness))
            : 1,
        };

        try {
          const response = await fetch(NUANCE_API, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          });
          const text = await response.text();
          if (!response.ok) {
            console.error(`[nuance] token request failed (${response.status}): ${text}`);
            return sendText(res, response.status,
              `Nuance Labs turned down the request (${response.status}). ${text}`);
          }
          const data = JSON.parse(text);
          for (const warning of data.warnings || []) console.warn(`[nuance] ${warning}`);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ token: data.token }));
        } catch (error) {
          console.error("[nuance] could not reach Nuance Labs:", error);
          return sendText(res, 502, "Couldn't reach Nuance Labs. Check your internet connection.");
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [nuanceTokenEndpoint(mode)],
  server: {
    host: "127.0.0.1", // only reachable from this computer
    port: 5173,
    open: true,
  },
}));
