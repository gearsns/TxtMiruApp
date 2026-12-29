import css from "./styles.css?inline"
import html from "./main.html?raw"
import { db } from '@/services/storage'
import * as Shared from '@shared'
import { TxtMiruLoading } from "../Loading"
import { TxtMiruMessageBox } from "../MessageBox"
import { openInputURL } from "../InputURL"
import { FavoriteItem } from "./types"
import { addSite, folderNames, getUpdateTargets, makeTBody, performUpdateLogic } from "./logic"
import { createAndOpen, ModalBase } from "../Base"
import { findNextEpisode } from "./next"

const sheet = new CSSStyleSheet();
sheet.replaceSync(css);

export class TxtMiruFavorite extends ModalBase {
    private favoriteList: FavoriteItem[] = [];
    private loader: TxtMiruLoading = new TxtMiruLoading();
    public onSave?: (url: string) => void;

    constructor() {
        super(html, sheet);
    }

    /** 公開API: 表示 */
    public show = async (): Promise<void> => {
        const loader = this.loader.begin();
        await this.reload();
        if (loader.signal?.aborted) {
            this.hide();
        } else {
            const container = this.getEl("container");
            if (container) container.classList.remove("hide");
        }
        this.loader.end();
    }
    private dispList = (): void => {
        const table = this.getEl("novel_list");
        if (!table) return;

        const column_name = db.setting[Shared.DB.FAVORITE_SORT_COLUMN];
        const column_name_order = db.setting[Shared.DB.FAVORITE_SORT_COLUMN_ORDER];

        // 列は左側に増えるので、スクロール位置は右端からの距離で保つ
        const container = this.root.querySelector<HTMLElement>(".sticky_table");
        const fromRight = container ? container.scrollWidth - container.scrollLeft : 0;

        table.querySelectorAll(".header_row ~ *").forEach(el => el.remove());
        const open = db.setting[Shared.DB.FAVORITE_OPEN_FOLDER];

        table.insertAdjacentHTML('beforeend', makeTBody(this.favoriteList, column_name, column_name_order, open === undefined ? undefined : String(open)));
        if (container) container.scrollLeft = container.scrollWidth - fromRight;
        this.updateButtons();
    }

    /** 開いたフォルダの見出しを、項目名の列のすぐ左に表示する */
    private scrollToFolder = (name: string): void => {
        const container = this.root.querySelector<HTMLElement>(".sticky_table");
        const header = this.root.querySelector<HTMLElement>(".header_row .grid_th:last-child");
        const heading = Array.from(this.root.querySelectorAll<HTMLElement>(".grid_folder"))
            .find(el => el.dataset["folder"] === name);
        if (!container || !header || !heading) return;
        heading.style.position = "static"; // 固定をいったん外して本来の位置を測る
        container.scrollLeft += heading.getBoundingClientRect().right - header.getBoundingClientRect().left;
        heading.style.position = "";
    }

    /** サーバー保存の場合は、シートに folder 列がある時だけフォルダを使える */
    private canMove = () => !db.setting[Shared.DB.USER_ID] || this.favoriteList.some(i => i.folder !== undefined);

    /** 作品を選んでいる間は「追加」を「移動」にする */
    private updateButtons = (): void => {
        const button = this.root.querySelector<HTMLElement>('[data-action="regist"], [data-action="move"]');
        if (!button) return;
        const move = this.canMove() && this.root.querySelector(".check_on[item_id]") !== null;
        button.dataset["action"] = move ? "move" : "regist";
        button.textContent = move ? "移動" : "追加";
    }

    private openFolder = async (name: string): Promise<void> => {
        await db.setSetting({ id: Shared.DB.FAVORITE_OPEN_FOLDER, value: name });
    }

