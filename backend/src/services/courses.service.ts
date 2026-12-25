import { prisma } from "../lib/prisma";
import type { AuthenticatedUser } from "../middleware/auth";
import { HttpError } from "../middleware/errorHandler";

interface UserForAssignment {
  id: string;
  company: string | null;
  area: string | null;
  position: string | null;
  category: string | null;
}

// Condiciones OR que identifican las asignaciones (de curso o de módulo
// puntual) que le corresponden a este usuario, por cualquiera de sus
// segmentaciones (usuario directo, empresa, área, cargo, categoría o "todos").
function buildAssignmentMatchFilter(user: UserForAssignment) {
  return [
    { targetType: "ALL" },
    { targetType: "USER", userId: user.id },
    user.company ? { targetType: "COMPANY", targetValue: user.company } : undefined,
    user.area ? { targetType: "AREA", targetValue: user.area } : undefined,
    user.position ? { targetType: "POSITION", targetValue: user.position } : undefined,
    user.category ? { targetType: "CATEGORY", targetValue: user.category } : undefined,
  ].filter(Boolean) as any;
}

export interface AssignmentRow {
  courseId: string;
  moduleId: string | null;
  targetType: string;
  targetValue: string | null;
  userId: string | null;
  dueAt: Date | null;
}

export const assignmentRowSelect = {
  courseId: true,
  moduleId: true,
  targetType: true,
  targetValue: true,
  userId: true,
  dueAt: true,
} as const;

// La misma regla que buildAssignmentMatchFilter, aplicada en memoria.
function assignmentMatchesUser(a: AssignmentRow, user: UserForAssignment): boolean {
  switch (a.targetType) {
    case "ALL":
      return true;
    case "USER":
      return a.userId === user.id;
    case "COMPANY":
      return Boolean(user.company) && a.targetValue === user.company;
    case "AREA":
      return Boolean(user.area) && a.targetValue === user.area;
    case "POSITION":
      return Boolean(user.position) && a.targetValue === user.position;
    case "CATEGORY":
      return Boolean(user.category) && a.targetValue === user.category;
    default:
      return false;
  }
}

// Por cada curso que le corresponde al usuario: a qué módulos accede (null =
// todos) y su fecha límite. Solo cuentan SUS asignaciones: la fecha puesta a
// otra área o empresa no le aplica. Si tiene varias, manda la más próxima.
export function summarizeUserAssignments(assignments: AssignmentRow[], user: UserForAssignment) {
  const byCourse = new Map<string, { moduleIds: Set<string> | null; dueAt: Date | null }>();
  for (const a of assignments) {
    if (!assignmentMatchesUser(a, user)) continue;
    const info = byCourse.get(a.courseId) ?? { moduleIds: new Set<string>(), dueAt: null };
    if (a.moduleId === null) info.moduleIds = null;
    else info.moduleIds?.add(a.moduleId);
    if (a.dueAt && (!info.dueAt || a.dueAt < info.dueAt)) info.dueAt = a.dueAt;
    byCourse.set(a.courseId, info);
  }
  return byCourse;
}

export async function getAssignedCourseIdsForUser(user: UserForAssignment): Promise<Set<string>> {
  const assignments = await prisma.courseAssignment.findMany({
    where: { OR: buildAssignmentMatchFilter(user) },
    select: { courseId: true },
  });
  return new Set(assignments.map((a) => a.courseId));
}

// Devuelve null si el usuario tiene acceso a TODOS los módulos del curso
// (alguna de sus asignaciones para este curso no está acotada a un módulo
// puntual), o el conjunto de ids de módulo a los que sí tiene acceso cuando
// todas sus asignaciones para este curso están acotadas a módulos específicos.
export async function getAccessibleModuleIds(user: UserForAssignment, courseId: string): Promise<Set<string> | null> {
  const assignments = await prisma.courseAssignment.findMany({
    where: { courseId, OR: buildAssignmentMatchFilter(user) },
    select: { moduleId: true },
  });
  if (assignments.some((a) => a.moduleId === null)) return null;
  return new Set(assignments.map((a) => a.moduleId as string));
}

