import { Router, type IRouter, type Request, type Response } from "express";
import { requireAuth } from "../middlewares/auth";
import { db, incidentsTable, sitesTable } from "@workspace/db";
import { desc, eq, gte } from "drizzle-orm";

const router: IRouter = Router();

const CLIENTS = new Map<string, Response>();

export function broadcastNotification(payload: unknown): void {
  const data = JSON.stringify(payload);
  for (const [id, res] of CLIENTS) {
    try {
      res.write(`data: ${data}\n\n`);
    } catch {
      CLIENTS.delete(id);
    }
  }
}

router.get("/notifications/stream", requireAuth, (req: Request, res: Response) => {
  const clientId = `${Date.now()}-${Math.random()}`;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: "connected", clientId })}\n\n`);

  CLIENTS.set(clientId, res);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      CLIENTS.delete(clientId);
    }
  }, 25_000);

  req.on("close", () => {
    clearInterval(keepAlive);
    CLIENTS.delete(clientId);
  });
});

router.get("/notifications/recent", requireAuth, async (_req: Request, res: Response) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await db
      .select({
        id: incidentsTable.id,
        siteId: incidentsTable.siteId,
        siteName: sitesTable.name,
        incidentType: incidentsTable.incidentType,
        severity: incidentsTable.severity,
        status: incidentsTable.status,
        title: incidentsTable.title,
        startedAt: incidentsTable.startedAt,
        updatedAt: incidentsTable.updatedAt,
      })
      .from(incidentsTable)
      .innerJoin(sitesTable, eq(incidentsTable.siteId, sitesTable.id))
      .where(gte(incidentsTable.startedAt, since))
      .orderBy(desc(incidentsTable.startedAt))
      .limit(50);

    return res.json(
      rows.map((r) => ({
        id: r.id,
        siteId: r.siteId,
        siteName: r.siteName,
        incidentType: r.incidentType,
        severity: r.severity,
        status: r.status,
        title: r.title,
        startedAt: r.startedAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  } catch {
    return res.status(500).json({ error: "internal_error" });
  }
});

export default router;
