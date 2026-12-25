import { useLanguage } from "../context/LanguageContext";

/** Aviso cuando una pantalla no pudo traer sus datos (señal débil, servidor despertando). */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="alert alert-danger" role="alert">
      <p>{t("No fue posible cargar la información. Revise su conexión e intente de nuevo.")}</p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
        {t("Reintentar")}
      </button>
    </div>
  );
}
