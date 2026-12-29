import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Store } from './db';
import * as Api from './api';
import * as DB_FIELDS from '../../shared/constants/db-fields';
import type { FavoriteField } from './types';

vi.mock('./api', () => ({
  addFavorite: vi.fn(), getFavorites: vi.fn(), updateFavorite: vi.fn(),
  deleteFavorite: vi.fn(), getFavoriteByUrl: vi.fn(),
}));

describe('お気に入りのキャッシュと同期', () => {
  let store: Store;
  let server: FavoriteField[];
  let online: boolean;
  let nextId: number;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = [{ id: 1, name: 'a', url: 'u1', cur_page: 1 }];
    online = true;
    nextId = 2;
    vi.mocked(Api.getFavorites).mockImplementation(async () => online ? structuredClone(server) : null);
    vi.mocked(Api.getFavoriteByUrl).mockImplementation(async (_c, url) => online ? server.filter(i => i.url === url) : null);
    vi.mocked(Api.addFavorite).mockImplementation(async (_c, name, author, url) => {
      if (!online) return null;
      server.push({ id: nextId++, name, author, url });
      return true;
    });
    vi.mocked(Api.updateFavorite).mockImplementation(async (_c, id, item) => {
      if (!online) return null;
      server = server.map(i => i.id === id ? { ...i, ...item } : i);
      return true;
    });
    vi.mocked(Api.deleteFavorite).mockImplementation(async (_c, id) => {
      if (!online) return null;
      server = server.filter(i => i.id !== id);
      return true;
    });
    store = new Store();
    await store.open();
    await store.setSetting({ id: DB_FIELDS.USER_ID, value: 'user' });
  });
  afterEach(async () => {
    await store.syncFavorites();
    await store.delete();
  });

  it('2回目以降はサーバーの応答を待たない', async () => {
    await store.getFavoriteList();
    await store.syncFavorites();
    let release!: () => void;
    vi.mocked(Api.getFavorites).mockReturnValueOnce(new Promise(r => { release = () => r(null); }));
    expect(await store.getFavoriteList()).toHaveLength(1);
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
  });

  it('通信失敗でキャッシュを消さない', async () => {
    await store.getFavoriteList();
    online = false;
    await store.syncFavorites();
    expect(await store.getFavoriteList()).toHaveLength(1);
  });

  it('オフライン中の追加・更新・削除が、復帰後に反映される', async () => {
    await store.getFavoriteList();
    online = false;
    await store.addFavorite('b', '', 'u2', 'u2/1', 1, 5);
    const temp = (await store.getFavoriteList(false)).find(i => i.url === 'u2')!;
    await store.setFavorite(temp.id!, { cur_page: 3 });
    await store.deleteFavorite(1);
    expect(await store.getFavoriteList(false)).toMatchObject([{ url: 'u2', cur_page: 3 }]);

    online = true;
    await store.syncFavorites();
    expect(server).toMatchObject([{ id: 2, url: 'u2', cur_page: 3 }]);
    // 画面に残っている仮IDで操作しても届く
    await store.deleteFavorite(temp.id!);
    await store.syncFavorites();
    expect(server).toEqual([]);
  });

  it('削除の応答が失われてIDが再利用されても、別の作品は消さない', async () => {
    await store.getFavoriteList();
    vi.mocked(Api.deleteFavorite).mockImplementationOnce(async () => {
      server = [{ id: 1, name: 'new', url: 'u9' }]; // 削除は成功し、別端末の追加が同じIDになった
      return null;
    });
    await store.deleteFavorite(1);
    await store.syncFavorites();
    await store.syncFavorites();
    expect(server).toMatchObject([{ url: 'u9' }]);
    expect(Api.deleteFavorite).toHaveBeenCalledTimes(1);
  });

  it('サーバーが失敗を返した追加は残して再送する', async () => {
    vi.mocked(Api.addFavorite).mockResolvedValueOnce(false);
    await store.addFavorite('b', '', 'u2', 'u2/1', 1, 5);
    await store.syncFavorites();
    await store.syncFavorites();
    expect(server.filter(i => i.url === 'u2')).toHaveLength(1);
  });

  it('別端末で進んだ読書位置を、古い更新で戻さない', async () => {
    await store.getFavoriteList();
    online = false;
    await store.setFavorite(1, { cur_page: 3 });
    server[0]!.cur_page = 8;
    online = true;
    await store.syncFavorites();
    expect(server[0]!.cur_page).toBe(8);
  });

  it('追加が届いたのに応答を受け取れなくても、二重登録しない', async () => {
    vi.mocked(Api.addFavorite).mockImplementationOnce(async () => {
      server.push({ id: nextId++, name: 'b', url: 'u2' });
      return null;
    });
    await store.addFavorite('b', '', 'u2', 'u2/1', 1, 5);
    await store.syncFavorites();
    await store.syncFavorites();
    expect(server.filter(i => i.url === 'u2')).toHaveLength(1);
  });
});
