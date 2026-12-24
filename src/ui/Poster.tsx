import { memo, type PointerEvent } from 'react';
import { cellAt, type Scene } from '../core/compose.ts';
import { FONT_STACKS } from '../core/svg.ts';

interface PosterProps {
  scene: Scene;
  label: string;
  marked: number | null;
  /** The pointer is over a sample, or has left the poster. */
  onPreview: (index: number | null) => void;
  /** A sample was clicked, tapped or dragged to. */
  onPick: (index: number) => void;
  onEditTitle: () => void;
}

const Artwork = memo(function Artwork({ scene }: { scene: Scene }) {
  return (
    <>
      <rect className="paper" width={scene.width} height={scene.height} fill={scene.background} />
      <g className="cells" shapeRendering="crispEdges">
        {scene.cells.map((c) => (
          <rect key={c.index} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.fill} />
        ))}
      </g>
      {scene.texts.map((t) => (
        <text
          key={`${t.x} ${t.y}`}
          className={t.font === 'display' ? 'poster-title' : undefined}
          x={t.x}
          y={t.y}
          fontFamily={FONT_STACKS[t.font]}
          fontSize={t.size}
          fill={t.fill}
          textRendering="geometricPrecision"
        >
          {t.text}
        </text>
      ))}
    </>
  );
});

/** The live preview: the same scene the exporters draw, plus the mark, which is never exported. */
export function Poster({ scene, label, marked, onPreview, onPick, onEditTitle }: PosterProps) {
  const cell = scene.cells.find((c) => c.index === marked);

  const sampleAt = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * scene.width;
    const y = ((event.clientY - box.top) / box.height) * scene.height;
    return cellAt(scene, x, y)?.index ?? null;
  };
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const index = sampleAt(event);
    if (index !== null) onPick(index);
  };

  return (
    <svg
      className="poster"
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      style={{ '--ratio': scene.width / scene.height }}
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button === 0) pick(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) pick(event);
        else onPreview(sampleAt(event));
      }}
      onPointerLeave={() => onPreview(null)}
      onPointerUp={(event) => {
        if ((event.target as Element).closest('.poster-title')) onEditTitle();
      }}
    >
      <Artwork scene={scene} />
      {cell && (
        <g className="mark">
          <rect className="mark-case" x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
          <rect className="mark-line" x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
          <rect x={cell.x} y={cell.y} width={cell.w} height={cell.h} style={{ fill: cell.fill }} />
        </g>
      )}
    </svg>
  );
}
