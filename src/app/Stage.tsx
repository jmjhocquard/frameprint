import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { formatTime } from '../core/sampling.ts';
import type { Element, Place, TextElement } from '../doc/document.ts';
import { elementOf, mapElements, patch, setElement, tidy } from '../doc/edit.ts';
import { pixelSize } from '../doc/format.ts';
import {
  type Area,
  angleTo,
  around,
  boundsOf,
  fitView,
  HANDLES,
  type Handle,
  holdView,
  isCorner,
  layersAt,
  linesOf,
  pullOf,
  resize,
  type Snapped,
  settleAngle,
  snapHandle,
  snapMove,
  type View,
  zoomAt,
} from '../editor/geometry.ts';
import { type Box, center, type Layer, type Point, zoneAt } from '../poster/scene.ts';
import type { Poster } from '../state/poster.ts';
import { docOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { poster as posterView, studio, useDoc, usePoster, useStudio } from './context.ts';
import { nameOf } from './names.ts';
import { PosterSvg } from './PosterSvg.tsx';
import {
  askZoom,
  editField,
  type Guides,
  guides as guidesAtom,
  hoverTime,
  isPreview,
  useAtom,
  zoomRequest,
} from './ui.ts';

const PADDING = 28;
/** The pointer has to move this far before a click becomes a drag, in pixels. */
const SLOP = 4;
/** Lines pull from this far, in pixels. */
const REACH = 6;
const NO_GUIDES: Snapped['guides'] = { x: [], y: [] };

const asPlace = (box: Box, { width, height }: Area): Place =>
  tidy({ x: box.x / width, y: box.y / height, w: box.w / width, h: box.h / height });

/**
 * Takes elements out of the hands of the layout and puts them at new boxes. A text keeps the size
 * and the alignment that the layout had given it, or it would jump.
 */
function placeElements(
  boxes: ReadonlyMap<string, Box>,
  layers: ReadonlyMap<string, Layer>,
  sheet: Area,
  scaleText = 1,
) {
  return mapElements([...boxes.keys()], (element) => {
    const place = asPlace(boxes.get(element.id) as Box, sheet);
    if (element.kind !== 'text') return patch(element as Element, { place });
    const layer = layers.get(element.id);
    const { style } = element;
    // Text without a size of its own fills its box, so the box alone makes it larger.
    const isFitted = element.place !== null && !style.size;
    const size = isFitted ? null : (layer?.size ?? 0.03) * scaleText;
    const usual = element.place
      ? {}
      : { align: layer?.align ?? 'left', turn: layer?.turn ?? 'none' };
    const next: TextElement['style'] = {
      ...{ ...usual, ...style },
      ...(size !== null && { size: Math.min(1.4, Math.max(0.003, Number(size.toFixed(5)))) }),
    };
    return patch(element as TextElement, { place, style: next });
  });
}

/** Moves the selected elements by a distance on the sheet, for the arrow keys. */
export function nudge(dx: number, dy: number) {
  const scene = posterView.get()?.scene;
  if (!scene) return;
  const { selected } = studio.getState();
  const doc = docOf(studio.getState());
  const layers = new Map(scene.layers.map((layer) => [layer.id, layer]));
  const boxes = new Map(
    selected.flatMap((id): [string, Box][] => {
      const box = layers.get(id)?.box;
      return box && !elementOf(doc, id)?.locked
        ? [[id, { ...box, x: box.x + dx, y: box.y + dy }]]
        : [];
    }),
  );
  if (boxes.size > 0) studio.edit('Move', placeElements(boxes, layers, scene), 'nudge');
}

/** Where elements are now, whoever has put them there. */
export function placesNow(ids: readonly string[]): { id: string; place: Place }[] {
  const scene = posterView.get()?.scene;
  if (!scene) return [];
  return scene.layers
    .filter(({ id }) => ids.includes(id))
    .map(({ id, box }) => ({ id, place: asPlace(box, scene) }));
}
/** Puts elements at places that were worked out from `placesNow`. */
export function movePlaces(label: string, placed: readonly { id: string; place: Place }[]) {
  const scene = posterView.get()?.scene;
  if (!scene) return;
  const { width, height } = scene;
  const boxes = new Map(
    placed.map(({ id, place: { x, y, w, h } }) => [
      id,
      { x: x * width, y: y * height, w: w * width, h: h * height },
    ]),
  );
  const layers = new Map(scene.layers.map((layer) => [layer.id, layer]));
  studio.edit(label, placeElements(boxes, layers, scene), `place-${label}`);
}

type Gesture =
  | { kind: 'press'; start: Point; id: string | null; canDrag: boolean; isAdding: boolean }
  | { kind: 'pan'; start: Point; view: View }
  | { kind: 'pinch'; distance: number; middle: Point; view: View }
  | { kind: 'move'; start: Point; layers: ReadonlyMap<string, Layer>; ids: readonly string[] }
  | { kind: 'resize'; start: Point; handle: Handle; layer: Layer; element: Element }
  | { kind: 'turn'; layer: Layer; offset: number };

export function Stage() {
  const poster = usePoster();
  const doc = useDoc();
  const selected = useStudio((state) => state.selected);
  const isAlone = useAtom(isPreview);
  const room = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Area | null>(null);
  /** `null` keeps the whole sheet in view, whatever its format and the window are. */
  const [own, setOwn] = useState<View | null>(null);
  const scene = poster?.scene;
  const padding = isAlone ? 12 : size && size.width < 600 ? 14 : PADDING;

  useLayoutEffect(() => {
    const element = room.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const view = useMemo(() => {
    if (!size || !scene) return null;
    return own ? holdView(own, scene, size, padding) : fitView(scene, size, padding);
  }, [own, scene, size, padding]);

  // Another format is another sheet, so the old view of it means nothing.
  const format = scene ? `${scene.width}x${scene.height}` : '';
  const lastFormat = useRef(format);
  useEffect(() => {
    if (lastFormat.current !== format) setOwn(null);
    lastFormat.current = format;
  }, [format]);

  /** Pixels of the window for a unit of the sheet at which it has its real size, or real pixels. */
  const actual = useMemo(() => {
    if (!scene) return 1;
    // Browsers show an inch as 96 pixels. A format in pixels has its own.
    const { width } = pixelSize({ ...doc.format, dpi: 96 });
    return width / scene.width;
  }, [doc.format, scene]);

  const zoomBy = useCallback(
    (by: number, at?: Point) => {
      if (!view || !size || !scene) return;
      const middle: Point = at ?? [size.width / 2, size.height / 2];
      const fit = fitView(scene, size, padding).scale;
      const scale = Math.min(Math.max(actual * 4, fit * 16), Math.max(fit, view.scale * by));
      setOwn(scale <= fit * 1.001 ? null : zoomAt(view, scale, middle));
    },
    [view, size, scene, padding, actual],
  );

  const request = useAtom(zoomRequest);
  const handled = useRef(0);
  useEffect(() => {
    if (request.id === handled.current) return;
    handled.current = request.id;
    if (request.to === 'fit') setOwn(null);
    else if (request.to === 'actual') zoomBy(actual / (view?.scale ?? actual));
    else zoomBy(request.to === 'in' ? 1.4 : 1 / 1.4);
  }, [request, zoomBy, actual, view]);

  // React adds wheel listeners that cannot keep the page from zooming, so this one is our own.
  useEffect(() => {
    const element = room.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        const by = Math.exp((-event.deltaY * lines) / 180);
        zoomBy(Math.min(1.5, Math.max(0.66, by)), [event.clientX - left, event.clientY - top]);
      } else if (own && view) {
        const isSideways = event.shiftKey && event.deltaX === 0;
        const dx = (isSideways ? event.deltaY : event.deltaX) * lines;
        const dy = (isSideways ? 0 : event.deltaY) * lines;
        setOwn({ ...view, x: view.x - dx, y: view.y - dy });
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [own, view, zoomBy]);

  /* Pointer */

  const gesture = useRef<Gesture | null>(null);
  const touches = useRef(new Map<number, Point>());
  const [met, setMet] = useState<Snapped['guides']>(NO_GUIDES);
  const [isDragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [isSpace, setSpace] = useState(false);
  const { snap } = useAtom(guidesAtom);

  useEffect(() => {
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement && target.closest('input, textarea, button, [role="slider"]');
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTyping(event.target)) return;
      event.preventDefault();
      setSpace(true);
    };
    const up = (event: KeyboardEvent) => event.code === 'Space' && setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const inRoom = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = (room.current as HTMLDivElement).getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  };
  const onSheet = ([x, y]: Point): Point =>
    view ? [(x - view.x) / view.scale, (y - view.y) / view.scale] : [0, 0];

  const layersById = () => new Map(scene?.layers.map((layer) => [layer.id, layer]));
  const isFree = ({ id }: Layer) => elementOf(doc, id)?.locked === false;

  const sampleAt = (point: Point) => {
    const zone = scene && zoneAt(scene, ...point);
    return zone ? poster?.samples[zone.index] : null;
  };

  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scene || !view || event.button === 2) return;
    const at = inRoom(event);
    touches.current.set(event.pointerId, at);
    room.current?.setPointerCapture(event.pointerId);
    if (touches.current.size === 2) {
      // A second finger ends whatever the first one had begun.
      if (gesture.current?.kind === 'move' || gesture.current?.kind === 'resize') endDrag();
      const [a, b] = [...touches.current.values()] as [Point, Point];
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      gesture.current = { kind: 'pinch', distance, middle, view };
      return;
    }
    if (event.button === 1 || isSpace || isAlone) {
      gesture.current = { kind: 'pan', start: at, view };
      return;
    }
    const point = onSheet(at);
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-handle]');
    const only = selected.length === 1 ? (selected[0] as string) : null;
    const layer = only ? layersById().get(only) : undefined;
    const element = only ? elementOf(doc, only) : undefined;
    if (target && layer && element) {
      studio.hold();
      setDragging(true);
      const { handle } = target.dataset;
      gesture.current =
        handle === 'turn'
          ? { kind: 'turn', layer, offset: layer.rotation - angleTo(layer.box, point) }
          : { kind: 'resize', start: point, handle: handle as Handle, layer, element };
      return;
    }
    const hits = layersAt(scene.layers.filter(isFree), point, REACH / view.scale);
    const hit = hits.find(({ id }) => selected.includes(id)) ?? hits[0];
    const isTouch = event.pointerType === 'touch';
    const isKnown = hit !== undefined && selected.includes(hit.id);
    gesture.current = {
      ...{ kind: 'press', start: at, id: hit?.id ?? null },
      isAdding: event.shiftKey || event.ctrlKey || event.metaKey,
      // The artwork fills most of the sheet, and fingers often land by chance. Both have to be
      // selected before they can be moved.
      canDrag: hit !== undefined && (isKnown || (!isTouch && hit.id !== 'art')),
    };
  };

  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scene || !view) return;
    const at = inRoom(event);
    const point = onSheet(at);
    if (touches.current.has(event.pointerId)) touches.current.set(event.pointerId, at);
    const now = gesture.current;
    if (!now) {
      if (event.pointerType === 'touch' || isAlone) return;
      const hits = layersAt(scene.layers.filter(isFree), point, REACH / view.scale);
      setHovered(hits[0]?.id ?? null);
      hoverTime.set(hits[0]?.id === 'art' ? (sampleAt(point)?.time ?? null) : null);
      return;
    }
    const lines = () =>
      linesOf(
        scene,
        doc.layout.margin * Math.min(scene.width, scene.height),
        scene.layers
          .filter(({ id }) => !selected.includes(id))
          .map((l) => boundsOf(l.box, l.rotation)),
      );
    const canSnap = snap && !event.altKey;
    switch (now.kind) {
      case 'press': {
        if (Math.hypot(at[0] - now.start[0], at[1] - now.start[1]) < SLOP) return;
        if (!now.canDrag || now.id === null) {
          gesture.current = { kind: 'pan', start: now.start, view };
          return;
        }
        const ids = selected.includes(now.id) ? selected : [now.id];
        studio.select(ids);
        studio.hold();
        setDragging(true);
        gesture.current = { kind: 'move', start: onSheet(now.start), layers: layersById(), ids };
        break;
      }
      case 'pan':
        if (own) {
          setOwn({
            scale: now.view.scale,
            x: now.view.x + at[0] - now.start[0],
            y: now.view.y + at[1] - now.start[1],
          });
        }
        break;
      case 'pinch': {
        const [a, b] = [...touches.current.values()] as [Point, Point | undefined];
        if (!b || !size) return;
        const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const by = Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(1, now.distance);
        const fit = fitView(scene, size, padding).scale;
        const scale = Math.min(fit * 16, Math.max(fit, now.view.scale * by));
        const next = zoomAt(now.view, scale, now.middle);
        const moved = { ...next, x: next.x + middle[0] - now.middle[0] };
        setOwn(scale <= fit * 1.001 ? null : { ...moved, y: next.y + middle[1] - now.middle[1] });
        break;
      }
      case 'move': {
        const layers = now.ids.flatMap((id) => now.layers.get(id) ?? []);
        const bounds = around(layers.map((l) => boundsOf(l.box, l.rotation)));
        let [dx, dy] = [point[0] - now.start[0], point[1] - now.start[1]];
        if (event.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const reach = canSnap ? REACH / view.scale : -1;
        const snapped = snapMove(bounds, [dx, dy], lines(), reach);
        setMet(canSnap ? snapped.guides : NO_GUIDES);
        const boxes = new Map(
          layers.map(({ id, box }) => [
            id,
            { ...box, x: box.x + snapped.dx, y: box.y + snapped.dy },
          ]),
        );
        studio.edit('Move', placeElements(boxes, now.layers, scene), 'drag');
        break;
      }
      case 'resize': {
        const { layer, handle, element } = now;
        let pull: Point = [point[0] - now.start[0], point[1] - now.start[1]];
        if (canSnap && layer.rotation === 0) {
          const snapped = snapHandle(layer.box, handle, pull, lines(), REACH / view.scale);
          pull = [snapped.dx, snapped.dy];
          setMet(snapped.guides);
        }
        // Letters and pictures of the film keep their proportions at the corners.
        const isEven = isCorner(handle) && element.kind === 'text' ? true : event.shiftKey;
        const box = resize(layer.box, layer.rotation, handle, pull, {
          ...{ isEven, fromCenter: event.altKey, least: 12 },
        });
        const scaleText = isCorner(handle) ? box.w / layer.box.w : 1;
        const boxes = new Map([[layer.id, box]]);
        studio.edit(
          'Resize',
          placeElements(boxes, new Map([[layer.id, layer]]), scene, scaleText),
          'drag',
        );
        break;
      }
      case 'turn': {
        const degrees = angleTo(now.layer.box, point) + now.offset;
        const rotation = event.shiftKey ? settleAngle(degrees, 8, 15) : settleAngle(degrees);
        studio.edit('Rotate', setElement(now.layer.id, { rotation }), 'drag');
        break;
      }
    }
  };

  const endDrag = () => {
    studio.settle();
    setMet(NO_GUIDES);
    setDragging(false);
  };

  const pointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    touches.current.delete(event.pointerId);
    const now = gesture.current;
    gesture.current = null;
    if (!now) return;
    if (now.kind === 'press' && event.type === 'pointerup') {
      const point = onSheet(now.start);
      if (now.id === null) studio.select([]);
      else if (now.isAdding) {
        const { id } = now;
        studio.select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
      } else studio.select([now.id]);
      const sample = now.id === 'art' ? sampleAt(point) : null;
      if (sample) studio.mark(sample.time);
    } else if (now.kind !== 'pan' && now.kind !== 'pinch') endDrag();
  };

  const doubleClick = () => {
    const element = selected.length === 1 ? elementOf(doc, selected[0] as string) : undefined;
    if (element?.kind !== 'text') return;
    if (element.source !== 'free' && element.source !== 'facts') editField(element.source);
    else document.querySelector<HTMLElement>('[data-field="own-text"]')?.focus();
  };

  const chosen = scene?.layers.filter(({ id }) => selected.includes(id)) ?? [];
  const pointed = scene?.layers.find(({ id }) => id === hovered && !selected.includes(id));
  const only = chosen.length === 1 ? (chosen[0] as Layer) : null;
  const canEdit = only !== null && elementOf(doc, only.id)?.locked === false;

  return (
    <main className="stage" aria-label="Poster">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: for the pointer only; the layers panel, the inspector and the arrow keys do the same from the keyboard */}
      <div
        ref={room}
        className="stage-room"
        data-panning={isSpace || (isAlone && own !== null) || undefined}
        data-dragging={isDragging || undefined}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        onPointerLeave={() => {
          setHovered(null);
          hoverTime.set(null);
        }}
        onDoubleClick={doubleClick}
      >
        {poster && scene && view && (
          <div
            className="sheet-view"
            style={{
              width: scene.width * view.scale,
              height: scene.height * view.scale,
              transform: `translate(${view.x}px, ${view.y}px)`,
            }}
          >
            <PosterSvg scene={scene} label={describe(poster, doc.fields.title)} />
            {!isAlone && (
              <svg className="overlay" aria-hidden="true">
                <title>Editing marks</title>
                <GuideLines view={view} poster={poster} margin={doc.layout.margin} met={met} />
                {pointed && !isDragging && <Outline layer={pointed} scale={view.scale} isQuiet />}
                {chosen.map((layer) => (
                  <Outline key={layer.id} layer={layer} scale={view.scale} />
                ))}
              </svg>
            )}
            {!isAlone && only && canEdit && <Handles layer={only} scale={view.scale} />}
          </div>
        )}
        {!poster && <p className="stage-wait">Setting up the studio…</p>}
      </div>
      {!isAlone && poster?.isEmpty && (
        <p className="stage-note" role="status">
          No moments are left to show, so the poster stays as it was. Change the selection in the
          film below.
        </p>
      )}
      {!isAlone && scene && view && <ViewBar scale={view.scale / actual} isFit={own === null} />}
      <HoverTag poster={poster} />
    </main>
  );
}

