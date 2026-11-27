import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../config/env";
import { asyncHandler } from "../middleware/errorHandler";
import { buildTrainingReport, reportRowsToCsv } from "../services/reports.service";
import { audit } from "../lib/audit";

// Exportación de solo lectura para automatizaciones sin sesión de usuario (la hoja de
// Google que alimenta Power BI). Entrega el mismo CSV que "Exportar CSV" en Reportes.
// Está apagada mientras no exista la variable de entorno EXPORT_API_TOKEN.
export const exportRouter = Router();

const MIN_TOKEN_LENGTH = 32;

// Solo cuenta los intentos fallidos: frena a quien pruebe claves.
const exportRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

// Comparación en tiempo constante (sobre hashes, para igualar longitudes).
function sameToken(a: string, b: string): boolean {
  const hash = (v: string) => crypto.createHash("sha256").update(v).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

exportRouter.get(
  "/training",
  exportRateLimiter,
  asyncHandler(async (req, res) => {
    const expected = env.EXPORT_API_TOKEN?.trim() ?? "";
    if (expected.length < MIN_TOKEN_LENGTH) {
      res.status(404).json({ error: "Recurso no encontrado." });
      return;
    }

    // La clave viaja en un encabezado, nunca en la URL (las URLs quedan en los registros).
    const header = req.headers.authorization ?? "";
    const received = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!received || !sameToken(received, expected)) {
      await audit({ action: "report.export_api", result: "failure", req });
      res.status(401).json({ error: "Clave de exportación no válida." });
      return;
    }

    const rows = await buildTrainingReport({});
    await audit({ action: "report.export_api", result: "success", req, metadata: { rows: rows.length } });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(reportRowsToCsv(rows));
  })
);
