import { memo, type PointerEvent } from 'react';
import { cellAt, type Layout, type Scene } from '../core/compose.ts';
import { FONT_STACKS } from '../core/svg.ts';

interface PosterProps {
  scene: Scene;
  layout: Layout;
  label: string;
  marked: number | null;
  onMark: (index: number) => void;
  onLeave: () => void;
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
export function Poster({ scene, layout, label, marked, onMark, onLeave }: PosterProps) {
  const cell = scene.cells.find((c) => c.index === marked);

  const markAt = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * scene.width;
    const y = ((event.clientY - box.top) / box.height) * scene.height;
    const hit = cellAt(scene, x, y);
    if (hit) onMark(hit.index);
  };

  return (
    <svg
      className="poster"
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      style={{ '--ratio': scene.width / scene.height }}
      role="img"
      aria-label={label}
      onPointerDown={markAt}
      onPointerMove={markAt}
      onPointerLeave={(event) => event.pointerType === 'mouse' && onLeave()}
    >
      <g key={layout} className="artwork">
        <Artwork scene={scene} />
      </g>
      {cell && (
        <g className="mark">
          <rect className="mark-case" x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
          <rect className="mark-gap" x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
          <rect className="mark-wax" x={cell.x} y={cell.y} width={cell.w} height={cell.h} />
          <rect x={cell.x} y={cell.y} width={cell.w} height={cell.h} style={{ fill: cell.fill }} />
        </g>
      )}
    </svg>
  );
}
