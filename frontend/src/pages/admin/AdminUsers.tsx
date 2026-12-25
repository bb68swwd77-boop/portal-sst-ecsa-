import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../api/client";
import { Modal } from "../../components/Modal";
import { TempPasswordBox } from "../../components/TempPasswordBox";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { AREAS, CATEGORIES, COMPANIES, POSITIONS } from "../../constants/organization";
import { DashboardLinkSettings } from "../../components/DashboardLinkSettings";

interface AdminUser {
  id: string;
  email: string;
  code: string | null;
  firstName: string;
  lastName: string;
  documentId: string | null;
  company: string | null;
  area: string | null;
  position: string | null;
  category: string | null;
  role: "admin" | "user";
  isActive: boolean;
  isDemo: boolean;
  // Puede ver el botón "Dashboard Power BI" (lo concede un administrador).
  canViewDashboard: boolean;
  lastLoginAt: string | null;
  // Fecha en que el propio usuario pidió restablecer su clave (pantalla de recuperación).
  resetRequestedAt: string | null;
  // Presente solo mientras la cuenta está bloqueada por intentos fallidos de ingreso.
  lockedUntil: string | null;
}

const emptyForm = {
  email: "",
  code: "",
  firstName: "",
  lastName: "",
  documentId: "",
  company: "",
  area: "",
  position: "",
  category: "",
  roleKey: "user" as "admin" | "user",
  canViewDashboard: false,
};

