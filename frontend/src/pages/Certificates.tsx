import { useEffect, useState } from "react";
import { api, storedFileUrl } from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { LoadError } from "../components/LoadError";
import type { Certificate } from "../types";
import badgeCertificado from "../assets/badge-certificado.webp";

export function CertificatesPage() {
  const { t } = useLanguage();
  const [certificates, setCertificates] = useState<Certificate[] | null>(null);

  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    api
      .get<{ certificates: Certificate[] }>("/certificates/mine")
      .then((res) => setCertificates(res.certificates))
      .catch(() => setFailed(true));
  }

  useEffect(load, []);

  return (
    <div>
      <div className="page-hero">
        <h2 className="page-title">{t("Mis certificados")}</h2>
        <p className="page-subtitle">{t("Un certificado por cada módulo que aprueba.")}</p>
      </div>

      {failed && <LoadError onRetry={load} />}
      {!failed && !certificates && <div className="empty-state">{t("Cargando…")}</div>}

      {certificates && certificates.length === 0 && (
        <div className="empty-state card">{t("Aún no tiene certificados emitidos.")}</div>
      )}

      <div className="card-grid">
        {certificates?.map((c) => (
          <div key={c.id} className="card course-card">
            <div className="course-thumb" style={c.course.imageUrl ? { backgroundImage: `url(${storedFileUrl(c.course.imageUrl)})` } : undefined}>
              {!c.course.imageUrl && <span className="course-thumb-fallback">🛡️</span>}
              <img src={badgeCertificado} alt="" className="certificate-badge" />
            </div>
            <div className="course-card-body">
              <div>
                <span className="badge badge-status-completed">{t("Vigente")}</span>
              </div>
              <h3 className="course-title">{c.moduleTitle ?? c.course.title}</h3>
              {c.moduleTitle && <p className="text-muted" style={{ fontSize: 13, margin: 0 }}>{c.course.title}</p>}
              <p className="text-secondary" style={{ fontSize: 14, margin: 0 }}>
                {t("Calificación:")} {c.score}%
                <br />
                {c.durationMin > 0 && (
                  <>
                    {t("Duración:")} {c.durationMin} min
                    <br />
                  </>
                )}
                {t("Emitido:")} {new Date(c.issuedAt).toLocaleDateString("es-EC")}
                <br />
                {t("Código:")} <strong>{c.code}</strong>
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
