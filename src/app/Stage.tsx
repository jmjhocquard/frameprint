import { ContextMenu } from '@base-ui/react/context-menu';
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
import type { Element } from '../doc/document.ts';
import { elementOf, setElement } from '../doc/edit.ts';
import { pixelSize } from '../doc/format.ts';
import {
  type Area,
  angleTo,
  around,
  between,
  boundsOf,
  fitView,
  HANDLES,
  type Handle,
  holdView,
  isCorner,
  layersAt,
  layersIn,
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
import { COMPACT, LOW, useMedia } from '../ui/useMedia.ts';
import { fonts, studio, useDoc, useFonts, usePoster, useStudio } from './context.ts';
import { PosterSvg } from './PosterSvg.tsx';
import { placeElements } from './places.ts';
import { ReadingSheet } from './ReadingSheet.tsx';
import { editWords, StageMenu } from './StageMenu.tsx';
import { trial } from './trial.ts';
import {
  columnCover,
  DOUBLE,
  guides as guidesAtom,
  hoverTime,
  isPreview,
  openPanel,
  showSelected,
  useAtom,
  viewState,
  zoomRequest,
} from './ui.ts';
import { ViewBar } from './ViewBar.tsx';

const PADDING = 28;
/** The pointer has to move this far before a click becomes a drag, in pixels. */
const SLOP = 4;
/** Lines pull from this far, in pixels. */
const REACH = 6;
const NO_GUIDES: Snapped['guides'] = { x: [], y: [] };

type Gesture =
  | { kind: 'press'; start: Point; id: string | null; canDrag: boolean; isAdding: boolean }
  | { kind: 'pan'; start: Point; view: View }
  /** A frame drawn around elements, on the sheet. Those that were selected `before` stay. */
  | { kind: 'frame'; start: Point; before: readonly string[] }
  | { kind: 'pinch'; distance: number; middle: Point; view: View }
  | { kind: 'move'; start: Point; layers: ReadonlyMap<string, Layer>; ids: readonly string[] }
  | { kind: 'resize'; start: Point; handle: Handle; layer: Layer; element: Element }
  | { kind: 'turn'; layer: Layer; offset: number };

export function Stage({ hasBar }: { hasBar: boolean }) {
  const poster = usePoster();
  const tried = useAtom(trial);
  const doc = useDoc();
  const selected = useStudio((state) => state.selected);
  const isAlone = useAtom(isPreview);
  // There the name of the project needs the room at the top.
  const isCompact = useMedia(COMPACT);
  const isSmall = useMedia(LOW) || isCompact;
  const room = useRef<HTMLDivElement>(null);
  const [whole, setSize] = useState<Area | null>(null);
  const [isDragging, setDragging] = useState(false);
  /** `null` keeps the whole sheet in view, whatever its format and the window are. */
  const [own, setOwn] = useState<View | null>(null);
  const scene = poster?.scene;
  const padding = isAlone ? 12 : whole && whole.width < 600 ? 14 : PADDING;

  // The properties lie over the edge of the stage. A poster that would be below them makes room, but
  // not while something on it is being dragged.
  const cover = useAtom(columnCover);
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    if (!isDragging) setCovered(cover);
  }, [cover, isDragging]);
  const size = useMemo(() => {
    if (!whole || !scene || covered === 0) return whole;
    const { x, scale } = fitView(scene, whole, padding);
    const isFree = x + scene.width * scale <= whole.width - covered;
    return isFree ? whole : { ...whole, width: whole.width - covered };
  }, [whole, scene, covered, padding]);

  useLayoutEffect(() => {
    const element = room.current;
    if (!element) return;
    let last: Area | null = null;
    const measure = () => {
      const next = { width: element.clientWidth, height: element.clientHeight };
      const [dx, dy] = last ? [next.width - last.width, next.height - last.height] : [0, 0];
      last = next;
      setSize(next);
      // What is in the middle of a magnified poster stays there when the room around it changes.
      if (dx !== 0 || dy !== 0) {
        setOwn((now) => now && { ...now, x: now.x + dx / 2, y: now.y + dy / 2 });
      }
    };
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

  // The controls for it can be anywhere in the workspace.
  useEffect(() => {
    viewState.set(view ? { scale: view.scale / actual, isFit: own === null } : null);
  }, [view, own, actual]);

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

  // Alone on the screen, a magnified poster can be moved with the keys as well as with a drag.
  useEffect(() => {
    if (!isAlone || !own || !view) return;
    const move = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const step = event.shiftKey ? 400 : 80;
      const by = {
        ...{ ArrowLeft: [step, 0], ArrowRight: [-step, 0] },
        ...{ ArrowUp: [0, step], ArrowDown: [0, -step] },
      }[event.key];
      if (!by) return;
      event.preventDefault();
      setOwn({ ...view, x: view.x + (by[0] as number), y: view.y + (by[1] as number) });
    };
    window.addEventListener('keydown', move);
    return () => window.removeEventListener('keydown', move);
  }, [isAlone, own, view]);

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
  /** The panel that opens for what was clicked, unless a second click follows. */
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(opening.current), []);
  const [met, setMet] = useState<Snapped['guides']>(NO_GUIDES);
  const [frame, setFrame] = useState<Box | null>(null);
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
    // The key can be let go in another window, which this one does not hear of.
    const leave = () => setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('blur', leave);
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
    // A drag right after a click must not have the poster moved from under it.
    clearTimeout(opening.current);
    if (!scene || !view || event.button === 2) return;
    const at = inRoom(event);
    touches.current.set(event.pointerId, at);
    room.current?.setPointerCapture(event.pointerId);
    if (touches.current.size === 2) {
      // A second finger ends whatever the first one had begun.
      if (['move', 'resize', 'turn'].includes(gesture.current?.kind ?? '')) endDrag();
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
          // Fingers move the sheet. A mouse has its wheel and the space bar for that.
          gesture.current =
            event.pointerType === 'touch'
              ? { kind: 'pan', start: now.start, view }
              : { kind: 'frame', start: onSheet(now.start), before: now.isAdding ? selected : [] };
          return;
        }
        const all = selected.includes(now.id) ? selected : [now.id];
        studio.select(all);
        // The layers panel can select locked elements too. They stay where they are.
        const ids = all.filter((id) => elementOf(doc, id)?.locked === false);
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
      case 'frame': {
        const drawn = between(now.start, point);
        const found = layersIn(scene.layers.filter(isFree), drawn, now.start).map(({ id }) => id);
        setFrame(drawn);
        studio.select([...new Set([...now.before, ...found])]);
        break;
      }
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
    setFrame(null);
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
      clearTimeout(opening.current);
      // On a small screen the panel would lie over the frame that has just been marked.
      if (now.id !== null && !now.isAdding && !(isSmall && now.id === 'art')) {
        // Opening a panel moves the poster, and the second click of two would miss the text.
        if (openPanel.get() !== null) showSelected();
        else {
          opening.current = setTimeout(
            () => studio.getState().selected.length > 0 && showSelected(),
            DOUBLE,
          );
        }
      }
    } else if (now.kind !== 'pan' && now.kind !== 'pinch') endDrag();
  };

  const doubleClick = () => {
    clearTimeout(opening.current);
    const element = selected.length === 1 ? elementOf(doc, selected[0] as string) : undefined;
    if (element?.kind === 'text' && !element.locked) editWords(element);
    else if (selected.length > 0) showSelected();
  };

  /** The menu is about what lies under the pointer, if that is not selected already. */
  const openMenu = (event: { clientX: number; clientY: number }) => {
    gesture.current = null;
    if (!scene || !view) return;
    const point = onSheet(inRoom(event));
    const hits = layersAt(scene.layers, point, REACH / view.scale);
    if (!hits.some(({ id }) => selected.includes(id))) {
      studio.select(hits[0] ? [hits[0].id] : []);
    }
  };

  const chosen = scene?.layers.filter(({ id }) => selected.includes(id)) ?? [];
  const pointed = scene?.layers.find(({ id }) => id === hovered && !selected.includes(id));
  const only = chosen.length === 1 ? (chosen[0] as Layer) : null;
  const canEdit = only !== null && elementOf(doc, only.id)?.locked === false;

  return (
    <section className="stage" aria-label="Poster" tabIndex={-1}>
      {/* For the pointer only: the layers panel, the inspector and the arrow keys do the same. */}
      <StageMenu>
        <ContextMenu.Trigger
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
          onContextMenu={openMenu}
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
              <PosterSvg
                scene={tried?.poster.scene ?? scene}
                label={describe(poster, doc.fields.title)}
              />
              {!isAlone && !tried && (
                <svg className="overlay" aria-hidden="true">
                  <title>Editing marks</title>
                  <GuideLines view={view} poster={poster} margin={doc.layout.margin} met={met} />
                  {pointed && !isDragging && <Outline layer={pointed} scale={view.scale} isQuiet />}
                  {chosen.map((layer) => (
                    <Outline key={layer.id} layer={layer} scale={view.scale} />
                  ))}
                  {frame && (
                    <rect
                      className="selecting"
                      {...{ x: frame.x * view.scale, y: frame.y * view.scale }}
                      {...{ width: frame.w * view.scale, height: frame.h * view.scale }}
                    />
                  )}
                </svg>
              )}
              {!isAlone && !tried && only && canEdit && <Handles layer={only} scale={view.scale} />}
              <ReadingSheet width={scene.width} height={scene.height} />
            </div>
          )}
          {!poster && <p className="stage-wait">Setting up the studio…</p>}
        </ContextMenu.Trigger>
      </StageMenu>
      {!isAlone && poster?.isEmpty && (
        <p className="stage-note" role="status">
          No moments are left to show, so the poster stays as it was. Change how they are chosen in
          the Film panel.
        </p>
      )}
      {!isAlone && hasBar && <ViewBar hasPreview={isCompact} />}
      {tried ? <p className="trial-tag">{tried.label}</p> : <FontWait />}
      <HoverTag poster={poster} />
    </section>
  );
}