const describe = (poster: Poster, title: string) =>
  `Poster ${title ? `“${title}”` : 'without a title'}, made of ${poster.samples.length} ${
    poster.samples.length === 1 ? 'moment' : 'moments'
  }`;

function Outline({ layer, scale, isQuiet }: { layer: Layer; scale: number; isQuiet?: boolean }) {
  const { x, y, w, h } = layer.box;
  const [cx, cy] = center(layer.box);
  return (
    <rect
      className={isQuiet ? 'outline quiet' : 'outline'}
      {...{ x: x * scale, y: y * scale, width: w * scale, height: h * scale }}
      transform={`rotate(${layer.rotation} ${cx * scale} ${cy * scale})`}
    />
  );
}

/** Grips to pull with the pointer. The inspector has fields for the same with the keyboard. */
function Handles({ layer, scale }: { layer: Layer; scale: number }) {
  const { x, y, w, h } = layer.box;
  const [width, height] = [w * scale, h * scale];
  const isSmall = Math.min(width, height) < 36;
  return (
    <div
      className="handles"
      style={{
        ...{ left: x * scale, top: y * scale, width, height },
        transform: `rotate(${layer.rotation}deg)`,
      }}
    >
      {HANDLES.filter((handle) => isCorner(handle) || !isSmall).map((handle) => {
        const [px, py] = pullOf(handle);
        return (
          <span
            key={handle}
            className={isCorner(handle) ? 'handle corner' : 'handle'}
            data-handle={handle}
            style={{ left: `${(px + 1) * 50}%`, top: `${(py + 1) * 50}%` }}
          />
        );
      })}
      <span className="handle turn" data-handle="turn" />
    </div>
  );
}