    /** 移動先を選ぶ。キャンセルは null */
    private chooseFolder(): Promise<string | null> {
        const dialog = this.getEl("folder_dialog") as HTMLDialogElement;
        const list = dialog.querySelector(".folder_choices")!;
        const input = dialog.querySelector("input")!;
        input.value = "";
        list.replaceChildren(...["", ...folderNames(this.favoriteList)].map(name => {
            const button = document.createElement("button");
            button.value = `=${name}`;
            button.textContent = name || "未分類";
            return button;
        }));
        dialog.returnValue = "";
        dialog.showModal();
        return new Promise(resolve => dialog.addEventListener("close", () => {
            const value = dialog.returnValue;
            const created = input.value.trim();
            if (value === "new" && created) resolve(created === "未分類" ? "" : created);
            else resolve(value.startsWith("=") ? value.slice(1) : null);
        }, { once: true }));
    }

    private async handleMove(): Promise<void> {
        const ids = Array.from(this.root.querySelectorAll(".check_on[item_id]"), el => Number(el.getAttribute("item_id")));
        const folder = await this.chooseFolder();
        if (folder === null) return;
        this.loader.begin();
        for (const id of ids) await db.setFavorite(id, { folder });
        await this.reload();
        // reload の右端スクロールの後で、開いていたフォルダに戻す
        const open = String(db.setting[Shared.DB.FAVORITE_OPEN_FOLDER] ?? folderNames(this.favoriteList)[0] ?? "");
        setTimeout(() => this.scrollToFolder(open), 0);
        this.loader.end();
    }

    /** 裏の同期で内容が変わったら、選択とスクロール位置を保ったまま描き直す */
    private refresh = async (): Promise<void> => {
        // 処理中は触らない（処理の最後に reload される）
        if (this.loader.isLoading) return;
        const list = await db.getFavoriteList(false);
        if (this.loader.isLoading) return;

        const selected = new Set(Array.from(this.root.querySelectorAll(".check_on"), el => el.getAttribute("url")));

        this.favoriteList = list;
        this.dispList();

        this.root.querySelectorAll(".grid_row[url]").forEach(el => {
            if (selected.has(el.getAttribute("url")) && !el.classList.contains("closed")) el.classList.add("check_on");
        });
        this.updateButtons();
    }

    public reload = async (): Promise<void> => {
        const table = this.getEl("novel_list");
        if (table) table.style.visibility = "hidden";

        this.favoriteList = await db.getFavoriteList();
        this.dispList();
        if (table) table.style.visibility = "visible";
        setTimeout(() => {
            const tableContainer = this.root.querySelector('.sticky_table');
            if (tableContainer) {
                tableContainer.scrollLeft = tableContainer.scrollWidth;
            }
        }, 0);
    }

    /** 長押し・右クリックのメニュー */
    private async showRowMenu(id: number): Promise<void> {
        const item = this.favoriteList.find(i => Number(i.id) === id);
        if (!item) return;
        const choice = await TxtMiruMessageBox.show(Shared.escapeHtml(item.name ?? ""), {
            "buttons": [
                { text: "続きから", className: "continue", value: "current" },
                { text: "次の話から", className: "next", value: "next" },
                { text: "目次", className: "index", value: "index" },
                { text: "閉じる", className: "blue", value: "close" },
            ]
        });
        if (choice === "current" || choice === "index") {
            this.hide();
            this.onSave?.(choice === "current" ? item.cur_url || item.url : item.url);
        }
        if (choice !== "next") return;

        const loading = this.loader.begin("次の話を確認中...");
        let next: Awaited<ReturnType<typeof findNextEpisode>> = { url: null };
        try {
            next = await findNextEpisode(item, loading);
            if (next.maxPage) await db.setFavorite(id, { max_page: next.maxPage });
        } catch (e) {
            console.error(e);
        }
        const aborted = loading.signal?.aborted;
        this.loader.end();
        if (aborted) return;

        let url = next.url;
        if (!url) {
            const open = await TxtMiruMessageBox.show("次の話が見つかりませんでした。", { "buttons": [{ text: "今の話を開く", className: "blue", value: "current" }, "閉じる"] });
            if (open !== "current") return;
            url = item.cur_url || item.url;
        }
        this.hide();
        this.onSave?.(url);
    }

