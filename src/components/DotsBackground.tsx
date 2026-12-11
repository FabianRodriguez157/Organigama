import { useEffect, useRef } from 'react';

/**
 * Fondo blanco con una malla de puntitos que "respira" suavemente.
 * Al mover el mouse, la cámara se desplaza un poco (parallax suave) y los
 * puntos cercanos al cursor se iluminan. También publica el desplazamiento en
 * las variables CSS --par-x / --par-y para que el mapa se mueva en conjunto.
 */
export default function DotsBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const root = document.documentElement;
    const SPACING = 26;
    const BG_SHIFT = 22; // cuánto se mueve el fondo (px)
    const FG_SHIFT = 12; // cuánto se mueve el contenido (px)

    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const m = { x: 0, y: 0, tx: 0, ty: 0, px: -9999, py: -9999, glow: 0, tglow: 0 };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    };
    const onMove = (e: PointerEvent) => {
      m.tx = (e.clientX / w - 0.5) * 2;
      m.ty = (e.clientY / h - 0.5) * 2;
      m.px = e.clientX;
      m.py = e.clientY;
      m.tglow = 1;
    };
    const onLeave = () => (m.tglow = 0);

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove);
    document.addEventListener('pointerleave', onLeave);

    const frame = (t: number) => {
      // Suavizado (lerp) para que el movimiento sea lento y no maree
      m.x += (m.tx - m.x) * 0.1;
      m.y += (m.ty - m.y) * 0.1;
      m.glow += (m.tglow - m.glow) * 0.08;

      const fx = reduce ? 0 : -m.x * FG_SHIFT;
      const fy = reduce ? 0 : -m.y * FG_SHIFT;
      if (Math.abs(fx - lastX) > 0.02 || Math.abs(fy - lastY) > 0.02) {
        root.style.setProperty('--par-x', `${fx.toFixed(2)}px`);
        root.style.setProperty('--par-y', `${fy.toFixed(2)}px`);
        lastX = fx;
        lastY = fy;
      }

      const ox = reduce ? 0 : -m.x * BG_SHIFT;
      const oy = reduce ? 0 : -m.y * BG_SHIFT;
      const time = reduce ? 0 : t / 1000;

      const dark = root.dataset.theme === 'dark';
      const dotRgb = dark ? '120,140,170' : '100,116,139';
      const glowRgb = dark ? '96,165,250' : '59,110,246';
      const dotMul = dark ? 0.85 : 1;
      const glowMul = dark ? 1.15 : 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const sx = (((ox % SPACING) + SPACING) % SPACING) - SPACING;
      const sy = (((oy % SPACING) + SPACING) % SPACING) - SPACING;
      for (let y = sy; y < h + SPACING; y += SPACING) {
        for (let x = sx; x < w + SPACING; x += SPACING) {
          const gx = x - ox;
          const gy = y - oy;
          const wave =
            (Math.sin(gx * 0.011 + time * 0.8) + Math.sin(gy * 0.014 - time * 0.6) + Math.sin((gx + gy) * 0.007 + time * 0.45)) / 6 + 0.5;
          const dx = x - m.px;
          const dy = y - m.py;
          const d = Math.sqrt(dx * dx + dy * dy);
          const near = d < 160 ? (1 - d / 160) * m.glow : 0;
          const r = 0.9 + wave * 0.9 + near * 1.5;
          const a = 0.14 + wave * 0.2 + near * 0.4;
          ctx.fillStyle = near > 0.02 ? `rgba(${glowRgb},${a * glowMul})` : `rgba(${dotRgb},${a * dotMul})`;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return <canvas ref={ref} className="dots-bg" aria-hidden="true" />;
}