export async function assertCourseAccess(currentUser: AuthenticatedUser, courseId: string) {
  if (currentUser.permissions.has("courses:view")) return; // admin ve todo
  const fullUser = await prisma.user.findUnique({ where: { id: currentUser.id } });
  if (!fullUser) throw new HttpError(404, "Usuario no encontrado.");
  const assigned = await getAssignedCourseIdsForUser(fullUser);
  if (!assigned.has(courseId)) {
    throw new HttpError(403, "No tiene acceso a esta capacitación.");
  }
}

export async function assertModuleAccess(currentUser: AuthenticatedUser, courseId: string, moduleId: string) {
  if (currentUser.permissions.has("courses:view")) return; // admin ve todo
  const fullUser = await prisma.user.findUnique({ where: { id: currentUser.id } });
  if (!fullUser) throw new HttpError(404, "Usuario no encontrado.");
  const accessible = await getAccessibleModuleIds(fullUser, courseId);
  if (accessible !== null && !accessible.has(moduleId)) {
    throw new HttpError(403, "No tiene acceso a este módulo.");
  }
}

export async function getDashboardForUser(currentUser: AuthenticatedUser) {
  const isAdmin = currentUser.permissions.has("courses:view");
  const userId = currentUser.id;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const assignments = await prisma.courseAssignment.findMany({
    where: { OR: buildAssignmentMatchFilter(user) },
    select: assignmentRowSelect,
  });
  const mine = summarizeUserAssignments(assignments, user);
  const assignedIds = [...mine.keys()];

  const courses = await prisma.course.findMany({
    where: { id: { in: assignedIds }, status: "PUBLISHED" },
    include: {
      modules: {
        orderBy: { order: "asc" },
        // Para el avance solo hacen falta los ids (no el texto de las lecciones).
        select: { id: true, lessons: { select: { id: true } }, evaluation: { select: { id: true } } },
      },
    },
  });

  const progressRows = await prisma.lessonProgress.findMany({
    where: { userId, lesson: { module: { courseId: { in: assignedIds } } } },
  });
  const completedLessonIds = new Set(progressRows.filter((p) => p.completedAt).map((p) => p.lessonId));

  const attempts = await prisma.evaluationAttempt.findMany({
    where: { userId, evaluation: { module: { courseId: { in: assignedIds } } }, status: "SUBMITTED" },
    orderBy: { submittedAt: "desc" },
  });

  // Un certificado por módulo aprobado (los del curso completo anteriores están revocados).
  const certificates = await prisma.certificate.findMany({ where: { userId, revokedAt: null } });
  const certCountByCourse = new Map<string, number>();
  for (const c of certificates) certCountByCourse.set(c.courseId, (certCountByCourse.get(c.courseId) ?? 0) + 1);

  const items = courses.map((course) => {
    // Solo se cuentan/muestran los módulos a los que el usuario tiene
    // acceso — un área con una asignación acotada a un módulo puntual no
    // debe ver el resto del curso reflejado en su avance ni conteo.
    const accessibleModuleIds = isAdmin ? null : mine.get(course.id)!.moduleIds;
    const visibleModules =
      accessibleModuleIds === null ? course.modules : course.modules.filter((m) => accessibleModuleIds.has(m.id));

    const totalLessons = visibleModules.reduce((acc, m) => acc + m.lessons.length, 0);
    const completedLessons = visibleModules.reduce(
      (acc, m) => acc + m.lessons.filter((l) => completedLessonIds.has(l.id)).length,
      0
    );
    const evaluationIds = visibleModules.filter((m) => m.evaluation).map((m) => m.evaluation!.id);
    const passedEvaluations = evaluationIds.filter((evalId) =>
      attempts.some((a) => a.evaluationId === evalId && a.passed)
    );

    const totalUnits = totalLessons + evaluationIds.length;
    const completedUnits = completedLessons + passedEvaluations.length;
    const percent = totalUnits === 0 ? 0 : Math.round((completedUnits / totalUnits) * 100);
    // El curso está completo cuando todas las lecciones y evaluaciones de los
    // módulos asignados están hechas (cada módulo aprobado emite su certificado).
    const dueAt = mine.get(course.id)!.dueAt;

    let status: "pending" | "in_progress" | "completed" | "overdue" = "pending";
    if (totalUnits > 0 && percent === 100) status = "completed";
    else if (completedUnits > 0) status = "in_progress";
    if (dueAt && dueAt < new Date() && status !== "completed") status = "overdue";

    return {
      id: course.id,
      code: course.code,
      title: course.title,
      description: course.description,
      imageUrl: course.imageUrl,
      durationMin: course.durationMin,
      moduleCount: visibleModules.length,
      percent,
      status,
      dueAt,
      certificateCount: certCountByCourse.get(course.id) ?? 0,
    };
  });

  const stats = {
    totalAssigned: items.length,
    completed: items.filter((i) => i.status === "completed").length,
    inProgress: items.filter((i) => i.status === "in_progress").length,
    pending: items.filter((i) => i.status === "pending").length,
    overdue: items.filter((i) => i.status === "overdue").length,
    certificates: items.reduce((acc, i) => acc + i.certificateCount, 0),
    overallPercent:
      items.length === 0 ? 0 : Math.round(items.reduce((acc, i) => acc + i.percent, 0) / items.length),
  };

  return { items, stats };
}

