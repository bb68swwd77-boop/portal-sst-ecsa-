import { useRef, useState } from "react";
import { useLanguage } from "../context/LanguageContext";

/** Contraseña temporal a la vista, con botón para copiarla. No desaparece sola. */
export function TempPasswordBox({ password }: { password: string }) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setStatus("copied");
    } catch {
      // Si el navegador no permite copiar, queda seleccionada para copiarla a mano.
      inputRef.current?.select();
      setStatus("manual");
    }
  }

  return (
    <div>
      <div className="flex gap-8 temp-password">
        <input
          ref={inputRef}
          readOnly
          value={password}
          aria-label={t("Contraseña temporal")}
          onFocus={(e) => e.target.select()}
        />
        <button type="button" className="btn btn-primary" onClick={copy}>
          {status === "copied" ? `✓ ${t("Copiada")}` : t("Copiar")}
        </button>
      </div>
      {status === "manual" && <div className="field-hint">{t("Presione Ctrl+C para copiarla.")}</div>}
    </div>
  );
}
