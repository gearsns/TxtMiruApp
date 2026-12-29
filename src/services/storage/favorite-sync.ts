// サーバー保存のお気に入りを端末にキャッシュし、変更は後からまとめて送る。
//   cache  : 最後に確認できたサーバー上の一覧
//   outbox : まだサーバーに届いていない変更
//   画面表示 = cache に outbox を重ねたもの
import type { EntityTable } from "dexie"
import * as Api from './api'
import { ApiConfig, FavoriteCache, FavoriteField, FavoriteOp } from "./types"

const keyOf = (config: ApiConfig) => `${config.baseUrl}\n${config.userId}`;

export const applyOps = (list: FavoriteField[], ops: FavoriteOp[]): FavoriteField[] =>
    ops.reduce((acc, op) => {
        switch (op.type) {
            case "add":
                return acc.some(i => i.url === op.item.url) ? acc : [...acc, { ...op.item, id: -op.seq! }];
            case "update":
                return acc.map(i => i.url === op.url ? { ...i, ...op.item, id: i.id! } : i);
            case "delete":
                return acc.filter(i => i.url !== op.url);
        }
    }, list);

export class FavoriteSync {
    private queue: Promise<unknown> = Promise.resolve();
    private listeners = new Set<() => void>();
    /** 呼び出し元に渡したID → URL。サーバーのIDは再利用されるので、作品はURLで特定する */
    private urls = new Map<number, string>();

    constructor(
        private cache: EntityTable<FavoriteCache, 'key'>,
        private outbox: EntityTable<FavoriteOp, 'seq'>,
    ) { }

    onChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    private pending = (key: string) => this.outbox.orderBy("seq").filter(op => op.key === key).toArray();

    private async view(key: string): Promise<FavoriteField[]> {
        // 送信処理と重なっても矛盾しないように outbox を先に読む
        const ops = await this.pending(key);
        return this.remember(applyOps((await this.cache.get(key))?.list ?? [], ops));
    }

    private remember(list: FavoriteField[]) {
        list.forEach(i => this.urls.set(Number(i.id), i.url));
        return list;
    }

    /** 一覧。キャッシュがあれば通信を待たずに返す */
    async list(config: ApiConfig, refresh: boolean): Promise<FavoriteField[]> {
        const key = keyOf(config);
        if (await this.cache.get(key)) {
            if (refresh) void this.sync(config);
        } else {
            await this.sync(config); // 初回だけは待つ
        }
        return this.view(key);
    }

    /** URL指定の取得。読書位置の判定に使うので、サーバーを優先し、つながらなければキャッシュ */
    async findByUrl(config: ApiConfig, url: string, pageNo: number, curUrl: string, fetchOpt?: RequestInit): Promise<FavoriteField[]> {
        const key = keyOf(config);
        const ops = await this.pending(key);
        const remote = await Api.getFavoriteByUrl(config, url, pageNo, curUrl, fetchOpt);
        const list = remote
            // 未送信の追加は、サーバーの結果にも重ねる
            ? applyOps(remote, ops)
            : await this.view(key);
        return this.remember(list.filter(i => i.url === url || remote?.some(r => r.id === i.id)));
    }

    async add(config: ApiConfig, item: FavoriteField) {
        const op: FavoriteOp = { key: keyOf(config), type: "add", item };
        const seq = await this.outbox.add(op);
        this.urls.set(-Number(seq), item.url);
        void this.sync(config);
    }
    update(config: ApiConfig, id: number, item: Partial<FavoriteField>) {
        return this.push(config, id, url => ({ key: keyOf(config), type: "update", id, url, item }));
    }
    remove(config: ApiConfig, id: number) {
        return this.push(config, id, url => ({ key: keyOf(config), type: "delete", id, url }));
    }

    /** 端末に記録した時点で完了。送信はバックグラウンド */
    private async push(config: ApiConfig, id: number, makeOp: (url: string) => FavoriteOp): Promise<void> {
        const url = this.urls.get(id);
        if (!url) return;
        await this.outbox.add(makeOp(url));
        void this.sync(config);
    }

    /** 未送信分を送ってから、最新の一覧を取り込む。同時には1つだけ動かす */
    sync(config: ApiConfig): Promise<void> {
        const run = async () => {
            const key = keyOf(config);
            const before = JSON.stringify(await this.view(key));
            await this.flush(config, key);
            const list = await Api.getFavorites(config);
            if (list) await this.cache.put({ key, list }); // 失敗時はキャッシュを残す
            if (JSON.stringify(await this.view(key)) !== before) {
                this.listeners.forEach(listener => listener());
            }
        };
        // 別タブとの二重送信も防ぐ
        const locked = async () => { await (globalThis.navigator?.locks?.request("txtmiru-favorite-sync", run) ?? run()); };
        const result = this.queue.then(locked).catch(e => console.error("Favorite sync failed:", e));
        this.queue = result;
        return result;
    }

    /** 古い順に送る。失敗したら中断して、次の機会に再送する */
    private async flush(config: ApiConfig, key: string): Promise<void> {
        let server: FavoriteField[] | null = null;
        for (; ;) {
            const op = (await this.pending(key))[0];
            if (!op) return;
            // 追加と削除の前は必ず最新を取り直す（二重登録・別作品の削除を防ぐ）
            if (!server || op.type !== "update") server = await Api.getFavorites(config);
            if (!server) return;

            if (op.type === "add") {
                const { name, author = "", url, cur_url = "", cur_page = 1, max_page = 1 } = op.item;
                if (!server.some(i => i.url === url)) {
                    if (await Api.addFavorite(config, name, author, url, cur_url, cur_page, max_page) !== true) return;
                    server = await Api.getFavorites(config);
                    if (!server) return;
                }
            } else {
                const same: FavoriteField[] = server.filter(i => i.url === op.url);
                const target: FavoriteField | undefined = same.find(i => Number(i.id) === op.id) ?? same[0];
                // サーバーに無ければ、することはない
                if (target && op.type === "delete") {
                    if (await Api.deleteFavorite(config, Number(target.id)) !== true) return;
                    server = server.filter(i => i !== target);
                } else if (target && op.type === "update") {
                    const item = { ...op.item };
                    // 別の端末で先まで読んでいたら、読書位置は戻さない
                    if (item.cur_page !== undefined && item.cur_page <= Number(target.cur_page ?? 0)) {
                        delete item.cur_page;
                        delete item.cur_url;
                    }
                    if (Object.keys(item).length > 0) {
                        if (await Api.updateFavorite(config, Number(target.id), item) !== true) return;
                        server = server.map(i => i === target ? { ...i, ...item } : i);
                    }
                }
            }
            await this.cache.put({ key, list: server });
            await this.outbox.delete(op.seq!);
        }
    }
}