export function AdminUsersPage() {
  const { t } = useLanguage();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{ user: AdminUser; password: string } | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editError, setEditError] = useState<string | null>(null);
  const { notify } = useToast();
  const { user: currentUser, hasPermission } = useAuth();
  const pageSize = 20;

  async function load() {
    const res = await api.get<{ users: AdminUser[]; total: number }>(
      `/admin/users?page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(search)}`
    );
    setUsers(res.users);
    setTotal(res.total);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    // Al volver a la página 1 la recarga la hace el efecto; pedir aquí la página
    // anterior podía dejar la lista vacía.
    if (page !== 1) setPage(1);
    else await load();
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.post<{ temporaryPassword: string }>("/admin/users", form);
      setTempPassword(res.temporaryPassword);
      setForm(emptyForm);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? t(err.message) : t("No fue posible crear el usuario."));
    }
  }

  async function toggleActive(id: string) {
    await api.post(`/admin/users/${id}/toggle-active`);
    notify(t("Estado actualizado."), "success");
    await load();
  }

  async function unlockUser(id: string) {
    await api.post(`/admin/users/${id}/unlock`);
    notify(t("Cuenta desbloqueada."), "success");
    await load();
  }

  async function resetPassword(u: AdminUser) {
    try {
      const res = await api.post<{ temporaryPassword: string }>(`/admin/users/${u.id}/reset-password`);
      setResetResult({ user: u, password: res.temporaryPassword });
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? t(err.message) : t("No fue posible restablecer la clave."), "danger");
    }
  }

  function openEdit(u: AdminUser) {
    setEditingUser(u);
    setEditError(null);
    setEditForm({
      email: u.email,
      code: u.code ?? "",
      firstName: u.firstName,
      lastName: u.lastName,
      documentId: u.documentId ?? "",
      company: u.company ?? "",
      area: u.area ?? "",
      position: u.position ?? "",
      category: u.category ?? "",
      roleKey: u.role,
      canViewDashboard: u.canViewDashboard,
    });
  }

  async function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    try {
      await api.put(`/admin/users/${editingUser.id}`, editForm);
      notify(t("Usuario actualizado."), "success");
      setEditingUser(null);
      await load();
    } catch (err) {
      setEditError(err instanceof ApiError ? t(err.message) : t("No fue posible actualizar el usuario."));
    }
  }

  return (
    <div>
      <div className="flex-between">
        <div>
          <h2 className="page-title">{t("Usuarios")}</h2>
          <p className="page-subtitle">{t("Gestión de trabajadores, contratistas y administradores.")}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          + {t("Nuevo usuario")}
        </button>
      </div>

      {hasPermission("users:edit") && <DashboardLinkSettings />}

      <form onSubmit={handleSearch} className="flex gap-8 mt-16" style={{ maxWidth: 400 }}>
        <input placeholder={t("Buscar por nombre, código, correo o empresa")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn btn-secondary" type="submit">
          {t("Buscar")}
        </button>
      </form>

      <div className="table-wrap mt-16">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("Nombre")}</th>
              <th>{t("Código")}</th>
              <th>{t("Empresa")}</th>
              <th>{t("Área")}</th>
              <th>{t("Categoría")}</th>
              <th>{t("Rol")}</th>
              <th>{t("Estado")}</th>
              <th>{t("Último acceso")}</th>
              <th>{t("Acciones")}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.firstName} {u.lastName}
                </td>
                <td>{u.code ?? "—"}</td>
                <td>{u.company ?? "—"}</td>
                <td>{u.area ?? "—"}</td>
                <td>{u.category ?? "—"}</td>
                <td>
                  {u.role === "admin" ? t("Administrador") : t("Capacitado")}
                  {u.canViewDashboard && (
                    <span className="badge badge-copper" style={{ marginLeft: 6 }}>
                      {t("Dashboard Power BI")}
                    </span>
                  )}
                </td>
                <td>
                  <span className={`badge badge-status-${u.isActive ? "completed" : "overdue"}`}>
                    {u.isActive ? t("Activo") : t("Inactivo")}
                  </span>
                  {u.lockedUntil && (
                    <span
                      className="badge badge-status-overdue"
                      style={{ marginLeft: 6 }}
                      title={new Date(u.lockedUntil).toLocaleString("es-EC")}
                    >
                      {t("Bloqueada por intentos fallidos")}
                    </span>
                  )}
                  {u.resetRequestedAt && (
                    <span
                      className="badge badge-status-in_progress"
                      style={{ marginLeft: 6 }}
                      title={new Date(u.resetRequestedAt).toLocaleString("es-EC")}
                    >
                      {t("Pidió restablecer clave")}
                    </span>
                  )}
                </td>
                <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString("es-EC") : t("Nunca")}</td>
                <td className="flex gap-8">
                  <button className="btn-link" onClick={() => openEdit(u)}>
                    {t("Editar")}
                  </button>
                  <button className="btn-link" onClick={() => toggleActive(u.id)}>
                    {u.isActive ? t("Desactivar") : t("Activar")}
                  </button>
                  {u.lockedUntil && (
                    <button className="btn-link" onClick={() => unlockUser(u.id)}>
                      {t("Desbloquear")}
                    </button>
                  )}
                  <button className="btn-link" onClick={() => resetPassword(u)}>
                    {t("Restablecer clave")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex-between mt-16">
        <span className="text-muted" style={{ fontSize: 12 }}>
          {total} {t("usuarios")} · {t("página")} {page} {t("de")} {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <div className="flex gap-8">
          <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t("Anterior")}
          </button>
          <button
            className="btn btn-secondary btn-sm"
            disabled={page >= Math.ceil(total / pageSize)}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("Siguiente")}
          </button>
        </div>
      </div>

      {showCreate && (
        <Modal
          title={t("Nuevo usuario")}
          onClose={() => {
            setShowCreate(false);
            setTempPassword(null);
            setError(null);
          }}
          closeOnBackdrop={!tempPassword}
        >
          {tempPassword ? (
            <div className="alert alert-success">
              <p>{t("Usuario creado. Contraseña temporal:")}</p>
              <TempPasswordBox password={tempPassword} />
              <p>{t("Compártala de forma segura; el usuario deberá cambiarla en su primer acceso.")}</p>
            </div>
          ) : (
            <form onSubmit={handleCreate} noValidate>
              {error && <div className="alert alert-danger" role="alert">{error}</div>}
              <div className="form-row">
                <div className="field">
                  <label>{t("Nombres")}</label>
                  <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                </div>
                <div className="field">
                  <label>{t("Apellidos")}</label>
                  <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>{t("Código de trabajador")}</label>
                  <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
                </div>
                <div className="field">
                  <label>{t("Correo electrónico")}</label>
                  <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>{t("Empresa")}</label>
                  <select value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })}>
                    <option value="">{t("Seleccionar…")}</option>
                    {COMPANIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>{t("Área")}</label>
                  <select value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })}>
                    <option value="">{t("Seleccionar…")}</option>
                    {AREAS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>{t("Cargo")}</label>
                  <select value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })}>
                    <option value="">{t("Seleccionar…")}</option>
                    {POSITIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>{t("Categoría")}</label>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    <option value="">{t("Seleccionar…")}</option>
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>{t("Rol")}</label>
                <select value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value as "admin" | "user" })}>
                  <option value="user">{t("Capacitado / Contratista")}</option>
                  <option value="admin">{t("Administrador")}</option>
                </select>
              </div>
              <button className="btn btn-primary" type="submit">
                {t("Crear usuario")}
              </button>
            </form>
          )}
        </Modal>
      )}

      {resetResult && (
        <Modal title={t("Contraseña temporal")} onClose={() => setResetResult(null)} closeOnBackdrop={false}>
          <p>
            <strong>
              {resetResult.user.firstName} {resetResult.user.lastName}
            </strong>
            {resetResult.user.code && ` · ${t("Código")}: ${resetResult.user.code}`}
          </p>
          <TempPasswordBox password={resetResult.password} />
          <p className="text-muted">{t("Cópiela antes de cerrar esta ventana: no se volverá a mostrar.")}</p>
          <p className="text-muted">{t("Compártala de forma segura; el usuario deberá cambiarla en su primer acceso.")}</p>
          <button type="button" className="btn btn-secondary" onClick={() => setResetResult(null)}>
            {t("Cerrar")}
          </button>
        </Modal>
      )}

      {editingUser && (
        <Modal title={`${t("Editar usuario")} — ${editingUser.firstName} ${editingUser.lastName}`} onClose={() => setEditingUser(null)}>
          <form onSubmit={handleEdit} noValidate>
            {editError && <div className="alert alert-danger" role="alert">{editError}</div>}
            <div className="form-row">
              <div className="field">
                <label>{t("Nombres")}</label>
                <input required value={editForm.firstName} onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })} />
              </div>
              <div className="field">
                <label>{t("Apellidos")}</label>
                <input required value={editForm.lastName} onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>{t("Código de trabajador")}</label>
                <input required value={editForm.code} onChange={(e) => setEditForm({ ...editForm, code: e.target.value })} />
              </div>
              <div className="field">
                <label>{t("Correo electrónico")}</label>
                <input type="email" required value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label>{t("Identificación")}</label>
              <input value={editForm.documentId} onChange={(e) => setEditForm({ ...editForm, documentId: e.target.value })} />
            </div>
            <div className="form-row">
              <div className="field">
                <label>{t("Empresa")}</label>
                <select value={editForm.company} onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}>
                  <option value="">{t("Seleccionar…")}</option>
                  {COMPANIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t("Área")}</label>
                <select value={editForm.area} onChange={(e) => setEditForm({ ...editForm, area: e.target.value })}>
                  <option value="">{t("Seleccionar…")}</option>
                  {AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>{t("Cargo")}</label>
                <select value={editForm.position} onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}>
                  <option value="">{t("Seleccionar…")}</option>
                  {POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t("Categoría")}</label>
                <select value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}>
                  <option value="">{t("Seleccionar…")}</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>{t("Rol")}</label>
              <select
                value={editForm.roleKey}
                disabled={editingUser.id === currentUser?.id}
                onChange={(e) => setEditForm({ ...editForm, roleKey: e.target.value as "admin" | "user" })}
              >
                <option value="user">{t("Capacitado / Contratista")}</option>
                <option value="admin">{t("Administrador")}</option>
              </select>
              {editingUser.id === currentUser?.id && <div className="field-hint">{t("No puede cambiar su propio rol.")}</div>}
            </div>
            <label className="field option-row" style={{ marginBottom: 16 }}>
              <input
                type="checkbox"
                className="option-toggle"
                checked={editForm.canViewDashboard}
                onChange={(e) => setEditForm({ ...editForm, canViewDashboard: e.target.checked })}
              />
              {t("Puede ver el dashboard de Power BI")}
            </label>
            <button className="btn btn-primary" type="submit">
              {t("Guardar cambios")}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
