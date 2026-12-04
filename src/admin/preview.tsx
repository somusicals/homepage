/**
 * Vorschau-Rahmen: zeigt die Website in der gewählten Gerätebreite und verkleinert sie,
 * wenn der Platz nicht reicht (so sieht man auch auf kleineren Bildschirmen die Desktop-Ansicht).
 *
 * „Computer“ entspricht dem eigenen Browserfenster: gleiche Breite und gleiche Bildschirmhöhe wie die
 * fertige Seite in diesem Fenster. Weil der verkleinerte Rahmen virtuell höher ist als das Fenster,
 * bekommt die Seite die echte Bildschirmhöhe als --vh mit – sonst wären Titelbilder in der Vorschau
 * höher und würden oben und unten weniger abgeschnitten als auf der fertigen Seite.
 */
import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export type Device = 'desktop' | 'tablet' | 'mobile';

/** Virtuelle Bildschirmgröße je Gerät */
function screenFor(device: Device): { w: number; h: number } {
  if (device === 'tablet') return { w: 820, h: 1180 };
  if (device === 'mobile') return { w: 390, h: 844 };
  return { w: Math.max(1024, window.innerWidth), h: window.innerHeight };
}

type Props = { src: string; title: string; device: Device; frameRef: RefObject<HTMLIFrameElement | null>; onLoad?: () => void };

export function PreviewFrame({ src, title, device, frameRef, onLoad }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [win, setWin] = useState(0);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    const onResize = () => setWin((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  /** Bildschirmhöhe an die Seite im Rahmen geben (nach jedem Laden und bei Größenänderung) */
  const applyViewport = () => {
    try {
      const root = frameRef.current?.contentDocument?.documentElement;
      root?.style.setProperty('--vh', `${screenFor(device).h / 100}px`);
    } catch {
      /* Seite (noch) nicht erreichbar */
    }
  };

  useEffect(() => {
    const frame = frameRef.current;
    const wrap = box.current;
    if (!frame || !wrap || !size.w) return;
    const virtual = screenFor(device).w;
    const scale = Math.min(1, size.w / virtual);
    // CSSOM statt style-Attribut (die Content-Security-Policy erlaubt keine Inline-Styles)
    frame.style.width = `${virtual}px`;
    frame.style.height = `${size.h / scale}px`;
    frame.style.transform = scale < 1 ? `scale(${scale})` : '';
    wrap.style.width = `${virtual * scale}px`;
    wrap.style.height = `${size.h}px`;
    applyViewport();
  }, [size, device, win]);

  const scale = size.w ? Math.min(1, size.w / screenFor(device).w) : 1;
  return (
    <div class="preview-stage" ref={stage}>
      <div class="preview-box" ref={box}>
        <iframe
          ref={frameRef}
          class="preview-frame"
          src={src}
          title={title}
          onLoad={() => {
            applyViewport();
            onLoad?.();
          }}
        />
      </div>
      {scale < 0.999 && <span class="preview-scale">{Math.round(scale * 100)} %</span>}
    </div>
  );
}