function GuideLines(props: { view: View; poster: Poster; margin: number; met: Snapped['guides'] }) {
  const { scene } = props.poster;
  const { scale } = props.view;
  const shown = useAtom(guidesAtom);
  const [width, height] = [scene.width * scale, scene.height * scale];
  const edge = props.margin * Math.min(width, height);
  const lines = (at: readonly number[], isUpright: boolean, className: string) =>
    at.map((v) => (
      <line
        key={`${className}${isUpright}${v}`}
        className={className}
        {...(isUpright ? { x1: v, x2: v, y1: 0, y2: height } : { x1: 0, x2: width, y1: v, y2: v })}
      />
    ));
  const inner = width - edge * 2;
  return (
    <>
      {shown.margins && (
        <rect
          className="guide"
          {...{ x: edge, y: edge, width: inner, height: height - edge * 2 }}
        />
      )}
      {shown.columns &&
        Array.from({ length: 6 }, (_, i) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: columns have nothing but their place
            key={i}
            className="guide-column"
            {...{ x: edge + (inner / 6) * i + inner * 0.01, width: inner / 6 - inner * 0.02 }}
            {...{ y: 0, height }}
          />
        ))}
      {shown.thirds && lines([width / 3, (width * 2) / 3], true, 'guide')}
      {shown.thirds && lines([height / 3, (height * 2) / 3], false, 'guide')}
      {lines(
        props.met.x.map((v) => v * scale),
        true,
        'guide met',
      )}
      {lines(
        props.met.y.map((v) => v * scale),
        false,
        'guide met',
      )}
    </>
  );
}

