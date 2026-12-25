import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kept } from '../../src/app/kept.ts';

const store = vi.hoisted(() => ({ values: new Map<string, unknown>(), isThere: true }));
vi.mock('../../src/state/storage.ts', () => ({
  readSetting: async (id: string) => (store.isThere ? store.values.get(id) : undefined),
  writeSetting: async (id: string, value: unknown) => {
    if (store.isThere) store.values.set(id, value);
  },
}));

const names = () => kept<readonly string[]>('names', [], (value) => (value ?? []) as string[]);
const add = (name: string) => (all: readonly string[]) => [
  ...all.filter((known) => known !== name),
  name,
];
beforeEach(() => {
  store.values.clear();
  store.isThere = true;
});

describe('lists that are kept in the browser', () => {
  it('do not lose what was stored to a change that came before it was read', async () => {
    store.values.set('names', ['old']);
    const list = names();
    const change = list.change(add('new'));
    expect(list.value.get()).toEqual(['new']);
    await Promise.all([list.load(), change]);
    expect(list.value.get()).toEqual(['old', 'new']);
    expect(store.values.get('names')).toEqual(['old', 'new']);
  });

  it('take over what another tab has added', async () => {
    const [here, there] = [names(), names()];
    await Promise.all([here.load(), there.load()]);
    await here.change(add('a'));
    await there.change(add('b'));
    expect(store.values.get('names')).toEqual(['a', 'b']);
  });

  it('show quick changes at once and in order', async () => {
    const list = names();
    const changes = ['a', 'b', 'a'].map((name) => list.change(add(name)));
    expect(list.value.get()).toEqual(['b', 'a']);
    await Promise.all(changes);
    expect(store.values.get('names')).toEqual(['b', 'a']);
  });

  it('work without a store until the page is closed', async () => {
    store.isThere = false;
    const list = names();
    await list.change(add('a'));
    await list.change(add('b'));
    expect(list.value.get()).toEqual(['a', 'b']);
  });
});
