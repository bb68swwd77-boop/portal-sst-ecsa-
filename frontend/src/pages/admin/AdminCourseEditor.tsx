import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, apiUrl, ApiError, uploadFile, storedFileUrl } from "../../api/client";
import { Modal } from "../../components/Modal";
import { useToast } from "../../context/ToastContext";
import { useLanguage } from "../../context/LanguageContext";
import { CATEGORIES, COMPANIES, AREAS, POSITIONS } from "../../constants/organization";

interface AnswerOption {
  id: string;
  text: string;
  isCorrect: boolean;
  order: number;
}
interface Question {
  id: string;
  type: string;
  text: string;
  order: number;
  points: number;
  options: AnswerOption[];
}
interface Evaluation {
  id: string;
  title: string;
  passingScore: number;
  maxAttempts: number;
  showCorrectAnswers: boolean;
  questions: Question[];
}
interface LessonAttachment {
  id: string; // id de LessonFile (para desasociar)
  file: { id: string; filename: string; sizeBytes: number };
}
interface LessonLinkItem {
  id: string;
  title: string;
  url: string;
}
interface Lesson {
  id: string;
  title: string;
  order: number;
  contentType: string;
  bodyHtml: string | null;
  externalUrl: string | null;
  fileId: string | null;
  files: LessonAttachment[];
  links: LessonLinkItem[];
  normReference: string | null;
  normCode: string | null;
  normArticle: string | null;
}
interface Module {
  id: string;
  title: string;
  order: number;
  lessons: Lesson[];
  evaluation: Evaluation | null;
}
interface Assignment {
  id: string;
  targetType: string;
  targetValue: string | null;
  userId: string | null;
  // Si es null, la asignación cubre todo el curso; si no, restringe el
  // acceso del grupo/usuario objetivo a ese único módulo.
  moduleId: string | null;
  mandatory: boolean;
  dueAt: string | null;
}
interface CourseAdmin {
  id: string;
  code: string;
  title: string;
  description: string;
  imageUrl: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  durationMin: number;
  passingScore: number;
  maxAttempts: number;
  modules: Module[];
  assignments: Assignment[];
}

const emptyOption = () => ({ text: "", isCorrect: false, order: 1 });

