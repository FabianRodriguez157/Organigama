import { useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Loader2, RefreshCw, Replace, Upload, XCircle, Layers, Users,
} from 'lucide-react';
import type { OrgData } from '../types';
import { api } from '../api';
import { downloadTemplate, exportOrg, parseExcel, type ParsedRow, type RowKey } from '../excel';
import { useUi } from '../components/ui';

type Result = {
  areasCreated: number;
  areasUpdated: number;
  peopleCreated: number;
  peopleUpdated: number;
  placements: number;
  rowsRead: number;
  warnings: string[];
  errors: string[];
};

export default function ImportExport({ data, reload }: { data: OrgData; reload: () => Promise<void> }) {
  const { toast, confirm } = useUi();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rows: ParsedRow[]; sheet: string; missing: string[]; columns: RowKey[] } | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>(data.areas.length ? 'merge' : 'replace');
  const [preview, setPreview] = useState<Result | null>(null);
  const [busy, setBusy] = useState<'' | 'read' | 'preview' | 'import' | 'export' | 'template'>('');
  const [over, setOver] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);

  const runPreview = async (rows: ParsedRow[], columns: RowKey[], m: 'merge' | 'replace') => {
    setBusy('preview');
    try {
      setPreview(await api<Result>('/import', { method: 'POST', body: { rows, columns, mode: m, dryRun: true } }));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const onFile = async (f?: File | null) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) {
      toast('El archivo debe ser un Excel .xlsx', 'error');
      return;
    }
    setBusy('read');
    setPreview(null);
    setShowAllWarnings(false);
    try {
      const parsed = await parseExcel(f);
      if (!parsed.rows.length) throw new Error('El archivo no tiene filas con datos debajo de los encabezados.');
      setFile({ name: f.name, ...parsed });
      await runPreview(parsed.rows, parsed.columns, mode);
    } catch (e) {
      setFile(null);
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const changeMode = (m: 'merge' | 'replace') => {
    setMode(m);
    if (file) runPreview(file.rows, file.columns, m);
  };

  const doImport = async () => {
    if (!file) return;
    if (mode === 'replace' && data.areas.length) {
      const ok = await confirm({
        title: '¿Reemplazar todo el organigrama?',
        message: `Se borrarán las ${data.areas.length} áreas y ${data.people.length} personas actuales y se cargarán las del archivo. Los usuarios no se modifican. Te recomendamos exportar una copia antes.`,
        confirmText: 'Reemplazar todo',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy('import');
    try {
      const r = await api<Result>('/import', { method: 'POST', body: { rows: file.rows, columns: file.columns, mode, dryRun: false } });
      if (r.errors.length) {
        setPreview(r);
        toast('No se importó: revisa los errores', 'error');
        return;
      }
      toast(`Importación lista: ${r.peopleCreated + r.peopleUpdated} personas y ${r.areasCreated + r.areasUpdated} áreas`);
      setFile(null);
      setPreview(null);
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const withBusy = async (k: 'export' | 'template', fn: () => Promise<void>) => {
    setBusy(k);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message || 'No se pudo generar el archivo', 'error');
    } finally {
      setBusy('');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    onFile(e.dataTransfer.files?.[0]);
  };

  const warnings = preview?.warnings ?? [];
  const shownWarnings = showAllWarnings ? warnings : warnings.slice(0, 6);
  const canImport = !!file && !!preview && preview.errors.length === 0 && busy === '';

  return (
    <div className="admin-page">
      <div className="import-layout">
        <section className="panel-card">
          <h2>
            <FileSpreadsheet size={20} /> Excel
          </h2>
          <p className="muted">
            Carga muchas personas de una vez. Descarga la plantilla, llénala (una fila por persona) y súbela aquí. También puedes
            exportar el organigrama actual, editarlo en Excel y volver a importarlo.
          </p>
          <div className="dl-buttons">
            <button className="btn soft" onClick={() => withBusy('template', downloadTemplate)} disabled={!!busy}>
              {busy === 'template' ? <Loader2 className="spin" size={17} /> : <Download size={17} />} Descargar plantilla
            </button>
            <button className="btn ghost" onClick={() => withBusy('export', () => exportOrg(data))} disabled={!!busy || !data.areas.length}>
              {busy === 'export' ? <Loader2 className="spin" size={17} /> : <FileSpreadsheet size={17} />} Exportar organigrama actual
            </button>
          </div>

          <h3 className="sub-title">Columnas de la plantilla</h3>
          <ul className="col-list">
            <li><strong>Área</strong> — obligatoria. Donde trabaja la persona.</li>
            <li><strong>Área superior</strong> — de qué área depende (vacío = nivel más alto).</li>
            <li><strong>Nombre</strong> y <strong>Cargo</strong>. Si alguien está en varias áreas, una fila por cada una; la primera es la principal.</li>
            <li><strong>Responsable</strong> — Jefe, Gerente, Director o Presidente para quien está a cargo del área.</li>
            <li><strong>Teléfono</strong> y <strong>Correo</strong>.</li>
            <li><strong>Reporta a</strong> — correo o nombre del jefe directo (opcional).</li>
            <li><strong>Color del área</strong> — ej. #2f5d46 (opcional).</li>
            <li><strong>Lleva personas</strong> — escribe No en los cuadros que solo son parte de la estructura (opcional).</li>
          </ul>
        </section>

        <section className="panel-card">
          <h2>
            <Upload size={20} /> Importar
          </h2>

          <div className="field">
            <span>¿Qué hacer con lo que ya existe?</span>
            <div className="segmented">
              <button type="button" className={mode === 'merge' ? 'on' : ''} onClick={() => changeMode('merge')} disabled={busy !== ''}>
                <RefreshCw size={16} /> Agregar / actualizar
              </button>
              <button type="button" className={mode === 'replace' ? 'on' : ''} onClick={() => changeMode('replace')} disabled={busy !== ''}>
                <Replace size={16} /> Reemplazar todo
              </button>
            </div>
            <small className="hint">
              {mode === 'merge'
                ? 'Mantiene lo actual. Crea lo nuevo y actualiza a quienes ya existen (se reconocen por correo, o por nombre + área). Las celdas vacías no borran datos existentes.'
                : 'Borra todas las áreas y personas actuales y deja solo lo que viene en el archivo.'}
            </small>
          </div>

          <div
            className={`dropzone ${over ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            {busy === 'read' || busy === 'preview' ? (
              <Loader2 className="spin" size={30} />
            ) : (
              <FileUp size={30} />
            )}
            {file ? (
              <>
                <strong>{file.name}</strong>
                <small>
                  Hoja “{file.sheet}” · {file.rows.length} filas · clic para elegir otro archivo
                </small>
              </>
            ) : (
              <>
                <strong>Arrastra aquí tu Excel o haz clic para elegirlo</strong>
                <small>Formato .xlsx</small>
              </>
            )}
          </div>

          {file && file.missing.length > 0 && (
            <p className="hint" style={{ marginTop: 8 }}>
              Columnas no encontradas (se dejarán vacías): {file.missing.join(', ')}.
            </p>
          )}

          <AnimatePresence>
            {preview && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="preview">
                <h3 className="sub-title">Vista previa {busy === 'preview' && <Loader2 className="spin" size={14} />}</h3>
                {preview.errors.length === 0 && (
                <div className="preview-stats">
                  <div className="pstat">
                    <Layers size={16} />
                    <strong>{preview.areasCreated}</strong>
                    <span>áreas nuevas</span>
                  </div>
                  <div className="pstat">
                    <Layers size={16} />
                    <strong>{preview.areasUpdated}</strong>
                    <span>áreas actualizadas</span>
                  </div>
                  <div className="pstat">
                    <Users size={16} />
                    <strong>{preview.peopleCreated}</strong>
                    <span>personas nuevas</span>
                  </div>
                  <div className="pstat">
                    <Users size={16} />
                    <strong>{preview.peopleUpdated}</strong>
                    <span>personas actualizadas</span>
                  </div>
                  {preview.placements > 0 && (
                    <div className="pstat">
                      <Users size={16} />
                      <strong>{preview.placements}</strong>
                      <span>cargos en otras áreas</span>
                    </div>
                  )}
                </div>
                )}

                {preview.errors.length > 0 ? (
                  <div className="msg-box error">
                    <div className="msg-title">
                      <XCircle size={17} /> Corrige estos errores en el Excel y vuelve a subirlo
                    </div>
                    <ul>
                      {preview.errors.slice(0, 30).map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                      {preview.errors.length > 30 && <li>… y {preview.errors.length - 30} más.</li>}
                    </ul>
                  </div>
                ) : (
                  <div className="msg-box ok">
                    <div className="msg-title">
                      <CheckCircle2 size={17} /> El archivo está listo para importar
                    </div>
                  </div>
                )}

                {warnings.length > 0 && (
                  <div className="msg-box warn">
                    <div className="msg-title">
                      <AlertTriangle size={17} /> {warnings.length} {warnings.length === 1 ? 'aviso' : 'avisos'} (no impiden importar)
                    </div>
                    <ul>
                      {shownWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                    {warnings.length > 6 && (
                      <button className="link" onClick={() => setShowAllWarnings((s) => !s)}>
                        {showAllWarnings ? 'Ver menos' : `Ver los ${warnings.length}`}
                      </button>
                    )}
                  </div>
                )}

                {file && (
                  <div className="preview-table-wrap">
                    <table className="preview-table">
                      <thead>
                        <tr>
                          <th>Fila</th>
                          <th>Área</th>
                          <th>Área superior</th>
                          <th>Nombre</th>
                          <th>Cargo</th>
                          <th>Responsable</th>
                          <th>Correo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {file.rows.slice(0, 8).map((r) => (
                          <tr key={r.row}>
                            <td>{r.row}</td>
                            <td>{r.area}</td>
                            <td>{r.parent}</td>
                            <td>{r.name}</td>
                            <td>{r.position}</td>
                            <td>{r.is_head}</td>
                            <td>{r.email}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {file.rows.length > 8 && <p className="hint">… y {file.rows.length - 8} filas más.</p>}
                  </div>
                )}

                <div className="editor-actions">
                  <button
                    className="btn ghost"
                    onClick={() => {
                      setFile(null);
                      setPreview(null);
                    }}
                    disabled={busy !== ''}
                  >
                    Cancelar
                  </button>
                  <span className="grow" />
                  <button className={`btn ${mode === 'replace' ? 'danger' : 'primary'}`} onClick={doImport} disabled={!canImport}>
                    {busy === 'import' ? <Loader2 className="spin" size={17} /> : <Upload size={17} />}
                    {mode === 'replace' ? 'Reemplazar e importar' : 'Importar ahora'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
    </div>
  );
}