const GUIDES: readonly (readonly [keyof Guides, string])[] = [
  ['margins', 'Margins'],
  ['thirds', 'Thirds'],
  ['columns', 'Columns'],
  ['snap', 'Snap to lines'],
];

function ViewBar({ scale, isFit }: { scale: number; isFit: boolean }) {
  const shown = useAtom(guidesAtom);
  return (
    <div className="view-bar" role="toolbar" aria-label="View">
      <Menu.Root>
        <Menu.Trigger className="icon-button" aria-label="Guides" title="Guides">
          <Icon name="GridFour" size={16} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="positioner" side="top" align="end" sideOffset={6}>
            <Menu.Popup className="menu">
              {GUIDES.map(([id, label]) => (
                <Menu.CheckboxItem
                  key={id}
                  className="menu-item"
                  checked={shown[id]}
                  onCheckedChange={(on) => guidesAtom.set({ ...shown, [id]: on })}
                >
                  <span className="menu-check">
                    <Menu.CheckboxItemIndicator>
                      <Icon name="Check" size={12} />
                    </Menu.CheckboxItemIndicator>
                  </span>
                  {label}
                </Menu.CheckboxItem>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <IconButton label="Zoom out" shortcut="−" side="top" onClick={() => askZoom('out')}>
        <Icon name="MagnifyingGlassMinus" size={16} />
      </IconButton>
      <Button
        className="zoom-value number"
        title={isFit ? 'Show at real size' : 'Show the whole poster'}
        onClick={() => askZoom(isFit ? 'actual' : 'fit')}
      >
        <span className="visually-hidden">Zoom, </span>
        {Math.round(scale * 100)}%
      </Button>
      <IconButton label="Zoom in" shortcut="+" side="top" onClick={() => askZoom('in')}>
        <Icon name="MagnifyingGlassPlus" size={16} />
      </IconButton>
    </div>
  );
}

/** Which moment of the film is under the pointer. */
function HoverTag({ poster }: { poster: Poster | null }) {
  const time = useAtom(hoverTime);
  const sample = time === null ? null : poster?.samples.find((frame) => frame?.time === time);
  if (!sample) return null;
  return (
    <div className="hover-tag" aria-hidden="true">
      {sample.picture && <img src={sample.picture} alt="" />}
      <span className="number">{formatTime(sample.time)}</span>
    </div>
  );
}

/** The name of what is selected, for buttons and headings. */
export const selectionName = (elements: readonly Element[]): string =>
  elements.length === 1 ? nameOf(elements[0] as Element) : `${elements.length} elements`;
