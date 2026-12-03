import { Hono } from "hono";
import { API_VERSION, SERVER_VERSION } from "../version.js";

const app = new Hono();

app.get("/api/health", (c) => {
  return c.json({
    app: "media-launcher",
    pid: process.pid,
    version: SERVER_VERSION,
    apiVersion: API_VERSION,
  });
});

export default app;
