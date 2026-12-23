import type { ReactNode } from "react";
import { useLanguage } from "../context/LanguageContext";

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  // false: un clic fuera de la ventana no la cierra (para datos que se muestran una sola vez).
  closeOnBackdrop?: boolean;
}

export function Modal({ title, onClose, children, closeOnBackdrop = true }: ModalProps) {
  const { t } = useLanguage();
  return (
    <div className="modal-backdrop" onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex-between mt-8" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button className="btn-link" onClick={onClose} aria-label={t("Cerrar")}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
