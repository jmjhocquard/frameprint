import { memo } from 'react';
import type { Layer, Scene } from '../poster/scene.ts';
import { SvgWriter } from '../poster/svg.ts';

/** The markup of one layer with everything it refers to, so that layers can change one by one. */
function markupOf(layer: Layer): string {
  const writer = new SvgWriter(`${layer.id}-`);
  const body = writer.layer(layer);
  return writer.definitions() + body;
}

const LayerView = memo(
  function LayerView({ layer }: { layer: Layer }) {
    return (
      <g
        data-layer={layer.id}
        // Written by our own writer, which escapes every text. The same one writes the files.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: the markup is shared with the export
        dangerouslySetInnerHTML={{ __html: markupOf(layer) }}
      />
    );
  },
  (before, after) => before.layer === after.layer,
);

/** The poster in the page, drawn from the same scene as every file. */
export function PosterSvg({ scene, label }: { scene: Scene; label: string }) {
  return (
    <svg
      className="poster"
      data-testid="poster"
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="img"
      aria-label={label}
    >
      <rect className="paper" width={scene.width} height={scene.height} fill={scene.paper} />
      {scene.layers.map((layer) => (
        <LayerView key={layer.id} layer={layer} />
      ))}
    </svg>
  );
}
