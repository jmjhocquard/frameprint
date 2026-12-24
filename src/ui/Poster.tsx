import { type PointerEvent, useMemo, useRef } from 'react';
import { type Scene, type Zone, zoneAt } from '../core/scene.ts';
import { sceneMarkup } from '../core/svg.ts';

/**
 * Artwork written by `sceneMarkup`, exactly as the SVG export writes it. That function escapes
 * the title, the only free text in a scene; every other value is a number or a color.
 */
export function Artwork({ scene, prefix }: { scene: Scene; prefix: string }) {
  const markup = useMemo(() => sceneMarkup(scene, prefix), [scene, prefix]);
  return (
    <>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: see above. */}
      <g className="art" dangerouslySetInnerHTML={{ __html: markup.art }} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: see above. */}
      <g className="poster-title" dangerouslySetInnerHTML={{ __html: markup.title }} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: see above. */}
      <g className="poster-credits" dangerouslySetInnerHTML={{ __html: markup.credits }} />
    </>
  );
}

function Outline({ zone, className }: { zone: Zone; className: string }) {
  if (zone.kind === 'box') {
    return <rect className={className} x={zone.x} y={zone.y} width={zone.w} height={zone.h} />;
  }
  return (
    <>
      <circle className={className} cx={zone.cx} cy={zone.cy} r={zone.outer} />
      {zone.inner > 0 && <circle className={className} cx={zone.cx} cy={zone.cy} r={zone.inner} />}
    </>
  );
}

interface PosterProps {
  scene: Scene;
  label: string;
  marked: number | null;
  /** The picked sample, while the pointer previews another one. */
  held: number | null;
  /** Shown at full size, where a drag moves the view instead of picking samples. */
  full: boolean;
  /** Screen pixels to one CSS pixel. */
  pixelRatio: number;
  /** The pointer is over a sample, or has left the poster. */
  onPreview: (index: number | null) => void;
  /** A sample was clicked, tapped or dragged to. */
  onPick: (index: number) => void;
  onEditTitle: () => void;
}

/** The live preview, plus the mark on one sample, which is never exported. */
export function Poster(props: PosterProps) {
  const { scene, label, marked, held, full, pixelRatio, onPreview, onPick, onEditTitle } = props;
  const zone = scene.zones.find((z) => z.index === marked);
  const heldZone = scene.zones.find((z) => z.index === held);

  const sampleAt = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * scene.width;
    const y = ((event.clientY - box.top) / box.height) * scene.height;
    return zoneAt(scene, x, y)?.index ?? null;
  };
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const index = sampleAt(event);
    if (index !== null) onPick(index);
  };

  /** Whether the button went down on the poster. A selection dragged across it picks nothing. */
  const isDragging = useRef(false);
  const startDrag = () => {
    isDragging.current = true;
    const stop = new AbortController();
    const end = () => {
      isDragging.current = false;
      stop.abort();
    };
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, end, { signal: stop.signal });
    }
  };

  return (
    <svg
      className="poster"
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      style={{
        '--ratio': scene.width / scene.height,
        '--width': scene.width / pixelRatio,
      }}
      role="img"
      aria-label={label}
      {...(!full && {
        onPointerDown: (event) => {
          if (event.button !== 0) return;
          startDrag();
          pick(event);
        },
        onPointerMove: (event) => {
          if (isDragging.current) pick(event);
          else if (event.buttons === 0) onPreview(sampleAt(event));
        },
        onPointerLeave: () => onPreview(null),
        onPointerUp: (event) => {
          if ((event.target as Element).closest('.poster-title')) onEditTitle();
        },
      })}
    >
      <Artwork scene={scene} prefix="poster-" />
      {heldZone && (
        <g className="mark held">
          <Outline zone={heldZone} className="mark-case" />
          <Outline zone={heldZone} className="mark-line" />
        </g>
      )}
      {zone && (
        <g className="mark">
          <Outline zone={zone} className="mark-case" />
          <Outline zone={zone} className="mark-line" />
        </g>
      )}
    </svg>
  );
}
