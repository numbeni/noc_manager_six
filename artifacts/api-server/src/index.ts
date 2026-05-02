import app from "./app";
import { logger } from "./lib/logger";
import { startMonitoringScheduler } from "./monitoring/engine";
import { loadSitesFromFile } from "./monitoring/sites-loader";
import { getSettings } from "./services/settings";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");

  try {
    await loadSitesFromFile();
  } catch (err) {
    logger.error({ err }, "Failed to load sites from file");
  }

  // Resolve monitor interval. Precedence:
  //   1. app_settings.monitorIntervalMs (operator-controlled, live-updatable)
  //   2. MONITOR_INTERVAL_MS / MONITOR_INTERVAL_SECONDS env vars
  //   3. default 120_000ms (2 min), minimum 30_000ms.
  const settings = await getSettings(true);
  logger.info(
    { intervalMs: settings.monitorIntervalMs },
    "Monitor interval resolved",
  );
  startMonitoringScheduler(settings.monitorIntervalMs);
});
