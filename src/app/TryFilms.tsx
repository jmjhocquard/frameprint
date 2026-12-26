import { Button } from '@base-ui/react/button';
import { loadingFilm, OPEN_FILMS, type OpenFilm, previewOf, tryFilm } from './demos.ts';
import { useAtom } from './ui.ts';

/** Films that can be tried without one of your own, as posters that were made from them. */
export function TryFilms({ current }: { current?: string | undefined }) {
  const loading = useAtom(loadingFilm);
  return (
    <>
      <ul className="try-films">
        {OPEN_FILMS.map((film) => {
          const { id, title } = film;
          const isLoading = loading === id;
          return (
            <li key={id}>
              <Button
                className="try-film"
                disabled={loading !== null}
                focusableWhenDisabled
                aria-current={current === id || undefined}
                aria-busy={isLoading || undefined}
                onClick={() => void tryFilm(film)}
              >
                <img src={previewOf(film)} alt="" width={240} height={336} loading="lazy" />
                <span>{isLoading ? 'Opening…' : title}</span>
              </Button>
            </li>
          );
        })}
      </ul>
      <p className="secondary">
        Open films of the Blender Foundation, free to use under{' '}
        <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
          CC BY 3.0
        </a>
        .
      </p>
    </>
  );
}

/** Where the video of a film to try can be had, for those who want more than its small frames. */
export function VideoLink({ film: { video } }: { film: OpenFilm }) {
  const size = `${Math.round(video.size / 1e6)} MB`;
  return (
    <>
      It is not part of this demo, but its makers{' '}
      <a href={video.address} target="_blank" rel="noreferrer">
        offer it for download
      </a>{' '}
      ({video.address.endsWith('.zip') ? `${size}, packed as ZIP` : size}).
    </>
  );
}