export async function getCourseDetailForUser(currentUser: AuthenticatedUser, courseId: string) {
  const isAdmin = currentUser.permissions.has("courses:view");
  const userId = currentUser.id;
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      modules: {
        orderBy: { order: "asc" },
        include: {
          lessons: {
            orderBy: { order: "asc" },
            include: {
              file: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } },
              files: {
                orderBy: { order: "asc" },
                include: { file: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } } },
              },
              links: { orderBy: { order: "asc" } },
            },
          },
          evaluation: { select: { id: true, title: true, description: true, passingScore: true, timeLimitMin: true, maxAttempts: true } },
        },
      },
    },
  });
  if (!course) throw new HttpError(404, "Capacitación no encontrada.");

  // Un módulo puede estar restringido a un grupo específico (ver
  // CourseAssignment.moduleId) — el resto de los módulos del curso ni
  // siquiera se incluyen en la respuesta para quien no tiene acceso.
  const accessibleModuleIds = isAdmin
    ? null
    : await getAccessibleModuleIds(await prisma.user.findUniqueOrThrow({ where: { id: userId } }), courseId);
  const visibleModules =
    accessibleModuleIds === null ? course.modules : course.modules.filter((m) => accessibleModuleIds.has(m.id));

  const progressRows = await prisma.lessonProgress.findMany({
    where: { userId, lesson: { module: { courseId } } },
  });
  const completedLessonIds = new Set(progressRows.filter((p) => p.completedAt).map((p) => p.lessonId));
  const progressByLessonId = new Map(progressRows.map((p) => [p.lessonId, p]));

  // Documentos (PDF) que este usuario ya abrió — la lección no se puede marcar
  // como completada hasta abrir todos los de la lección (ver markLessonComplete).
  const openedFiles = await prisma.fileOpen.findMany({ where: { userId }, select: { fileId: true } });
  const openedFileIds = new Set(openedFiles.map((o) => o.fileId));
  // Ídem para las tarjetas de enlace de video (LessonLink).
  const openedLinks = await prisma.lessonLinkOpen.findMany({ where: { userId }, select: { linkId: true } });
  const openedLinkIds = new Set(openedLinks.map((o) => o.linkId));

  const attempts = await prisma.evaluationAttempt.findMany({
    where: { userId, evaluation: { module: { courseId } } },
    orderBy: { attemptNumber: "desc" },
  });

  // Dentro de los módulos a los que tiene acceso, todos están disponibles
  // desde el inicio — la metodología ya no exige completar uno para
  // desbloquear el siguiente.
  const modules = visibleModules.map((m) => {
    const lessons = m.lessons.map((l) => ({
      id: l.id,
      title: l.title,
      order: l.order,
      contentType: l.contentType,
      bodyHtml: l.bodyHtml,
      externalUrl: l.externalUrl,
      file: l.file ? { id: l.file.id, filename: l.file.filename, mimeType: l.file.mimeType, sizeBytes: l.file.sizeBytes } : null,
      files: l.files.map((lf) => ({
        id: lf.file.id,
        filename: lf.file.filename,
        mimeType: lf.file.mimeType,
        sizeBytes: lf.file.sizeBytes,
      })),
      links: l.links.map((lk) => ({ id: lk.id, title: lk.title, url: lk.url, opened: openedLinkIds.has(lk.id) })),
      normReference: l.normReference,
      normCode: l.normCode,
      normArticle: l.normArticle,
      normYear: l.normYear,
      normVersion: l.normVersion,
      normSource: l.normSource,
      normReviewedAt: l.normReviewedAt,
      completed: completedLessonIds.has(l.id),
      // Documentos (PDF) y enlaces de video de la lección que el usuario todavía no
      // ha abierto. En las lecciones de tipo VIDEO el avance lo da el reproductor, así
      // que ahí los enlaces adicionales no se exigen.
      documentsPending:
        [...new Set([...(l.file ? [l.file.id] : []), ...l.files.map((lf) => lf.file.id)])].filter(
          (fileId) => !openedFileIds.has(fileId)
        ).length +
        (l.contentType === "VIDEO" ? 0 : l.links.filter((lk) => !openedLinkIds.has(lk.id)).length),
      // Solo relevante para contentType VIDEO — null para el resto de tipos.
      percentWatched: progressByLessonId.get(l.id)?.percentWatched ?? null,
    }));
    const moduleAttempts = m.evaluation ? attempts.filter((a) => a.evaluationId === m.evaluation!.id) : [];
    const bestAttempt = moduleAttempts.find((a) => a.status === "SUBMITTED");
    const attemptsUsed = moduleAttempts.filter((a) => a.status === "SUBMITTED").length;

    return {
      id: m.id,
      title: m.title,
      order: m.order,
      lessons,
      evaluation: m.evaluation
        ? {
            ...m.evaluation,
            attemptsUsed,
            lastScore: bestAttempt?.score ?? null,
            lastPassed: bestAttempt?.passed ?? null,
            canAttempt: attemptsUsed < m.evaluation.maxAttempts && !bestAttempt?.passed,
            // La evaluación se habilita solo con todas las lecciones del módulo completadas.
            pendingLessons: lessons.filter((l) => !l.completed).length,
          }
        : null,
    };
  });

  const totalLessons = visibleModules.reduce((acc, m) => acc + m.lessons.length, 0);
  const completedLessons = visibleModules.reduce(
    (acc, m) => acc + m.lessons.filter((l) => completedLessonIds.has(l.id)).length,
    0
  );
  const evaluationIds = visibleModules.filter((m) => m.evaluation).map((m) => m.evaluation!.id);
  const passedEvaluations = evaluationIds.filter((evalId) => attempts.some((a) => a.evaluationId === evalId && a.passed));
  const totalUnits = totalLessons + evaluationIds.length;
  const percent = totalUnits === 0 ? 0 : Math.round(((completedLessons + passedEvaluations.length) / totalUnits) * 100);

  return {
    id: course.id,
    code: course.code,
    title: course.title,
    description: course.description,
    objective: course.objective,
    durationMin: course.durationMin,
    passingScore: course.passingScore,
    percent,
    modules,
  };
}

