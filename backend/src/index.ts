import fs from "fs";
import path from "path";

const envPath = path.resolve(__dirname, "..", ".env");
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

import express from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import * as yaml from "js-yaml";
import { conversationRoutes } from "./entities/conversation/routes";
import { messageRoutes } from "./entities/message/routes";
import { modelRoutes } from "./entities/model/routes";
import { chatRoutes } from "./chat/routes";
import { settingsRoutes } from "./entities/settings/routes";
import { toolRoutes } from "./tools/routes";
import { sandboxRoutes } from "./sandbox/routes";
import { skillRoutes } from "./skills/routes";
import { initDatabase } from "./db/schema";
import { scanSkills } from "./skills/manager";

const app = express();
app.use(cors());
app.use(express.json());

initDatabase();

const openapiPath = path.resolve(__dirname, "..", "openapi.yaml");
const openapiSpec = yaml.load(fs.readFileSync(openapiPath, "utf8")) as Record<string, unknown>;
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openapiSpec));
app.get("/api/openapi.yaml", (_req, res) => {
  res.sendFile(openapiPath);
});

app.use("/api/conversations", conversationRoutes);
app.use("/api", messageRoutes);
app.use("/api/models", modelRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/tools", toolRoutes);
app.use("/api/skills", skillRoutes);
app.use("/api/sandbox", sandboxRoutes);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

const PORT = parseInt(process.env.PORT || "3001", 10);
app.listen(PORT, () => {
  console.info(`Server running on http://localhost:${PORT}`);
});

// background warmup — load embedding model so first tool-call doesn't block
import("./tools/embeddings").then(m => m.warmup())
