import { describe, it, expect, vi, beforeEach } from 'vitest';
import { findNextEpisode } from './next';
import { TxtMiruSiteManager } from '../../plugins';

vi.mock('../../plugins', () => ({ TxtMiruSiteManager: { FindSite: vi.fn() } }));

describe('次の話', () => {
    const GetInfo = vi.fn();
    const GetDocument = vi.fn();
    const item = { id: 1, url: 'u/', cur_url: 'u/2/', cur_page: 2, max_page: 3 };
    const use = (site: object) => vi.mocked(TxtMiruSiteManager.FindSite).mockReturnValue(site as any);
    const numbered = { EpisodeUrl: (u: string, n: number) => `${u}${n}/`, GetInfo, GetDocument };
    beforeEach(() => vi.clearAllMocks());

    it('連番サイトは通信せずにURLを作る', async () => {
        use(numbered);
        expect(await findNextEpisode(item, {})).toEqual({ url: 'u/3/' });
        expect(GetInfo).not.toHaveBeenCalled();
        expect(GetDocument).not.toHaveBeenCalled();
    });
    it('最新まで読んでいたら話数を確認する', async () => {
        use(numbered);
        GetInfo.mockResolvedValueOnce([{ max_page: 4 }]).mockResolvedValueOnce([{ max_page: 3 }]);
        expect(await findNextEpisode({ ...item, cur_page: 3 }, {})).toEqual({ url: 'u/4/', maxPage: 4 });
        expect(await findNextEpisode({ ...item, cur_page: 3 }, {})).toEqual({ url: null });
    });
    it('他のサイトは今の話の次へリンクを使う', async () => {
        use({ GetInfo, GetDocument });
        GetDocument.mockResolvedValue({ 'next-episode': 'k/next' });
        expect(await findNextEpisode(item, {})).toEqual({ url: 'k/next' });
    });
});