// Segundos mínimos entre la primera apertura de un documento y el momento en
// que se permite marcar la lección como completada.
const MIN_DOCUMENT_REVIEW_SECONDS = 10;

export async function markLessonComplete(currentUser: AuthenticatedUser, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      module: { select: { id: true, courseId: true } },
      files: { select: { fileId: true } },
      links: { select: { id: true } },
    },
  });
  if (!lesson) throw new HttpError(404, "Lección no encontrada.");
  await assertModuleAccess(currentUser, lesson.module.courseId, lesson.module.id);

  const userId = currentUser.id;

  // Los enlaces de video de la lección también deben haberse abierto (misma espera
  // mínima que los PDF). En lecciones de tipo VIDEO no se exigen: ahí manda el reproductor.
  if (lesson.contentType !== "VIDEO" && lesson.links.length > 0) {
    const linkOpens = await prisma.lessonLinkOpen.findMany({
      where: { userId, linkId: { in: lesson.links.map((lk) => lk.id) } },
    });
    if (lesson.links.some((lk) => !linkOpens.some((o) => o.linkId === lk.id))) {
      throw new HttpError(400, "Abra y revise los documentos de la lección antes de marcarla como completada.");
    }
    const linkCutoff = Date.now() - MIN_DOCUMENT_REVIEW_SECONDS * 1000;
    if (linkOpens.some((o) => o.openedAt.getTime() > linkCutoff)) {
      throw new HttpError(400, "Dedique unos segundos a revisar el documento antes de marcar la lección como completada.");
    }
  }

  // Si la lección tiene documentos, el usuario debe haberlos abierto (y haber
  // dejado pasar unos segundos) antes de marcarla como completada.
  const documentIds = [...new Set([...(lesson.fileId ? [lesson.fileId] : []), ...lesson.files.map((f) => f.fileId)])];
  if (documentIds.length > 0) {
    const opens = await prisma.fileOpen.findMany({ where: { userId, fileId: { in: documentIds } } });
    if (documentIds.some((id) => !opens.some((o) => o.fileId === id))) {
      throw new HttpError(400, "Abra y revise los documentos de la lección antes de marcarla como completada.");
    }
    const cutoff = Date.now() - MIN_DOCUMENT_REVIEW_SECONDS * 1000;
    if (opens.some((o) => o.openedAt.getTime() > cutoff)) {
      throw new HttpError(400, "Dedique unos segundos a revisar el documento antes de marcar la lección como completada.");
    }
  }

  await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId, lessonId } },
    update: { completedAt: new Date() },
    create: { userId, lessonId, completedAt: new Date() },
  });
}

