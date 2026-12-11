import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, Upload } from 'lucide-react';
import { api } from '../api';
import { useUi } from '../components/ui';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';
const MAX_SIDE = 512; // px: suficiente para la barra superior y el login
const MAX_BYTES = 2 * 1024 * 1024;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('El archivo no es una imagen válida'));
    img.src = src;
  });
}

/** Las imágenes grandes se reducen a 512 px (PNG, conserva la transparencia). */
async function prepare(file: File): Promise<string> {
  const url = await readAsDataUrl(file);
  if (file.type === 'image/svg+xml') {
    if (file.size > MAX_BYTES) throw new Error('El SVG no puede pesar más de 2 MB');
    return url;
  }
  const img = await loadImage(url);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && file.size <= MAX_BYTES) return url;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export default function LogoUploader({ logo, reload }: { logo: string | null; reload: () => Promise<void> }) {
  const { toast, confirm } = useUi();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) return toast('Usa una imagen PNG, JPG, WebP o SVG', 'error');
    setBusy(true);
    try {
      const data = await prepare(file);
      await api('/settings/logo', { method: 'PUT', body: { data } });
      await reload();
      toast('Logo actualizado');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Quitar el logo',
      message: 'Se volverá a mostrar el icono del organigrama en lugar del logo de la empresa.',
      confirmText: 'Quitar logo',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api('/settings/logo', { method: 'DELETE' });
      await reload();
      toast('Logo quitado');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="logo-uploader">
      <span className="field-label">Logo de la empresa</span>
      <div
        className={`logo-drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          upload(e.dataTransfer.files[0]);
        }}
      >
        <div className="logo-preview">
          {busy ? <Loader2 className="spin" size={22} /> : logo ? <img src={logo} alt="Logo actual" /> : <ImagePlus size={26} />}
        </div>
        <div className="logo-actions">
          <p>{logo ? 'Así se ve en la barra superior y en el inicio de sesión.' : 'Arrastra una imagen aquí o elígela.'}</p>
          <small>PNG, JPG, WebP o SVG · máx. 2 MB · mejor con fondo transparente</small>
          <div className="row-actions">
            <button type="button" className="btn soft" disabled={busy} onClick={() => input.current?.click()}>
              <Upload size={16} /> {logo ? 'Cambiar logo' : 'Subir logo'}
            </button>
            {logo && (
              <button type="button" className="btn danger-ghost" disabled={busy} onClick={remove}>
                <Trash2 size={16} /> Quitar
              </button>
            )}
          </div>
        </div>
        <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => upload(e.target.files?.[0])} />
      </div>
    </div>
  );
}
