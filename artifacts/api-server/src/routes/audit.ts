import { Router, type IRouter } from "express";
import { requireRole } from "../middlewares/auth";
import { queryAuditLogs } from "../services/audit";

const router: IRouter = Router();

router.get("/audit-logs", requireRole("operator"), async (req, res) => {
  try {
    const result = await queryAuditLogs({
      page: req.query["page"] ? Number(req.query["page"]) : 1,
      pageSize: req.query["pageSize"] ? Number(req.query["pageSize"]) : 50,
      action: typeof req.query["action"] === "string" ? req.query["action"] : undefined,
      resource: typeof req.query["resource"] === "string" ? req.query["resource"] : undefined,
      actorUsername: typeof req.query["actorUsername"] === "string" ? req.query["actorUsername"] : undefined,
      result: typeof req.query["result"] === "string" ? req.query["result"] : undefined,
      from: typeof req.query["from"] === "string" ? req.query["from"] : undefined,
      to: typeof req.query["to"] === "string" ? req.query["to"] : undefined,
      search: typeof req.query["search"] === "string" ? req.query["search"] : undefined,
    });
    return res.json(result);
  } catch {
    return res.status(500).json({ error: "internal_error" });
  }
});

export default router;