// Registra que el usuario abrió la tarjeta de un enlace de video. Valida que el
// enlace pertenezca a esa lección y que el usuario tenga acceso al módulo; solo
// guarda la primera apertura.
export async function recordLessonLinkOpen(
  currentUser: AuthenticatedUser,
  courseId: string,
  lessonId: string,
  linkId: string
) {
  const link = await prisma.lessonLink.findFirst({
    where: { id: linkId, lessonId },
    include: { lesson: { select: { module: { select: { id: true, courseId: true } } } } },
  });
  if (!link || link.lesson.module.courseId !== courseId) throw new HttpError(404, "Enlace no encontrado.");
  await assertModuleAccess(currentUser, courseId, link.lesson.module.id);
  await prisma.lessonLinkOpen.createMany({ data: [{ userId: currentUser.id, linkId }], skipDuplicates: true });
}

// Umbral para considerar un video "visto" — tolera que no se reproduzcan
// los últimos segundos exactos (ej. créditos finales).
const VIDEO_COMPLETION_THRESHOLD = 95;

/**
 * Registra avance de reproducción de un video (heartbeat periódico del
 * reproductor de YouTube, o el evento ENDED). Reutiliza LessonProgress —
 * la misma tabla que usan PDF/texto — en vez de una tabla aparte.
 *
 * Nunca confía en el porcentaje del cliente para "completar" sin más: se
 * clampa a 0-100 y se guarda como el máximo histórico visto (monótono, no
 * retrocede si el usuario rebobina), como control básico anti-manipulación.
 * El único lugar donde completedAt se escribe para un video es aquí —
 * nunca hay un endpoint que acepte completed=true directo desde el cliente.
 */
export async function recordVideoProgress(currentUser: AuthenticatedUser, lessonId: string, rawPercent: number) {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, include: { module: { select: { id: true, courseId: true } } } });
  if (!lesson) throw new HttpError(404, "Lección no encontrada.");
  if (lesson.contentType !== "VIDEO") {
    throw new HttpError(400, "Esta lección no es de tipo video.");
  }
  await assertModuleAccess(currentUser, lesson.module.courseId, lesson.module.id);

  const userId = currentUser.id;
  const clamped = Math.max(0, Math.min(100, Math.round(rawPercent)));
  const existing = await prisma.lessonProgress.findUnique({ where: { userId_lessonId: { userId, lessonId } } });

  const bestPercent = Math.max(existing?.percentWatched ?? 0, clamped);
  const shouldComplete = bestPercent >= VIDEO_COMPLETION_THRESHOLD;
  const completedAt = existing?.completedAt ?? (shouldComplete ? new Date() : null);

  const progress = await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId, lessonId } },
    update: { percentWatched: bestPercent, completedAt },
    create: { userId, lessonId, startedAt: new Date(), percentWatched: bestPercent, completedAt },
  });

  return {
    percentWatched: progress.percentWatched,
    completed: Boolean(progress.completedAt),
    // Solo el aviso que la completa; los siguientes del mismo video no cuentan.
    newlyCompleted: !existing?.completedAt && Boolean(completedAt),
  };
}