export function AdminCourseEditorPage() {
  const { courseId } = useParams();
  const { notify } = useToast();
  const { t } = useLanguage();
  const [course, setCourse] = useState<CourseAdmin | null>(null);
  const [moduleModal, setModuleModal] = useState(false);
  const [lessonModal, setLessonModal] = useState<{ moduleId: string } | null>(null);
  const [evalModal, setEvalModal] = useState<{ moduleId: string } | null>(null);
  const [questionModal, setQuestionModal] = useState<{ evaluationId: string } | null>(null);
  const [editModuleModal, setEditModuleModal] = useState<Module | null>(null);
  const [editEvalModal, setEditEvalModal] = useState<Evaluation | null>(null);
  const [editLessonModal, setEditLessonModal] = useState<Lesson | null>(null);
  const [editQuestionModal, setEditQuestionModal] = useState<Question | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  // Evaluaciones con la lista de preguntas desplegada y preguntas con sus opciones visibles (por defecto todo contraído).
  const [expandedEvals, setExpandedEvals] = useState<Set<string>>(new Set());
  const [expandedQuestions, setExpandedQuestions] = useState<Set<string>>(new Set());

  function toggleInSet(setter: (updater: (prev: Set<string>) => Set<string>) => void, id: string) {
    setter((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function load() {
    const res = await api.get<{ course: CourseAdmin }>(`/admin/courses/${courseId}`);
    setCourse(res.course);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  async function saveCourseField(field: string, value: unknown) {
    await api.put(`/admin/courses/${courseId}`, { [field]: value });
    notify(t("Capacitación actualizada."), "success");
    await load();
  }

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImageUploading(true);
    try {
      const res = await uploadFile<{ file: { id: string } }>("/admin/files/upload-image", file);
      // El servidor exige una dirección completa.
      await saveCourseField("imageUrl", new URL(apiUrl(`/files/${res.file.id}`), window.location.origin).href);
    } catch (err) {
      notify(err instanceof ApiError ? t(err.message) : t("No fue posible subir el archivo."), "danger");
    } finally {
      setImageUploading(false);
    }
  }

  async function deleteLesson(lessonId: string) {
    if (!confirm(t("¿Eliminar esta lección?"))) return;
    await api.delete(`/admin/courses/lessons/${lessonId}`);
    await load();
  }

  async function deleteQuestion(questionId: string) {
    if (!confirm(t("¿Eliminar esta pregunta?"))) return;
    await api.delete(`/admin/evaluations/questions/${questionId}`);
    await load();
  }

  async function deleteAssignment(assignmentId: string) {
    await api.delete(`/admin/courses/assignments/${assignmentId}`);
    await load();
  }

  if (!course) return <div className="empty-state">{t("Cargando…")}</div>;

  return (
    <div>
      <div className="breadcrumbs">
        <Link to="/admin/capacitaciones">{t("Capacitaciones")}</Link> / {course.title}
      </div>
      <div className="flex-between">
        <h2 className="page-title">{course.title}</h2>
        <select value={course.status} onChange={(e) => saveCourseField("status", e.target.value)}>
          <option value="DRAFT">{t("Borrador")}</option>
          <option value="PUBLISHED">{t("Publicado")}</option>
          <option value="ARCHIVED">{t("Archivado")}</option>
        </select>
      </div>

      <div className="card">
        <h3>{t("Información general")}</h3>
        <div className="form-row">
          <div className="field">
            <label>{t("Título")}</label>
            <input
              defaultValue={course.title}
              onBlur={(e) => e.target.value.trim() && e.target.value !== course.title && saveCourseField("title", e.target.value.trim())}
            />
          </div>
          <div className="field">
            <label>{t("Código")}</label>
            <input
              defaultValue={course.code}
              onBlur={(e) => e.target.value.trim() && e.target.value !== course.code && saveCourseField("code", e.target.value.trim())}
            />
          </div>
        </div>
        <div className="field">
          <label>{t("Descripción")}</label>
          <textarea
            rows={3}
            defaultValue={course.description}
            onBlur={(e) => e.target.value !== course.description && saveCourseField("description", e.target.value)}
          />
        </div>
        <div className="field">
          <label>{t("Imagen referencial")}</label>
          {course.imageUrl && <img src={storedFileUrl(course.imageUrl)} alt="" className="course-image-preview" />}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleImageUpload} className="mt-8" />
          {imageUploading && <div className="field-hint">{t("Subiendo…")}</div>}
          <div className="field-hint">{t("Máximo 5 MB — JPG, PNG, WEBP o GIF.")}</div>
        </div>
        <div className="form-row">
          <div className="field">
            <label>{t("Duración (min)")}</label>
            <input
              type="number"
              defaultValue={course.durationMin}
              onBlur={(e) => saveCourseField("durationMin", Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>{t("Nota mínima (%)")}</label>
            <input
              type="number"
              defaultValue={course.passingScore}
              onBlur={(e) => saveCourseField("passingScore", Number(e.target.value))}
            />
          </div>
        </div>
      </div>

      <div className="flex-between mt-24">
        <h3>{t("Módulos")}</h3>
        <button className="btn btn-secondary btn-sm" onClick={() => setModuleModal(true)}>
          + {t("Módulo")}
        </button>
      </div>

      {course.modules.map((m) => (
        <div className="card mt-16" key={m.id}>
          <div className="flex-between">
            <h4>
              {t("Módulo")} {m.order} · {m.title}
            </h4>
            <button className="btn-link" onClick={() => setEditModuleModal(m)}>
              {t("Editar")}
            </button>
          </div>

          <div className="table-wrap mt-8">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("Lección")}</th>
                  <th>{t("Tipo")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {m.lessons.map((l) => (
                  <tr key={l.id}>
                    <td>{l.order}</td>
                    <td>{l.title}</td>
                    <td>{l.contentType}</td>
                    <td className="flex gap-8">
                      <button className="btn-link" onClick={() => setEditLessonModal(l)}>
                        {t("Editar")}
                      </button>
                      <button className="btn-link" onClick={() => deleteLesson(l.id)}>
                        {t("Eliminar")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn btn-secondary btn-sm mt-8" onClick={() => setLessonModal({ moduleId: m.id })}>
            + {t("Lección")}
          </button>

          <div className="mt-16">
            {m.evaluation ? (
              <div>
                <div className="flex-between">
                  <strong>{m.evaluation.title}</strong>
                  <div className="flex gap-8">
                    <button className="btn-link" onClick={() => setEditEvalModal(m.evaluation)}>
                      {t("Editar")}
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => setQuestionModal({ evaluationId: m.evaluation!.id })}>
                      + {t("Pregunta")}
                    </button>
                  </div>
                </div>
                <p className="text-muted" style={{ fontSize: 12 }}>
                  {t("Nota mínima")} {m.evaluation.passingScore}% · {t("Intentos máx.")} {m.evaluation.maxAttempts} ·{" "}
                  {t("Preguntas:")} {m.evaluation.questions.length}
                </p>
                {m.evaluation.questions.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-expanded={expandedEvals.has(m.evaluation.id)}
                    onClick={() => toggleInSet(setExpandedEvals, m.evaluation!.id)}
                  >
                    {expandedEvals.has(m.evaluation.id) ? "▲" : "▼"}{" "}
                    {expandedEvals.has(m.evaluation.id) ? t("Ocultar preguntas") : t("Ver preguntas")} ({m.evaluation.questions.length})
                  </button>
                )}
                {expandedEvals.has(m.evaluation.id) &&
                  m.evaluation.questions.map((q) => {
                    const open = expandedQuestions.has(q.id);
                    return (
                      <div key={q.id} className="card mt-8" style={{ padding: 12 }}>
                        <div className="flex-between">
                          <button
                            type="button"
                            className="btn-link"
                            style={{ textAlign: "left", fontWeight: 700, fontSize: 13, color: "inherit", textDecoration: "none" }}
                            aria-expanded={open}
                            title={open ? t("Ocultar opciones") : t("Mostrar opciones")}
                            onClick={() => toggleInSet(setExpandedQuestions, q.id)}
                          >
                            {open ? "▾" : "▸"} {q.order}. {q.text}
                          </button>
                          <div className="flex gap-8">
                            <button className="btn-link" onClick={() => setEditQuestionModal(q)}>
                              {t("Editar")}
                            </button>
                            <button className="btn-link" onClick={() => deleteQuestion(q.id)}>
                              {t("Eliminar")}
                            </button>
                          </div>
                        </div>
                        {open && (
                          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12 }}>
                            {q.options.map((o) => (
                              <li key={o.id} style={{ color: o.isCorrect ? "var(--color-success)" : "var(--color-text-secondary)" }}>
                                {o.text} {o.isCorrect && "✓"}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
              </div>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => setEvalModal({ moduleId: m.id })}>
                + {t("Crear evaluación para este módulo")}
              </button>
            )}
          </div>
        </div>
      ))}

      <AssignmentsSection
        courseId={course.id}
        assignments={course.assignments}
        modules={course.modules}
        onChange={load}
        onDelete={deleteAssignment}
      />

      {moduleModal && (
        <ModuleFormModal
          courseId={course.id}
          nextOrder={course.modules.length + 1}
          onClose={() => setModuleModal(false)}
          onSaved={load}
        />
      )}
      {lessonModal && (
        <LessonFormModal
          moduleId={lessonModal.moduleId}
          nextOrder={(course.modules.find((m) => m.id === lessonModal.moduleId)?.lessons.length ?? 0) + 1}
          onClose={() => setLessonModal(null)}
          onSaved={load}
        />
      )}
      {evalModal && <EvaluationFormModal moduleId={evalModal.moduleId} onClose={() => setEvalModal(null)} onSaved={load} />}
      {questionModal && (
        <QuestionFormModal evaluationId={questionModal.evaluationId} onClose={() => setQuestionModal(null)} onSaved={load} />
      )}
      {editModuleModal && (
        <EditModuleModal module={editModuleModal} onClose={() => setEditModuleModal(null)} onSaved={load} />
      )}
      {editEvalModal && (
        <EditEvaluationModal evaluation={editEvalModal} onClose={() => setEditEvalModal(null)} onSaved={load} />
      )}
      {editLessonModal && (
        <EditLessonModal lesson={editLessonModal} onClose={() => setEditLessonModal(null)} onSaved={load} />
      )}
      {editQuestionModal && (
        <EditQuestionModal question={editQuestionModal} onClose={() => setEditQuestionModal(null)} onSaved={load} />
      )}
    </div>
  );
}

function ModuleFormModal({ courseId, nextOrder, onClose, onSaved }: { courseId: string; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [title, setTitle] = useState("");
  const [order, setOrder] = useState(nextOrder);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post(`/admin/courses/${courseId}/modules`, { title, order });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear el módulo."));
    }
  }

  return (
    <Modal title={t("Nuevo módulo")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>{t("Orden")}</label>
          <input type="number" min={1} value={order} onChange={(e) => setOrder(Number(e.target.value))} />
        </div>
        <button className="btn btn-primary" type="submit">
          {t("Crear módulo")}
        </button>
      </form>
    </Modal>
  );
}

function EditModuleModal({ module, onClose, onSaved }: { module: Module; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [title, setTitle] = useState(module.title);
  const [order, setOrder] = useState(module.order);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.put(`/admin/courses/modules/${module.id}`, { title, order });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible actualizar el módulo."));
    }
  }

  return (
    <Modal title={t("Editar módulo")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>{t("Orden")}</label>
          <input type="number" min={1} value={order} onChange={(e) => setOrder(Number(e.target.value))} />
        </div>
        <button className="btn btn-primary" type="submit">
          {t("Guardar cambios")}
        </button>
      </form>
    </Modal>
  );
}

function LessonFormModal({ moduleId, nextOrder, onClose, onSaved }: { moduleId: string; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [form, setForm] = useState({
    title: "",
    order: nextOrder,
    contentType: "RICH_TEXT",
    bodyHtml: "",
    externalUrl: "",
    fileId: "",
    normReference: "",
  });
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsFile = form.contentType === "PDF" || form.contentType === "DOCUMENT";
  const needsUrl = form.contentType === "VIDEO" || form.contentType === "LINK";

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const res = await uploadFile<{ file: { id: string; filename: string } }>("/admin/files/upload", file);
      setForm((prev) => ({ ...prev, fileId: res.file.id }));
      setUploadedFilename(res.file.filename);
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible subir el archivo."));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (needsFile && !form.fileId) {
      setError(t("Debe subir un archivo PDF para este tipo de contenido."));
      return;
    }
    try {
      const { fileId, ...rest } = form;
      await api.post(`/admin/courses/modules/${moduleId}/lessons`, { ...rest, fileId: fileId || undefined });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear la lección."));
    }
  }

  return (
    <Modal title={t("Nueva lección")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>{t("Orden")}</label>
            <input type="number" min={1} value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>{t("Tipo de contenido")}</label>
            <select value={form.contentType} onChange={(e) => setForm({ ...form, contentType: e.target.value, fileId: "", externalUrl: "" })}>
              <option value="RICH_TEXT">{t("Texto enriquecido")}</option>
              <option value="VIDEO">{t("Video (enlace)")}</option>
              <option value="PDF">{t("PDF (archivo adjunto)")}</option>
              <option value="DOCUMENT">{t("Documento (archivo adjunto)")}</option>
              <option value="LINK">{t("Enlace externo")}</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>{t("Contenido (HTML permitido: p, b, i, ul, li, a, img…)")}</label>
          <textarea rows={4} value={form.bodyHtml} onChange={(e) => setForm({ ...form, bodyHtml: e.target.value })} />
          <div className="field-hint">
            {t("Puede incluir imágenes de referencia ya alojadas en internet con")}{" "}
            <code>&lt;img src="https://..." alt="descripción"&gt;</code>.
          </div>
        </div>

        {needsFile && (
          <div className="field">
            <label>{t("Archivo PDF")}</label>
            <input type="file" accept="application/pdf" onChange={handleFileChange} />
            {uploading && <div className="field-hint">{t("Subiendo…")}</div>}
            {uploadedFilename && <div className="field-hint">✓ {uploadedFilename} {t("cargado correctamente.")}</div>}
            <div className="field-hint">{t("Máximo 20 MB, solo PDF.")}</div>
          </div>
        )}

        {needsUrl && (
          <div className="field">
            <label>{form.contentType === "VIDEO" ? t("URL del video de YouTube") : t("URL externa")}</label>
            <input
              value={form.externalUrl}
              onChange={(e) => setForm({ ...form, externalUrl: e.target.value })}
              placeholder={form.contentType === "VIDEO" ? "https://youtu.be/…" : "https://…"}
            />
            {form.contentType === "VIDEO" && (
              <div className="field-hint">
                {t("Acepta un video de YouTube \"no listado\" — el sistema detecta automáticamente cuándo el capacitado lo termina de ver.")}
              </div>
            )}
          </div>
        )}

        <h4 className="mt-16">{t("Referencia normativa")}</h4>
        <div className="field">
          <label>{t("Norma")}</label>
          <input value={form.normReference} onChange={(e) => setForm({ ...form, normReference: e.target.value })} />
        </div>
        <button className="btn btn-primary" type="submit">
          {t("Crear lección")}
        </button>
      </form>
    </Modal>
  );
}

function EditLessonModal({ lesson, onClose, onSaved }: { lesson: Lesson; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [form, setForm] = useState({
    title: lesson.title,
    order: lesson.order,
    contentType: lesson.contentType,
    bodyHtml: lesson.bodyHtml ?? "",
    externalUrl: lesson.externalUrl ?? "",
    fileId: lesson.fileId ?? "",
    normReference: lesson.normReference ?? "",
  });
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<LessonAttachment[]>(lesson.files);
  const [attachUploading, setAttachUploading] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [links, setLinks] = useState<LessonLinkItem[]>(lesson.links ?? []);
  const [linkForm, setLinkForm] = useState({ title: "", url: "" });
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const needsFile = form.contentType === "PDF" || form.contentType === "DOCUMENT";
  const needsUrl = form.contentType === "VIDEO" || form.contentType === "LINK";

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const res = await uploadFile<{ file: { id: string; filename: string } }>("/admin/files/upload", file);
      setForm((prev) => ({ ...prev, fileId: res.file.id }));
      setUploadedFilename(res.file.filename);
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible subir el archivo."));
    } finally {
      setUploading(false);
    }
  }

  async function handleAddAttachment(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setAttachError(null);
    setAttachUploading(true);
    try {
      const uploaded = await uploadFile<{ file: { id: string; filename: string } }>("/admin/files/upload", file);
      const res = await api.post<{ lessonFile: LessonAttachment }>(`/admin/courses/lessons/${lesson.id}/files`, {
        fileId: uploaded.file.id,
      });
      setAttachments((prev) => [...prev, res.lessonFile]);
      onSaved();
    } catch (err) {
      setAttachError(err instanceof ApiError ? t(err.message) : t("No fue posible subir el archivo."));
    } finally {
      setAttachUploading(false);
    }
  }

  async function handleRemoveAttachment(lessonFileId: string) {
    if (!confirm(t("¿Quitar este archivo de la lección?"))) return;
    try {
      await api.delete(`/admin/courses/lessons/files/${lessonFileId}`);
      setAttachments((prev) => prev.filter((a) => a.id !== lessonFileId));
      onSaved();
    } catch (err) {
      setAttachError(err instanceof ApiError ? t(err.message) : t("No fue posible quitar el archivo."));
    }
  }

  async function handleAddLink() {
    setLinkError(null);
    if (!linkForm.title.trim() || !linkForm.url.trim()) {
      setLinkError(t("Escriba el título y el enlace del video."));
      return;
    }
    setLinkSaving(true);
    try {
      const res = await api.post<{ link: LessonLinkItem }>(`/admin/courses/lessons/${lesson.id}/links`, linkForm);
      setLinks((prev) => [...prev, res.link]);
      setLinkForm({ title: "", url: "" });
      onSaved();
    } catch (err) {
      setLinkError(err instanceof ApiError ? t(err.message) : t("No fue posible agregar el enlace."));
    } finally {
      setLinkSaving(false);
    }
  }

  async function handleRemoveLink(linkId: string) {
    if (!confirm(t("¿Quitar este enlace de la lección?"))) return;
    try {
      await api.delete(`/admin/courses/lessons/links/${linkId}`);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
      onSaved();
    } catch (err) {
      setLinkError(err instanceof ApiError ? t(err.message) : t("No fue posible quitar el enlace."));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (needsFile && !form.fileId) {
      setError(t("Debe subir un archivo PDF para este tipo de contenido."));
      return;
    }
    try {
      await api.put(`/admin/courses/lessons/${lesson.id}`, {
        ...form,
        fileId: form.fileId || undefined,
        externalUrl: form.externalUrl || undefined,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible actualizar la lección."));
    }
  }

  return (
    <Modal title={t("Editar lección")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>{t("Orden")}</label>
            <input type="number" min={1} value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>{t("Tipo de contenido")}</label>
            <select value={form.contentType} onChange={(e) => setForm({ ...form, contentType: e.target.value })}>
              <option value="RICH_TEXT">{t("Texto enriquecido")}</option>
              <option value="VIDEO">{t("Video (enlace)")}</option>
              <option value="PDF">{t("PDF (archivo adjunto)")}</option>
              <option value="DOCUMENT">{t("Documento (archivo adjunto)")}</option>
              <option value="LINK">{t("Enlace externo")}</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>{t("Contenido (HTML permitido: p, b, i, ul, li, a, img…)")}</label>
          <textarea rows={4} value={form.bodyHtml} onChange={(e) => setForm({ ...form, bodyHtml: e.target.value })} />
          <div className="field-hint">
            {t("Puede incluir imágenes de referencia ya alojadas en internet con")}{" "}
            <code>&lt;img src="https://..." alt="descripción"&gt;</code>.
          </div>
        </div>

        {needsFile && (
          <div className="field">
            <label>{t("Archivo PDF")}</label>
            <input type="file" accept="application/pdf" onChange={handleFileChange} />
            {uploading && <div className="field-hint">{t("Subiendo…")}</div>}
            {uploadedFilename && <div className="field-hint">✓ {uploadedFilename} {t("cargado correctamente.")}</div>}
            {!uploadedFilename && form.fileId && <div className="field-hint">{t("Ya tiene un archivo cargado. Suba uno nuevo para reemplazarlo.")}</div>}
            <div className="field-hint">{t("Máximo 20 MB, solo PDF.")}</div>
          </div>
        )}

        {needsFile && (
          <div className="field">
            <label>{t("Archivos adicionales (PDF)")}</label>
            {attachError && <div className="alert alert-danger" role="alert">{attachError}</div>}
            {attachments.length > 0 && (
              <ul style={{ margin: "0 0 8px", paddingLeft: 0, listStyle: "none", fontSize: 13 }}>
                {attachments.map((a) => (
                  <li key={a.id} className="flex-between mt-8">
                    <span>
                      📄 {a.file.filename} ({Math.round(a.file.sizeBytes / 1024)} KB)
                    </span>
                    <button type="button" className="btn-link" onClick={() => handleRemoveAttachment(a.id)}>
                      {t("Quitar")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input type="file" accept="application/pdf" onChange={handleAddAttachment} disabled={attachUploading} />
            {attachUploading && <div className="field-hint">{t("Subiendo…")}</div>}
            <div className="field-hint">
              {t("Se suman al archivo principal de arriba — útil para adjuntar varios PDF a la misma lección.")}
            </div>
          </div>
        )}

        {needsUrl && (
          <div className="field">
            <label>{form.contentType === "VIDEO" ? t("URL del video de YouTube") : t("URL externa")}</label>
            <input
              value={form.externalUrl}
              onChange={(e) => setForm({ ...form, externalUrl: e.target.value })}
              placeholder={form.contentType === "VIDEO" ? "https://youtu.be/…" : "https://…"}
            />
            {form.contentType === "VIDEO" && (
              <div className="field-hint">
                {t("Acepta un video de YouTube \"no listado\" — el sistema detecta automáticamente cuándo el capacitado lo termina de ver.")}
              </div>
            )}
          </div>
        )}

        <div className="field">
          <label>{t("Enlaces de video (tarjeta)")}</label>
          {linkError && <div className="alert alert-danger" role="alert">{linkError}</div>}
          {links.length > 0 && (
            <ul style={{ margin: "0 0 8px", paddingLeft: 0, listStyle: "none", fontSize: 13 }}>
              {links.map((l) => (
                <li key={l.id} className="flex-between mt-8">
                  <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    ▶ {l.title} <span className="text-muted">— {l.url}</span>
                  </span>
                  <button type="button" className="btn-link" onClick={() => handleRemoveLink(l.id)}>
                    {t("Quitar")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input
            value={linkForm.title}
            onChange={(e) => setLinkForm({ ...linkForm, title: e.target.value })}
            placeholder={t("Título de la tarjeta (ej. Video: Caída a distinto nivel)")}
            maxLength={200}
          />
          <input
            className="mt-8"
            value={linkForm.url}
            onChange={(e) => setLinkForm({ ...linkForm, url: e.target.value })}
            placeholder="https://…"
            inputMode="url"
          />
          <button type="button" className="btn btn-secondary btn-sm mt-8" onClick={handleAddLink} disabled={linkSaving}>
            {linkSaving ? t("Guardando…") : t("+ Agregar enlace")}
          </button>
          <div className="field-hint">
            {t("Se muestra como tarjeta junto a los PDF; al hacer clic abre el video en una pestaña nueva. Para completar la lección, el capacitado debe abrirlo (igual que los PDF).")}
          </div>
          <div className="field-hint">
            {t("Si el enlace es de un archivo de Google Drive, el video se reproduce dentro de la lección (compártalo como \"Cualquier persona con el enlace\").")}
          </div>
        </div>

        <h4 className="mt-16">{t("Referencia normativa")}</h4>
        <div className="field">
          <label>{t("Norma")}</label>
          <input value={form.normReference} onChange={(e) => setForm({ ...form, normReference: e.target.value })} />
        </div>
        <button className="btn btn-primary" type="submit">
          {t("Guardar cambios")}
        </button>
      </form>
    </Modal>
  );
}

function EvaluationFormModal({ moduleId, onClose, onSaved }: { moduleId: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [form, setForm] = useState({ title: "Evaluación del módulo", passingScore: 80, maxAttempts: 3, showCorrectAnswers: true });
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post(`/admin/evaluations/modules/${moduleId}`, form);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear la evaluación."));
    }
  }

  return (
    <Modal title={t("Nueva evaluación")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>{t("Nota mínima (%)")}</label>
            <input type="number" min={1} max={100} value={form.passingScore} onChange={(e) => setForm({ ...form, passingScore: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label>{t("Intentos máximos")}</label>
            <input type="number" min={1} value={form.maxAttempts} onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })} />
          </div>
        </div>
        <label className="field option-row" style={{ marginBottom: 16 }}>
          <input
            type="checkbox"
            className="option-toggle"
            checked={form.showCorrectAnswers}
            onChange={(e) => setForm({ ...form, showCorrectAnswers: e.target.checked })}
          />
          {t("Mostrar respuestas correctas al finalizar")}
        </label>
        <button className="btn btn-primary" type="submit">
          {t("Crear evaluación")}
        </button>
      </form>
    </Modal>
  );
}

function EditEvaluationModal({
  evaluation,
  onClose,
  onSaved,
}: {
  evaluation: Evaluation;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const [form, setForm] = useState({
    title: evaluation.title,
    passingScore: evaluation.passingScore,
    maxAttempts: evaluation.maxAttempts,
    showCorrectAnswers: evaluation.showCorrectAnswers,
  });
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.put(`/admin/evaluations/${evaluation.id}`, form);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible actualizar la evaluación."));
    }
  }

  return (
    <Modal title={t("Editar evaluación")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="field">
          <label>{t("Título")}</label>
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>{t("Nota mínima (%)")}</label>
            <input
              type="number"
              min={1}
              max={100}
              value={form.passingScore}
              onChange={(e) => setForm({ ...form, passingScore: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label>{t("Intentos máximos")}</label>
            <input
              type="number"
              min={1}
              value={form.maxAttempts}
              onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })}
            />
          </div>
        </div>
        <label className="field option-row" style={{ marginBottom: 16 }}>
          <input
            type="checkbox"
            className="option-toggle"
            checked={form.showCorrectAnswers}
            onChange={(e) => setForm({ ...form, showCorrectAnswers: e.target.checked })}
          />
          {t("Mostrar respuestas correctas al finalizar")}
        </label>
        <button className="btn btn-primary" type="submit">
          {t("Guardar cambios")}
        </button>
      </form>
    </Modal>
  );
}

function QuestionFormModal({ evaluationId, onClose, onSaved }: { evaluationId: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [type, setType] = useState("SINGLE_CHOICE");
  const [text, setText] = useState("");
  const [order, setOrder] = useState(1);
  const [options, setOptions] = useState([emptyOption(), emptyOption()]);
  const [error, setError] = useState<string | null>(null);

  function updateOption(idx: number, patch: Partial<{ text: string; isCorrect: boolean }>) {
    const exclusive = (type === "SINGLE_CHOICE" || type === "TRUE_FALSE") && patch.isCorrect;
    setOptions((prev) =>
      prev.map((o, i) => {
        if (i === idx) return { ...o, ...patch };
        return exclusive ? { ...o, isCorrect: false } : o;
      })
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post(`/admin/evaluations/${evaluationId}/questions`, {
        type,
        text,
        order,
        points: 1,
        options: options.map((o, i) => ({ ...o, order: i + 1 })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear la pregunta."));
    }
  }

  return (
    <Modal title={t("Nueva pregunta")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="form-row">
          <div className="field">
            <label>{t("Tipo")}</label>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="SINGLE_CHOICE">{t("Selección única")}</option>
              <option value="MULTIPLE_CHOICE">{t("Selección múltiple")}</option>
              <option value="TRUE_FALSE">{t("Verdadero / Falso")}</option>
              <option value="SHORT_ANSWER">{t("Respuesta corta")}</option>
            </select>
          </div>
          <div className="field">
            <label>{t("Orden")}</label>
            <input type="number" min={1} value={order} onChange={(e) => setOrder(Number(e.target.value))} />
          </div>
        </div>
        <div className="field">
          <label>{t("Enunciado")}</label>
          <textarea required rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        </div>

        {type !== "SHORT_ANSWER" && (
          <div className="field">
            <label>{t("Opciones (marque la(s) correcta(s))")}</label>
            {options.map((o, idx) => (
              <div key={idx} className="option-row mt-8">
                <input
                  type={type === "MULTIPLE_CHOICE" ? "checkbox" : "radio"}
                  className="option-toggle"
                  name="correct-option"
                  checked={o.isCorrect}
                  onChange={(e) => updateOption(idx, { isCorrect: e.target.checked })}
                />
                <input
                  className="option-text"
                  placeholder={`${t("Opción")} ${idx + 1}`}
                  value={o.text}
                  onChange={(e) => updateOption(idx, { text: e.target.value })}
                />
              </div>
            ))}
            {type !== "TRUE_FALSE" && (
              <button type="button" className="btn-link mt-8" onClick={() => setOptions((prev) => [...prev, emptyOption()])}>
                + {t("Agregar opción")}
              </button>
            )}
          </div>
        )}

        {type === "SHORT_ANSWER" && (
          <div className="field">
            <label>{t("Respuesta(s) válida(s) (una por opción)")}</label>
            {options.map((o, idx) => (
              <input
                key={idx}
                className="mt-8"
                placeholder={t("Respuesta válida")}
                value={o.text}
                onChange={(e) => updateOption(idx, { text: e.target.value, isCorrect: true })}
              />
            ))}
            <button type="button" className="btn-link mt-8" onClick={() => setOptions((prev) => [...prev, { ...emptyOption(), isCorrect: true }])}>
              + {t("Agregar respuesta válida")}
            </button>
          </div>
        )}

        <button className="btn btn-primary mt-16" type="submit">
          {t("Guardar pregunta")}
        </button>
      </form>
    </Modal>
  );
}

function EditQuestionModal({ question, onClose, onSaved }: { question: Question; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const [type, setType] = useState(question.type);
  const [text, setText] = useState(question.text);
  const [order, setOrder] = useState(question.order);
  const [options, setOptions] = useState(
    question.options
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((o) => ({ text: o.text, isCorrect: o.isCorrect, order: o.order }))
  );
  const [error, setError] = useState<string | null>(null);

  function updateOption(idx: number, patch: Partial<{ text: string; isCorrect: boolean }>) {
    const exclusive = (type === "SINGLE_CHOICE" || type === "TRUE_FALSE") && patch.isCorrect;
    setOptions((prev) =>
      prev.map((o, i) => {
        if (i === idx) return { ...o, ...patch };
        return exclusive ? { ...o, isCorrect: false } : o;
      })
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.put(`/admin/evaluations/questions/${question.id}`, {
        type,
        text,
        order,
        points: question.points,
        options: options.map((o, i) => ({ ...o, order: i + 1 })),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible actualizar la pregunta."));
    }
  }

  return (
    <Modal title={t("Editar pregunta")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <div className="form-row">
          <div className="field">
            <label>{t("Tipo")}</label>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="SINGLE_CHOICE">{t("Selección única")}</option>
              <option value="MULTIPLE_CHOICE">{t("Selección múltiple")}</option>
              <option value="TRUE_FALSE">{t("Verdadero / Falso")}</option>
              <option value="SHORT_ANSWER">{t("Respuesta corta")}</option>
            </select>
          </div>
          <div className="field">
            <label>{t("Orden")}</label>
            <input type="number" min={1} value={order} onChange={(e) => setOrder(Number(e.target.value))} />
          </div>
        </div>
        <div className="field">
          <label>{t("Enunciado")}</label>
          <textarea required rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        </div>

        {type !== "SHORT_ANSWER" && (
          <div className="field">
            <label>{t("Opciones (marque la(s) correcta(s))")}</label>
            {options.map((o, idx) => (
              <div key={idx} className="option-row mt-8">
                <input
                  type={type === "MULTIPLE_CHOICE" ? "checkbox" : "radio"}
                  className="option-toggle"
                  name="edit-correct-option"
                  checked={o.isCorrect}
                  onChange={(e) => updateOption(idx, { isCorrect: e.target.checked })}
                />
                <input
                  className="option-text"
                  placeholder={`${t("Opción")} ${idx + 1}`}
                  value={o.text}
                  onChange={(e) => updateOption(idx, { text: e.target.value })}
                />
              </div>
            ))}
            {type !== "TRUE_FALSE" && (
              <button type="button" className="btn-link mt-8" onClick={() => setOptions((prev) => [...prev, emptyOption()])}>
                + {t("Agregar opción")}
              </button>
            )}
          </div>
        )}

        {type === "SHORT_ANSWER" && (
          <div className="field">
            <label>{t("Respuesta(s) válida(s) (una por opción)")}</label>
            {options.map((o, idx) => (
              <input
                key={idx}
                className="mt-8"
                placeholder={t("Respuesta válida")}
                value={o.text}
                onChange={(e) => updateOption(idx, { text: e.target.value, isCorrect: true })}
              />
            ))}
            <button type="button" className="btn-link mt-8" onClick={() => setOptions((prev) => [...prev, { ...emptyOption(), isCorrect: true }])}>
              + {t("Agregar respuesta válida")}
            </button>
          </div>
        )}

        <button className="btn btn-primary mt-16" type="submit">
          {t("Guardar cambios")}
        </button>
      </form>
    </Modal>
  );
}

function AssignmentsSection({
  courseId,
  assignments,
  modules,
  onChange,
  onDelete,
}: {
  courseId: string;
  assignments: Assignment[];
  modules: Module[];
  onChange: () => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useLanguage();
  const [targetType, setTargetType] = useState("COMPANY");
  const [targetValue, setTargetValue] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [error, setError] = useState<string | null>(null);

  function moduleLabel(id: string | null) {
    if (!id) return t("Todos los módulos");
    const m = modules.find((mod) => mod.id === id);
    return m ? `${t("Módulo")} ${m.order} · ${m.title}` : id;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post(`/admin/courses/${courseId}/assignments`, {
        targetType,
        targetValue: targetType === "ALL" ? undefined : targetValue,
        moduleId: moduleId || undefined,
        mandatory: true,
        dueAt: dueAt || undefined,
      });
      setTargetValue("");
      setModuleId("");
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear la asignación."));
    }
  }

  return (
    <div className="mt-24">
      <h3>{t("Asignaciones")}</h3>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("Tipo")}</th>
              <th>{t("Valor")}</th>
              <th>{t("Módulo")}</th>
              <th>{t("Fecha límite")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {assignments.map((a) => (
              <tr key={a.id}>
                <td>{a.targetType}</td>
                <td>{a.targetValue ?? a.userId ?? t("Todos")}</td>
                <td>{moduleLabel(a.moduleId)}</td>
                <td>{a.dueAt ? new Date(a.dueAt).toLocaleDateString("es-EC") : "—"}</td>
                <td>
                  <button className="btn-link" onClick={() => onDelete(a.id)}>
                    {t("Quitar")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-8 mt-16" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        {error && <div className="alert alert-danger" style={{ width: "100%" }}>{error}</div>}
        <div className="field" style={{ marginBottom: 0 }}>
          <label>{t("Asignar por")}</label>
          <select
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value);
              setTargetValue("");
            }}
          >
            <option value="COMPANY">{t("Empresa")}</option>
            <option value="AREA">{t("Área")}</option>
            <option value="POSITION">{t("Cargo")}</option>
            <option value="CATEGORY">{t("Categoría")}</option>
            <option value="ALL">{t("Todos los usuarios")}</option>
          </select>
        </div>
        {targetType !== "ALL" && (
          <div className="field" style={{ marginBottom: 0 }}>
            <label>{t("Valor")}</label>
            <select required value={targetValue} onChange={(e) => setTargetValue(e.target.value)}>
              <option value="">{t("Seleccionar…")}</option>
              {(targetType === "COMPANY" ? COMPANIES : targetType === "AREA" ? AREAS : targetType === "POSITION" ? POSITIONS : CATEGORIES).map(
                (v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                )
              )}
            </select>
          </div>
        )}
        <div className="field" style={{ marginBottom: 0 }}>
          <label>{t("Restringir a módulo")}</label>
          <select value={moduleId} onChange={(e) => setModuleId(e.target.value)}>
            <option value="">{t("Todos los módulos")}</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {t("Módulo")} {m.order} · {m.title}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>{t("Fecha límite")}</label>
          <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        </div>
        <button className="btn btn-secondary" type="submit">
          {t("Asignar")}
        </button>
      </form>
    </div>
  );
}