const describe = (poster: Poster, title: string) =>
  `Poster ${title ? `“${title}”` : 'without a title'}, made of ${poster.samples.length} ${
    poster.samples.length === 1 ? 'moment' : 'moments'
  }`;

/** The old poster stays until the fonts of the new one are there, which must not look like nothing. */
function FontWait() {
  const doc = useDoc();
  const { loading } = useFonts();
  const isWaiting = usePoster() !== null && loading.size > 0 && !fonts.isReady(doc);
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(() => setLong(true), 400);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [isWaiting]);
  // Always in the page, so that its words are read out when they come.
  return (
    <p className="stage-status" role="status">
      {isLong && <span className="trial-tag">Loading the fonts…</span>}
    </p>
  );
}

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

/** Which moment of the film is under the pointer. */
function HoverTag({ poster }: { poster: Poster | null }) {
  const time = useAtom(hoverTime);
  const marked = useStudio((state) => state.marked);
  const sample = time === null ? null : poster?.samples.find((frame) => frame?.time === time);
  // The marked one is shown large beside the film.
  if (!sample || sample.time === marked) return null;
  return (
    <div className="hover-tag" aria-hidden="true">
      {sample.picture && <img src={sample.picture} alt="" />}
      <span className="number">{formatTime(sample.time)}</span>
    </div>
  );
}
