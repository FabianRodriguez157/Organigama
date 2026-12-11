import { Network } from 'lucide-react';

/** Logo de la empresa si se subió uno; si no, el icono del organigrama. */
export default function BrandLogo({ url, size = 20, className = 'brand-logo' }: { url?: string | null; size?: number; className?: string }) {
  if (url) {
    return (
      <span className={`${className} has-img`}>
        <img src={url} alt="Logo de la empresa" draggable={false} />
      </span>
    );
  }
  return (
    <span className={className}>
      <Network size={size} />
    </span>
  );
}
