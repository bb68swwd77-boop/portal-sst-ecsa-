import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

// Envoltura para handlers async: evita repetir try/catch en cada ruta.
export function asyncHandler<T extends (req: Request, res: Response, next: NextFunction) => Promise<unknown>>(fn: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// Manejador central: nunca expone detalles técnicos (stack, SQL, etc.) al cliente.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Datos inválidos.",
      fields: err.flatten().fieldErrors,
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }

  // Errores esperables de la base: dato único repetido y registro que ya no existe.
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Ya existe un registro con ese dato (código, correo u orden repetido)." });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ error: "El registro ya no existe. Recargue la página." });
    }
  }

  console.error("Error no controlado:", err);
  return res.status(500).json({ error: "No fue posible procesar la solicitud. Intente nuevamente." });
}