    /** 右クリックと長押し（iPhone は contextmenu が来ないのでタイマーで判定） */
    private setupRowMenu(nl: HTMLElement, signal: AbortSignal): void {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let start = { x: 0, y: 0 };
        let opened = false;
        let pointerType = "mouse";
        const cancel = () => clearTimeout(timer);
        const rowId = (e: Event) => (e.target as HTMLElement).closest(".grid_row[item_id]")?.getAttribute("item_id");
        const open = (id: string) => {
            cancel();
            if (opened) return;
            opened = true;
            void this.showRowMenu(Number(id));
        };
        nl.addEventListener("pointerdown", (e) => {
            cancel();
            opened = false;
            pointerType = e.pointerType;
            const id = rowId(e);
            if (!id || e.button !== 0) return;
            start = { x: e.clientX, y: e.clientY };
            timer = setTimeout(() => open(id), 900);
        }, { signal });
        nl.addEventListener("pointermove", (e) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
        }, { signal });
        ["pointerup", "pointercancel", "pointerleave"].forEach(type => nl.addEventListener(type, cancel, { signal }));
        nl.addEventListener("contextmenu", (e) => {
            const id = rowId(e);
            if (!id) return;
            e.preventDefault();
            // タッチの長押しでもOSがこれを早めに出すので、タッチはタイマーだけで開く
            if (pointerType === "mouse") open(id);
        }, { signal });
        // 長押しの指を離した時に、選択が切り替わらないようにする
        nl.addEventListener("click", (e) => {
            if (opened) e.stopImmediatePropagation();
            opened = false;
        }, { signal, capture: true });
    }

    private loadNovel(attrName: "url" | "cur_url", comment: string) {
        const selectedRows = this.root.querySelectorAll<HTMLElement>(".check_on");
        if (selectedRows.length === 1) {
            const target = selectedRows[0];
            const url = target?.getAttribute(attrName);
            if (url) {
                this.hide();
                this.onSave?.(url);
                return;
            }
        }
        TxtMiruMessageBox.show(`${comment}から表示したいページを選択してください。`, { "buttons": ["閉じる"] });
    }

    private async handleDelete(): Promise<void> {
        if (this.root.querySelector(".check_on")) {
            const e = await TxtMiruMessageBox.show("選択されているページをお気に入りから削除します。", { "buttons": [{ text: "削除", className: "blue", value: "delete" }, "削除しない"] });
            if (e !== "delete") { return; }
            this.loader.begin();
            for (const tr of this.root.querySelectorAll(".check_on")) {
                await db.deleteFavorite(Number(tr.getAttribute("item_id") ?? 0));
            }
            await this.reload();
            this.loader.end();
        } else {
            await TxtMiruMessageBox.show("お気に入りから削除したいページを選択してください。", { "buttons": ["閉じる"] });
        }
    }
    private async handleUpdate(): Promise<void> {
        const trList = this.root.querySelectorAll(".grid_row");
        const targets = getUpdateTargets(trList);
        if (targets.length === 0) {
            if (this.root.querySelector(".grid_folder") && !this.root.querySelector(".grid_folder.open")) {
                await TxtMiruMessageBox.show("更新を確認するフォルダを開いてください。", { "buttons": ["閉じる"] });
            }
            return;
        }
        const loading = this.loader.begin();
        try {
            const targetsMap = new Map(targets.map(i => [i.url, i]));
            await performUpdateLogic(loading,
                targets.map(i => i.url as string),
                new Map(targets.map(i => [i.url, i.id])),
                db,
                this.loader.update,
                (url) => {
                    const target = targetsMap.get(url);
                    if (target) {
                        target.element.classList.add("loading");
                        return target.title;
                    }
                },
                (siteInfo) => {
                    const element = targetsMap.get(siteInfo.url)?.element;
                    if (element?.classList.contains("loading")) {
                        element.classList.remove("loading");
                    }
                }
            );
        } catch (e) {
            console.log(e);
        }
        if (loading.signal?.aborted) {
            this.loader.begin();
        }
        await this.reload();
        this.loader.end();
    }
    protected setupEvents(signal: AbortSignal): void {
        const unsubscribe = db.onFavoritesChanged(() => { void this.refresh(); });
        signal.addEventListener("abort", unsubscribe);

        this.setupRootEvents(signal, (action) => {
            if (action === "regist") { // 追加
                openInputURL(() => { }, (url: string) => this.handleAddSite(url));
            } else if (action === "move") { // フォルダへ移動
                this.handleMove();
            } else if (action === "delete") { // 削除
                this.handleDelete();
            } else if (action === "update") { // 最新情報に更新
                this.handleUpdate();
            } else if (action === "first") { // 最初から
                this.loadNovel("url", "トップ");
            } else if (action === "continue") { // 続きから
                this.loadNovel("cur_url", "続きから");
            }
        });

        const nl = this.getEl("novel_list");
        if (nl) this.setupRowMenu(nl, signal);
        // 名前の入力中の Enter は「作成して移動」にする（既定では先頭の移動先が選ばれてしまう）
        const dialog = this.getEl("folder_dialog") as HTMLDialogElement | null;
        dialog?.querySelector("input")?.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.isComposing) {
                e.preventDefault();
                dialog.close("new");
            }
        }, { signal });
        // 開いている見出しは、項目名の列の左に固定する（表示されて幅が決まった時に反映）
        const header = nl?.querySelector<HTMLElement>(".header_row .grid_th:last-child");
        if (nl && header) {
            const observer = new ResizeObserver(() => nl.style.setProperty("--header-width", `${header.offsetWidth}px`));
            observer.observe(header);
            signal.addEventListener("abort", () => observer.disconnect());
        }
        // リスト内クリック（選択/ソート）
        nl?.addEventListener("click", async (e) => {
            const heading = (e.target as HTMLElement).closest<HTMLElement>(".grid_folder");
            if (heading) { // 開くのは1つだけ。" " は全部閉じた状態
                const name = heading.dataset["folder"] ?? "";
                await this.openFolder(heading.classList.contains("open") ? " " : name);
                this.dispList();
                this.scrollToFolder(name);
                return;
            }
            const row = (e.target as HTMLElement).closest(".grid_row");
            if (!row) {
                return;
            }
            if (row.classList.contains("header_row")) {
                const target = (e.target as HTMLElement).closest("[name]");
                if (!target) {
                    return;
                }
                const name = target.getAttribute("name") as string
                await db.setSetting([
                    {
                        id: Shared.DB.FAVORITE_SORT_COLUMN_ORDER,
                        value: db.setting[Shared.DB.FAVORITE_SORT_COLUMN_ORDER] === name ? "" : name
                    }, {
                        id: Shared.DB.FAVORITE_SORT_COLUMN, value: name
                    }
                ]);
                this.dispList();
            } else {
                row.classList.toggle("check_on");
                this.updateButtons();
            }
        }, { signal });

        // ダブルクリックで続きから
        nl?.addEventListener("dblclick", (e) => {
            const row = (e.target as HTMLElement).closest(".grid_row");
            if (!row) return;
            const url = row.getAttribute("cur_url") || row.getAttribute("url");
            if (url) {
                this.hide();
                this.onSave?.(url);
            }
        }, { signal });

        const tableContainer = this.root.querySelector('.sticky_table') as HTMLElement;
        tableContainer?.addEventListener("wheel", (e) => {
            Shared.scrollToAnim(tableContainer, e.deltaY < 0);
            e.preventDefault();
        }, { signal });
    }

    private async handleAddSite(url: string): Promise<void> {
        const loading = this.loader.begin();
        try {
            const ret = await addSite(db, url, loading);
            if (ret.result) {
                await this.openFolder(""); // 追加した作品は未分類に入る
                await this.reload();
            } else if (ret.error) {
                await TxtMiruMessageBox.show(ret.error, { "buttons": ["閉じる"] });
                await this.reload();
            }
        } catch {

        } finally {
            this.loader.end();
        }
    }
}

// コンポーネントの登録
customElements.define('txtmiru-favorite', TxtMiruFavorite);

export const openFavorite = (onClose: () => void, onSave: (url: string) => void) => {
    createAndOpen<TxtMiruFavorite>('txtmiru-favorite', (el) => {
        el.onClose = onClose;
        el.onSave = onSave;
    });
};
