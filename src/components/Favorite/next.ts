import { TxtMiruSiteManager } from "@/plugins";
import { FavoriteItem } from "./types";

export type NextEpisode = { url: string | null, maxPage?: number };

/** 読んでいる話の「次の話」のURL。まだ無ければ url は null */
export const findNextEpisode = async (item: FavoriteItem, loading: any): Promise<NextEpisode> => {
    const site = TxtMiruSiteManager.FindSite(item.url);
    if (!site || item.max_page === -1) return { url: null }; // 短編に次の話は無い

    // 連番のサイト（なろう）は本文を読まずにURLを作る
    if (site.EpisodeUrl) {
        const next = Number(item.cur_page || 0) + 1;
        let max = Number(item.max_page || 0);
        let maxPage: number | undefined;
        if (next > max) { // 手元の話数まで読んでいたら、最新の話数を確認する
            const latest = Number((await site.GetInfo(loading, [item.url]))?.[0]?.max_page ?? 0);
            if (latest > max) max = maxPage = latest;
        }
        const url = next <= max ? site.EpisodeUrl(item.url, next) : null;
        return maxPage === undefined ? { url } : { url, maxPage };
    }

    // それ以外は、今の話（未読なら目次）の「次へ」リンクを使う
    const doc = await site.GetDocument(loading, item.cur_url || item.url);
    return { url: doc?.["next-episode"] || null };
}
