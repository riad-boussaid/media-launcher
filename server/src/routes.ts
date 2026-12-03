import { Hono } from "hono";
import health from "./routes/health.js";
import history from "./routes/history.js";
import ingest from "./routes/ingest.js";
import player from "./routes/player.js";
import remoteControl from "./routes/remote-control.js";
import settings from "./routes/settings.js";
import thumbnail from "./routes/thumbnail.js";
import watchLater from "./routes/watch-later.js";

const app = new Hono();

app.route("/", health);
app.route("/", thumbnail);
app.route("/", ingest);
app.route("/", player);
app.route("/", remoteControl);
app.route("/", history);
app.route("/", watchLater);
app.route("/", settings);

export default app;
