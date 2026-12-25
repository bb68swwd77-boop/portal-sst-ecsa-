import { prisma } from "../lib/prisma";
import { assignmentRowSelect, summarizeUserAssignments } from "./courses.service";

export interface ReportFilters {
  courseId?: string;
  company?: string;
  status?: "pending" | "in_progress" | "completed" | "overdue";
  search?: string;
}

export interface ReportRow {
  userId: string;
  userName: string;
  email: string;
  company: string | null;
  area: string | null;
  courseId: string;
  courseTitle: string;
  status: "pending" | "in_progress" | "completed" | "overdue";
  percent: number;
  approvedModules: string[];
  bestScore: number | null;
  certificateCode: string | null;
  dueAt: Date | null;
  completedAt: Date | null;
  // Tiempo total del usuario con el portal abierto (el mismo valor en todas sus filas).
  connectionSeconds: number;
}

// Agrupa filas por usuario.
function groupByUser<T extends { userId: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.userId);
    if (list) list.push(row);
    else map.set(row.userId, [row]);
  }
  return map;
}

export async function buildTrainingReport(filters: ReportFilters): Promise<ReportRow[]> {
  // El reporte de capacitación es sobre capacitados, no administradores.
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { key: "user" },
      company: filters.company || undefined,
      ...(filters.search
        ? {
            OR: [
              { firstName: { contains: filters.search, mode: "insensitive" } },
              { lastName: { contains: filters.search, mode: "insensitive" } },
              { email: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      company: true,
      area: true,
      position: true,
      category: true,
      connectionSeconds: true,
    },
  });

  const courses = await prisma.course.findMany({
    where: { id: filters.courseId || undefined, status: "PUBLISHED" },
    select: {
      id: true,
      title: true,
      modules: {
        orderBy: { order: "asc" },
        select: { id: true, order: true, title: true, evaluation: { select: { id: true } }, lessons: { select: { id: true } } },
      },
    },
  });

  // Todo en unas pocas consultas: el costo ya no crece con cada persona.
  const userIds = users.map((u) => u.id);
  const [assignments, progressRows, attemptRows, certificateRows] = await Promise.all([
    prisma.courseAssignment.findMany({ where: { courseId: { in: courses.map((c) => c.id) } }, select: assignmentRowSelect }),
    prisma.lessonProgress.findMany({
      where: { userId: { in: userIds }, completedAt: { not: null } },
      select: { userId: true, lessonId: true },
    }),
    prisma.evaluationAttempt.findMany({
      where: { userId: { in: userIds }, status: "SUBMITTED" },
      select: { userId: true, evaluationId: true, passed: true, score: true },
    }),
    prisma.certificate.findMany({
      where: { userId: { in: userIds }, revokedAt: null },
      select: { userId: true, courseId: true, code: true, issuedAt: true },
    }),
  ]);
  const progressByUser = groupByUser(progressRows);
  const attemptsByUser = groupByUser(attemptRows);
  const certificatesByUser = groupByUser(certificateRows);

  const rows: ReportRow[] = [];

  for (const user of users) {
    const mine = summarizeUserAssignments(assignments, user);
    const completedLessonIds = new Set((progressByUser.get(user.id) ?? []).map((p) => p.lessonId));
    const attempts = attemptsByUser.get(user.id) ?? [];
    const certificates = certificatesByUser.get(user.id) ?? [];

    for (const course of courses) {
      const info = mine.get(course.id);
      if (!info) continue;
      // Solo los módulos asignados al usuario (todos, o los de sus asignaciones
      // por módulo puntual) cuentan para su avance.
      const visibleModules = info.moduleIds === null ? course.modules : course.modules.filter((m) => info.moduleIds!.has(m.id));

      const totalLessons = visibleModules.reduce((a, m) => a + m.lessons.length, 0);
      const completedLessons = visibleModules.reduce((a, m) => a + m.lessons.filter((l) => completedLessonIds.has(l.id)).length, 0);
      const evaluationIds = visibleModules.filter((m) => m.evaluation).map((m) => m.evaluation!.id);
      const courseAttempts = attempts.filter((a) => evaluationIds.includes(a.evaluationId));
      const passedEvals = evaluationIds.filter((id) => courseAttempts.some((a) => a.evaluationId === id && a.passed));
      const totalUnits = totalLessons + evaluationIds.length;
      const completedUnits = completedLessons + passedEvals.length;
      const percent = totalUnits === 0 ? 0 : Math.round((completedUnits / totalUnits) * 100);
      const courseCerts = certificates
        .filter((c) => c.courseId === course.id)
        .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime());
      const approvedModules = visibleModules
        .filter((m) => m.evaluation && passedEvals.includes(m.evaluation.id))
        .map((m) => `Módulo ${m.order} · ${m.title}`);
      const bestScore = courseAttempts.length ? Math.max(...courseAttempts.map((a) => a.score ?? 0)) : null;

      let status: ReportRow["status"] = "pending";
      if (totalUnits > 0 && percent === 100) status = "completed";
      else if (completedUnits > 0) status = "in_progress";
      if (info.dueAt && info.dueAt < new Date() && status !== "completed") status = "overdue";

      if (filters.status && filters.status !== status) continue;

      rows.push({
        userId: user.id,
        userName: `${user.firstName} ${user.lastName}`,
        email: user.email,
        company: user.company,
        area: user.area,
        courseId: course.id,
        courseTitle: course.title,
        status,
        percent,
        approvedModules,
        bestScore,
        certificateCode: courseCerts.length ? courseCerts.map((c) => c.code).join(" | ") : null,
        dueAt: info.dueAt,
        completedAt: percent === 100 && courseCerts.length ? courseCerts[courseCerts.length - 1].issuedAt : null,
        connectionSeconds: user.connectionSeconds,
      });
    }
  }

  return rows;
}

export function reportRowsToCsv(rows: ReportRow[]): string {
  const header = [
    "Usuario",
    "Correo",
    "Empresa",
    "Área",
    "Capacitación",
    "Estado",
    "Progreso (%)",
    "Módulos aprobados",
    "Mejor puntaje",
    "Tiempo de conexión (min)",
    "Códigos de certificados (uno por módulo)",
    "Fecha límite",
    "Fecha de aprobación",
  ];
  const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.userName,
        r.email,
        r.company,
        r.area,
        r.courseTitle,
        r.status,
        r.percent,
        r.approvedModules.join(" | "),
        r.bestScore ?? "",
        Math.round(r.connectionSeconds / 60),
        r.certificateCode ?? "",
        r.dueAt ? r.dueAt.toISOString() : "",
        r.completedAt ? r.completedAt.toISOString() : "",
      ]
        .map(escape)
        .join(",")
    );
  }
  return lines.join("\n");
}
