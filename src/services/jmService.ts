import type { JMComicInfo, JMChapter, JMPage } from '../types';

interface JMSearchResponse {
    results: JMComicInfo[];
    hasMore: boolean;
    page: number;
}

class JMService {
    private baseUrl = '/api/jm';

    async search(keyword: string, page: number = 1, sort: string = 'mr'): Promise<JMSearchResponse> {
        try {
            const resp = await fetch(`${this.baseUrl}/search?keyword=${encodeURIComponent(keyword)}&page=${page}&sort=${encodeURIComponent(sort)}`);
            if (resp.ok) {
                const data = await resp.json();
                // Normalize comic_id to id and cover_url to cover
                const results = data.results.map((item: any) => ({
                    id: item.comic_id || item.id,
                    title: item.title,
                    author: item.author || 'Unknown',
                    cover: item.cover_url || item.cover,
                    tags: item.tags || [],
                    description: item.description || '',
                    views: item.views || ''
                }));
                return {
                    results,
                    hasMore: data.has_more,
                    page: data.page
                };
            }
            return { results: [], hasMore: false, page: 1 };
        } catch (e) {
            console.error("JM Search Error:", e);
            return { results: [], hasMore: false, page: 1 };
        }
    }

    async getDetail(id: string): Promise<{ comic: JMComicInfo, chapters: JMChapter[] }> {
        try {
            const resp = await fetch(`${this.baseUrl}/comic/${id}`);
            if (resp.ok) return await resp.json();
            throw new Error("Failed to load details");
        } catch (e) {
            console.error("JM Detail Error:", e);
            throw e;
        }
    }

    async getPages(chapterId: string): Promise<JMPage[]> {
        try {
            const resp = await fetch(`${this.baseUrl}/chapter/${chapterId}`);
            if (resp.ok) return await resp.json();
            return [];
        } catch (e) {
            console.error("JM Pages Error:", e);
            return [];
        }
    }
}

export const jmService = new JMService();
