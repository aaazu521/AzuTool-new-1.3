import React, { useState, useContext, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UIContext } from '../../contexts/UIContext';
import { SettingsContext } from '../../contexts/SettingsContext';
import { 
    XIcon, 
    RefreshIcon,
    SearchIcon, 
    BookOpenIcon, 
    DownloadIcon, 
    ChevronLeftIcon, 
    ChevronRightIcon, 
    StarIcon,
    Loader as LoaderIcon,
    SparklesIcon,
    ArrowUpRightIcon
} from '../Icons';
import { Loader } from '../Loader';
import { isColorLight } from '../../utils/colorUtils';
import JSZip from 'jszip';
import { jmService } from '../../services/jmService';
import type { JMComicInfo, JMChapter, JMPage } from '../../types';
import md5 from 'md5';

// Image Descrambling Logic
const getScrambleNum = (comicId: string, imageName: string, serverScrambleId?: number) => {
    const aid = parseInt(comicId);
    const sid = serverScrambleId !== undefined && serverScrambleId !== 0 ? serverScrambleId : 220980;

    if (aid < sid) return 0;
    if (aid < 268850) return 10;
    
    // MD5 logic for modern albums
    const x = aid < 421926 ? 10 : 8;
    const s = `${aid}${imageName}`;
    const md5Hex = md5(s);
    let num = md5Hex.charCodeAt(md5Hex.length - 1);
    num %= x;
    num = num * 2 + 2;
    return num;
};

// Image Descrambling Utility
const descrambleImage = async (src: string, scrambleNum: number): Promise<Blob> => {
    if (scrambleNum === 0) {
        const resp = await fetch(src);
        return await resp.blob();
    }

    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.referrerPolicy = "no-referrer";
        img.src = src;

        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error("Canvas context failed"));
                return;
            }

            const w = img.width;
            const h = img.height;
            canvas.width = w;
            canvas.height = h;

            const num = scrambleNum;
            const remainder = Math.floor(h % num);

            ctx.clearRect(0, 0, w, h);

            for (let i = 0; i < num; i++) {
                let copyH = Math.floor(h / num);
                let py = copyH * i;
                let y = h - (copyH * (i + 1)) - remainder;

                if (i === 0) {
                    copyH = copyH + remainder;
                } else {
                    py = py + remainder;
                }

                ctx.drawImage(img, 0, y, w, copyH, 0, py, w, copyH);
            }
            
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error("Blob creation failed"));
            }, 'image/jpeg', 0.9);
        };

        img.onerror = () => reject(new Error("Image load failed"));
    });
};

const DescrambledImage: React.FC<{ src: string, scrambleNum: number }> = ({ src, scrambleNum }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading');

    useEffect(() => {
        if (scrambleNum === 0) {
            setStatus('done');
            return;
        }

        const img = new Image();
        img.crossOrigin = "anonymous";
        img.referrerPolicy = "no-referrer";
        img.src = src;

        img.onload = () => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;

            const w = img.width;
            const h = img.height;
            canvas.width = w;
            canvas.height = h;

            // JM Scramble Algorithm (Exact Matching Official)
            const num = scrambleNum;
            const remainder = Math.floor(h % num);

            ctx.clearRect(0, 0, w, h);

            for (let i = 0; i < num; i++) {
                let copyH = Math.floor(h / num);
                let py = copyH * i;
                let y = h - (copyH * (i + 1)) - remainder;

                if (i === 0) {
                    copyH = copyH + remainder;
                } else {
                    py = py + remainder;
                }

                ctx.drawImage(img, 0, y, w, copyH, 0, py, w, copyH);
            }
            
            setStatus('done');
        };

        img.onerror = () => setStatus('error');
    }, [src, scrambleNum]);

    if (scrambleNum === 0) {
        return <img src={src} alt="" className="w-full h-auto select-none" referrerPolicy="no-referrer" />;
    }

    return (
        <div className="relative w-full">
            {status === 'loading' && (
                <div className="aspect-[3/4] flex items-center justify-center bg-slate-900 border border-slate-800 rounded-lg">
                    <LoaderIcon className="animate-spin text-slate-700" />
                </div>
            )}
            <canvas ref={canvasRef} className={`w-full h-auto select-none ${status === 'done' ? 'block' : 'hidden'}`} />
            {status === 'error' && <div className="text-red-500 font-mono text-center p-4">图片加载失败</div>}
        </div>
    );
};

interface JMModalProps {
    isOpen: boolean;
    onClose: () => void;
}

type ViewState = 'search' | 'detail' | 'reader';

const JMModal: React.FC<JMModalProps> = ({ isOpen, onClose }) => {
    const { settings } = useContext(SettingsContext);
    const { showToast } = useContext(UIContext);
    const [view, setView] = useState<ViewState>('search');
    const [keyword, setKeyword] = useState('');
    const [loading, setLoading] = useState(false);
    const [results, setResults] = useState<JMComicInfo[]>([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [selectedComic, setSelectedComic] = useState<JMComicInfo | null>(null);
    const [chapters, setChapters] = useState<JMChapter[]>([]);
    const [pages, setPages] = useState<JMPage[]>([]);
    const [currentChapter, setCurrentChapter] = useState<JMChapter | null>(null);
    const [readerMode, setReaderMode] = useState<'scroll' | 'page'>('scroll');
    const [sortMode, setSortMode] = useState<string>('mr'); // Default: newest
    const [favorites, setFavorites] = useState<JMComicInfo[]>([]);
    const [showFavorites, setShowFavorites] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [dlProgress, setDlProgress] = useState(0);
    const [recommendations, setRecommendations] = useState<JMComicInfo[]>([]);

    const fetchRandomRecommendations = async () => {
        setLoading(true);
        const randomComics: JMComicInfo[] = [];
        const attempts = [];
        
        for (let i = 0; i < 15; i++) {
            const id = Math.floor(Math.random() * 114514) + 1;
            attempts.push(jmService.getDetail(id.toString()).then(data => data.comic).catch(() => null));
        }
        
        const results = await Promise.all(attempts);
        const successful = results.filter((c): c is JMComicInfo => !!c);
        setRecommendations(successful.slice(0, 6));
        setLoading(false);
    };

    // Fetch recommendations on load
    useEffect(() => {
        fetchRandomRecommendations();
    }, []);

    // Load favorites
    useEffect(() => {
        const saved = localStorage.getItem('azu_jm_favorites');
        if (saved) setFavorites(JSON.parse(saved));
    }, []);

    const toggleFavorite = (comic: JMComicInfo) => {
        const isFav = favorites.some(f => f.id === comic.id);
        let updated: JMComicInfo[];
        if (isFav) {
            updated = favorites.filter(f => f.id !== comic.id);
            showToast("已取消收藏");
        } else {
            updated = [...favorites, comic];
            showToast("已添加收藏");
        }
        setFavorites(updated);
        localStorage.setItem('azu_jm_favorites', JSON.stringify(updated));
    };

    const isThemeLight = isColorLight(settings.themeColor);
    const dynamicButtonTextColor = isThemeLight ? 'text-slate-900' : 'text-white';
    
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) {
            setView('search');
            setResults([]);
            setSelectedComic(null);
            setChapters([]);
            setPages([]);
            setCurrentChapter(null);
        }
    }, [isOpen]);

    const handleQuickView = async (id: string) => {
        setLoading(true);
        try {
            const data = await jmService.getDetail(id);
            setSelectedComic(data.comic);
            setChapters(data.chapters);
            setView('detail');
            showToast(`已直接定位到车号: JM${id}`);
        } catch (e) {
            showToast("车号定位失败，可能该号不存在");
            // Fallback to normal search
            handleSearch(true, true);
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = async (isNewSearch: boolean = true, skipQuick: boolean = false, forceSort?: string) => {
        if (!keyword.trim()) {
            fetchRandomRecommendations();
            return;
        }

        // --- Quick View (jmv style) ---
        const idMatch = keyword.match(/\d+/g);
        if (idMatch && isNewSearch && !skipQuick) {
            const extractedId = idMatch.join('');
            if (/^\d+$/.test(keyword) && keyword.length >= 5) {
                handleQuickView(extractedId);
                return;
            }
        }
        
        const targetPage = isNewSearch ? 1 : page + 1;
        setLoading(true);
        if (isNewSearch) {
            setResults([]);
            setPage(1);
        }

        try {
            const data = await jmService.search(keyword, targetPage, forceSort || sortMode);
            let processedResults = data.results;
            if ((forceSort || sortMode) === 'random') {
                processedResults = [...processedResults].sort(() => Math.random() - 0.5);
            }
            if (isNewSearch) {
                setResults(processedResults);
            } else {
                setResults(prev => [...prev, ...processedResults]);
            }
            setHasMore(data.hasMore);
            setPage(data.page);
            
            if (isNewSearch && data.results.length === 0) showToast("未找到相关本子");
        } catch (e) {
            showToast("搜索失败，请检查网络或API");
        } finally {
            setLoading(false);
        }
    };

    const handleSelectComic = async (comic: JMComicInfo) => {
        setLoading(true);
        setSelectedComic(comic);
        try {
            const { chapters: chapterList } = await jmService.getDetail(comic.id);
            setChapters(chapterList);
            setView('detail');
        } catch (e) {
            showToast("加载详情失败");
        } finally {
            setLoading(false);
        }
    };

    const handleReadChapter = async (chapter: JMChapter) => {
        setLoading(true);
        setCurrentChapter(chapter);
        setPages([]); // Clear old pages
        try {
            const pageList = await jmService.getPages(chapter.id);
            setPages(pageList);
            setView('reader');
            if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
        } catch (e) {
            showToast("加载章节页面失败");
        } finally {
            setLoading(false);
        }
    };

    const handleNextChapter = () => {
        if (!currentChapter || chapters.length === 0) return;
        const index = chapters.findIndex(c => c.id === currentChapter.id);
        if (index > 0) { // Chapters are reversed in list (newest first usually)
            handleReadChapter(chapters[index - 1]);
        } else {
            showToast("已经是最新一章了");
        }
    };

    const handlePrevChapter = () => {
        if (!currentChapter || chapters.length === 0) return;
        const index = chapters.findIndex(c => c.id === currentChapter.id);
        if (index < chapters.length - 1) {
            handleReadChapter(chapters[index + 1]);
        } else {
            showToast("已经是第一章了");
        }
    };

    const handleDownload = async (comic: JMComicInfo, targetChapter?: JMChapter) => {
        if (chapters.length === 0 && !targetChapter) {
            showToast("没有任何章节可供下载");
            return;
        }

        setDownloading(true);
        setDlProgress(0);
        const taskName = targetChapter ? `章节《${targetChapter.title}》` : `全本《${comic.title}》`;
        showToast(`已开始打包${taskName}，请不要关闭弹窗`);

        try {
            const zip = new JSZip();
            const safeComicTitle = comic.title.replace(/[\\/:*?"<>|]/g, "_");
            const comicFolder = zip.folder(safeComicTitle);
            
            // Use chapters as they are (assuming backend already sorted them chronologically)
            const chaptersToDownload = targetChapter ? [targetChapter] : chapters;
            
            let totalPagesCount = 0;
            // Pre-fetch pages metadata to build zip structure and count total progress
            const chaptersWithPages: { chapter: JMChapter, pages: JMPage[] }[] = [];
            
            for (const ch of chaptersToDownload) {
                const pgs = await jmService.getPages(ch.id);
                chaptersWithPages.push({ chapter: ch, pages: pgs });
                totalPagesCount += pgs.length;
            }

            let processedPages = 0;
            for (let i = 0; i < chaptersWithPages.length; i++) {
                const { chapter, pages: chapterPages } = chaptersWithPages[i];
                // Name chapters folder with index for correct sorting in zip
                const folderName = targetChapter 
                    ? chapter.title.replace(/[\\/:*?"<>|]/g, "_")
                    : `${(i + 1).toString().padStart(3, '0')}_${chapter.title.replace(/[\\/:*?"<>|]/g, "_")}`;
                
                const chapterFolder = comicFolder?.folder(folderName);
                
                for (let j = 0; j < chapterPages.length; j++) {
                    const page = chapterPages[j];
                    try {
                        // Apply descrambling during download (crucial!)
                        const actualUrl = new URLSearchParams(page.url.split('?')[1]).get('url') || page.url;
                        const imageName = actualUrl.split('/').pop()?.split('.')[0] || '';
                        const scrambleNum = getScrambleNum(comic.id, imageName, page.scrambleId);
                        const blob = await descrambleImage(page.url, scrambleNum);
                        chapterFolder?.file(`${j.toString().padStart(3, '0')}.jpg`, blob);
                    } catch (err) {
                        console.warn(`[Skip] Failed page ${j} in ${chapter.title}:`, err);
                    }
                    processedPages++;
                    setDlProgress(Math.floor((processedPages / totalPagesCount) * 100));
                }
            }

            const downloadTitle = targetChapter ? `${comic.title}_${targetChapter.title}` : comic.title;
            const content = await zip.generateAsync({ type: "blob" });
            const url = window.URL.createObjectURL(content);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${downloadTitle.replace(/[\\/:*?"<>|]/g, "_")}.zip`;
            link.click();
            window.URL.revokeObjectURL(url);
            showToast("下载完成！");
        } catch (e) {
            console.error(e);
            showToast("下载过程中出错");
        } finally {
            setDownloading(false);
            setDlProgress(0);
        }
    };

    if (!isOpen) return null;

    const renderSearch = () => (
        <div className="flex flex-col h-auto space-y-6">
            <div className="flex flex-col gap-3">
                <div className="flex gap-3">
                    <div className="relative flex-1 group">
                        <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-500 group-focus-within:text-[var(--theme-color)] transition-colors" />
                        <input
                            type="text"
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            placeholder="想看点什么？搜索漫画、作者、或输入车号..."
                            className="w-full pl-12 pr-4 py-4 bg-slate-800/50 border border-slate-700 rounded-2xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[var(--theme-color)]/30 transition-all font-sans"
                        />
                    </div>
                    <button
                        onClick={() => handleSearch()}
                        disabled={loading}
                        className={`px-8 py-4 bg-[var(--theme-color)] hover:brightness-110 active:scale-95 disabled:opacity-50 ${dynamicButtonTextColor} font-bold rounded-2xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[var(--theme-color)]/20`}
                    >
                        {loading ? <LoaderIcon className="animate-spin h-5 w-5" /> : <><SparklesIcon className="h-5 w-5" /><span>发现</span></>}
                    </button>
                </div>
                
                {/* jmv style ID detection */}
                {keyword.match(/\d+/) && !/^\d+$/.test(keyword) && (
                    <motion.div 
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex items-center gap-2 px-4 py-2 bg-slate-800/80 rounded-xl border border-slate-700/50 animate-pulse-slow"
                    >
                        <span className="text-xs text-slate-400 font-sans">检测到车号: <span className="text-[var(--theme-color)] font-bold">{keyword.match(/\d+/g)?.join('')}</span></span>
                        <button 
                            onClick={() => handleQuickView(keyword.match(/\d+/g)?.join('') || '')}
                            className="ml-auto text-xs px-3 py-1 bg-[var(--theme-color)]/20 text-[var(--theme-color)] hover:bg-[var(--theme-color)]/30 rounded-lg transition-colors font-bold"
                        >
                            快速直达 (jmv)
                        </button>
                    </motion.div>
                )}

                <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <span className="text-slate-500 text-xs font-bold uppercase">排序方式</span>
                    <div className="flex gap-2">
                        {[
                            { value: 'mr', label: '最新回归' },
                            { value: 'mv', label: '最多点击' },
                            { value: 'mp', label: '最多图片' },
                            { value: 'tr', label: '本月最火' },
                            { value: 'random', label: '随机排列' }
                        ].map(sortOption => (
                            <button
                                key={sortOption.value}
                                onClick={() => {
                                    setSortMode(sortOption.value);
                                    if (keyword.trim()) {
                                        // Slight delay to allow state update before search
                                        handleSearch(true, false, sortOption.value);
                                    }
                                }}
                                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                                    sortMode === sortOption.value
                                        ? 'bg-[var(--theme-color)]/20 text-[var(--theme-color)] border border-[var(--theme-color)]/30'
                                        : 'bg-slate-800/50 text-slate-400 border border-transparent hover:bg-slate-800'
                                }`}
                            >
                                {sortOption.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {results.length > 0 && (
                <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 animate-fade-in">
                        {results.map((comic) => (
                            <motion.div
                                key={comic.id}
                                layoutId={comic.id}
                                onClick={() => handleSelectComic(comic)}
                                className="group relative cursor-pointer"
                                whileHover={{ y: -5 }}
                            >
                                <div className="aspect-[3/4] rounded-2xl overflow-hidden border-2 border-slate-800 group-hover:border-[var(--theme-color)]/50 transition-colors shadow-lg bg-slate-800">
                                    <img 
                                        src={comic.cover} 
                                        alt={comic.title} 
                                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" 
                                        referrerPolicy="no-referrer"
                                        loading="lazy"
                                    />
                                    <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 via-black/40 to-transparent">
                                        <h3 className="text-white text-sm font-bold line-clamp-1">{comic.title}</h3>
                                        <div className="flex items-center justify-between mt-1">
                                            <p className="text-slate-400 text-[10px] truncate max-w-[60%]">{comic.author}</p>
                                            {comic.views && <span className="text-slate-500 text-[9px] font-mono">{comic.views}</span>}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                
                    {hasMore && !loading && (
                        <div className="mt-8 flex justify-center pb-8">
                            <button 
                                onClick={() => handleSearch(false)}
                                className="px-8 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 transition-colors active:scale-95 flex items-center gap-2"
                            >
                                <RefreshIcon className="h-4 w-4" />
                                <span>加载更多</span>
                            </button>
                        </div>
                    )}
                </div>
            )}
            
            {loading && (
                <div className="mt-8 flex items-center justify-center py-8">
                    <Loader />
                </div>
            )}
        </div>
    );

    const renderDetail = () => {
        if (!selectedComic) return null;
        return (
            <div className="flex flex-col h-full animate-fade-in">
                <button 
                    onClick={() => setView('search')}
                    className="self-start flex items-center gap-2 text-slate-400 hover:text-white transition-colors mb-6 group"
                >
                    <ChevronLeftIcon className="group-hover:-translate-x-1 transition-transform" />
                    <span>返回结果</span>
                </button>

                <div className="flex flex-col sm:flex-row gap-8 mb-8">
                    <motion.div 
                        layoutId={selectedComic.id}
                        className="w-full sm:w-64 flex-shrink-0"
                    >
                        <img 
                            src={selectedComic.cover} 
                            alt={selectedComic.title} 
                            className="w-full rounded-2xl shadow-2xl border border-slate-700" 
                            referrerPolicy="no-referrer"
                        />
                    </motion.div>
                    <div className="flex-1 space-y-4">
                        <div className="flex items-center justify-between">
                            <h2 className="text-3xl font-bold text-white">{selectedComic.title}</h2>
                            <button 
                                onClick={() => toggleFavorite(selectedComic)}
                                className={`p-3 rounded-xl border transition-all ${
                                    favorites.some(f => f.id === selectedComic.id)
                                        ? 'bg-red-500/10 border-red-500/50 text-red-500'
                                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                                }`}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill={favorites.some(f => f.id === selectedComic.id) ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                                </svg>
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs font-sans">
                            <div className="flex items-center gap-1.5 text-slate-400">
                                <span className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">作者</span>
                                <span className="text-slate-200">{selectedComic.author}</span>
                            </div>
                            {selectedComic.views && (
                                <div className="flex items-center gap-1.5 text-slate-400">
                                    <span className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">观看</span>
                                    <span className="text-slate-200">{selectedComic.views}</span>
                                </div>
                            )}
                            {selectedComic.likes && (
                                <div className="flex items-center gap-1.5 text-slate-400">
                                    <span className="px-1.5 py-0.5 bg-slate-800 rounded border border-slate-700">点赞</span>
                                    <span className="text-slate-200">{selectedComic.likes}</span>
                                </div>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {selectedComic.tags.map((tag, idx) => (
                                <span key={`${tag}-${idx}`} className="px-3 py-1 bg-slate-800 text-slate-300 rounded-lg text-sm border border-slate-700">{tag}</span>
                            ))}
                        </div>
                        <p className="text-slate-300 leading-relaxed font-sans">{selectedComic.description}</p>
                        <div className="flex gap-3">
                            <button 
                                onClick={() => chapters.length > 0 && handleReadChapter(chapters[0])}
                                className={`px-6 py-3 bg-[var(--theme-color)] ${dynamicButtonTextColor} font-bold rounded-xl hover:brightness-110 active:scale-95 transition-all flex items-center gap-2`}
                            >
                                <BookOpenIcon className="h-5 w-5" />
                                <span>立即阅读</span>
                            </button>
                            <button 
                                onClick={() => handleDownload(selectedComic)}
                                disabled={downloading}
                                className="px-6 py-3 bg-slate-800 text-white font-bold rounded-xl border border-slate-700 hover:bg-slate-700 transition-all flex items-center gap-2 disabled:opacity-50"
                            >
                                {downloading ? <LoaderIcon className="animate-spin h-5 w-5" /> : <DownloadIcon className="h-5 w-5" />}
                                <span>{downloading ? `打包中 ${dlProgress}%` : '全本打包'}</span>
                            </button>
                        </div>
                    </div>
                </div>

                <div className="border-t border-slate-800 pt-6">
                    <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
                        <ArrowUpRightIcon />
                        <span>章节列表</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {chapters.map((chapter) => (
                            <div key={chapter.id} className="relative group">
                                <button
                                    onClick={() => handleReadChapter(chapter)}
                                    className="w-full p-4 bg-slate-800/50 hover:bg-slate-800 border border-slate-700 hover:border-[var(--theme-color)]/50 rounded-xl transition-all text-left flex items-center justify-between"
                                >
                                    <span className="text-slate-200 font-medium truncate pr-8">{chapter.title}</span>
                                    <ChevronRightIcon className="h-4 w-4 text-slate-500 group-hover:text-[var(--theme-color)]" />
                                </button>
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (selectedComic) handleDownload(selectedComic, chapter);
                                    }}
                                    disabled={downloading}
                                    title="下载此章节"
                                    className="absolute right-10 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-[var(--theme-color)] transition-colors opacity-0 group-hover:opacity-100 disabled:opacity-0"
                                >
                                    <DownloadIcon className="h-4 w-4" />
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    };

    const renderReader = () => {
        if (!currentChapter) return null;
        return (
            <div className="fixed inset-0 z-[110] bg-black flex flex-col h-full animate-fade-in overflow-hidden">
                {/* Top Controls */}
                <div className="absolute top-0 inset-x-0 p-4 bg-slate-900/80 backdrop-blur-md border-b border-white/5 flex items-center justify-between z-20">
                    <div className="flex items-center gap-4">
                        <button 
                            onClick={() => setView('detail')}
                            className="p-2 bg-slate-800 rounded-full text-white hover:bg-[var(--theme-color)] transition-colors"
                        >
                            <ChevronLeftIcon />
                        </button>
                        <div>
                            <h3 className="text-sm font-bold text-white truncate max-w-[150px] sm:max-w-xs">{selectedComic?.title}</h3>
                            <p className="text-[10px] text-slate-400">{currentChapter.title}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button 
                            onClick={() => setReaderMode(m => m === 'scroll' ? 'page' : 'scroll')}
                            className="px-3 py-1.5 bg-slate-800 rounded-lg text-xs text-slate-300 font-bold"
                        >
                            切换至{readerMode === 'scroll' ? '翻页' : '卷轴'}
                        </button>
                    </div>
                </div>

                {/* Reader Stage */}
                <div 
                    ref={scrollContainerRef}
                    className="flex-1 overflow-y-auto flex flex-col items-center bg-[#0a0a0a] pt-20 custom-scrollbar"
                >
                    {pages.length > 0 ? (
                        pages.map((page, idx) => {
                            // correctly extract it from the proxy param
                            const actualUrl = new URLSearchParams(page.url.split('?')[1]).get('url') || page.url;
                            const imageName = actualUrl.split('/').pop()?.split('.')[0] || '';
                            return (
                                <div key={idx} className="w-full max-w-2xl bg-black mb-px">
                                    <DescrambledImage 
                                        src={page.url} 
                                        scrambleNum={selectedComic ? getScrambleNum(selectedComic.id, imageName, page.scrambleId) : 10} 
                                    />
                                </div>
                            );
                        })
                    ) : (
                        <div className="h-full flex items-center justify-center text-slate-600">正在拼命加载中...</div>
                    )}
                    
                    {/* Foot controls */}
                    <div className="p-12 w-full flex flex-col items-center gap-6 pb-24">
                        <p className="text-slate-500 text-sm">已经到底啦</p>
                        <div className="flex gap-4">
                            <button 
                                onClick={handlePrevChapter}
                                className="px-8 py-3 bg-slate-800 rounded-xl text-white font-bold hover:bg-slate-700 transition-colors active:scale-95"
                            >
                                上一章
                            </button>
                            <button 
                                onClick={handleNextChapter}
                                className="px-8 py-3 bg-[var(--theme-color)] rounded-xl text-white font-bold hover:brightness-110 transition-colors active:scale-95"
                            >
                                下一章
                            </button>
                        </div>
                        <button 
                            onClick={() => setView('detail')}
                            className="text-slate-500 hover:text-white transition-colors text-sm underline"
                        >
                            返回目录
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="absolute inset-0 z-[100] flex items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md">
                    <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="w-full h-full sm:h-auto sm:max-w-4xl sm:max-h-[90vh] flex items-center justify-center"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 20 }}
                            className="bg-slate-900 sm:border sm:border-slate-700 sm:rounded-3xl w-full h-full sm:h-auto overflow-hidden flex flex-col shadow-2xl"
                        >
                        {/* Modal Header */}
                        <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-900/50 backdrop-blur-md sticky top-0 z-10">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-[var(--theme-color)]/10 rounded-xl">
                                    <BookOpenIcon className="text-[var(--theme-color)] h-6 w-6" />
                                </div>
                                <div>
                                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                        Azu JM
                                        <span className="text-[10px] px-1.5 py-0.5 bg-red-500/20 text-red-500 border border-red-500/30 rounded uppercase font-bold">NSFW</span>
                                    </h2>
                                    <p className="text-[10px] text-slate-500 uppercase tracking-widest leading-none mt-1 font-mono">Archive & Discovery Engine</p>
                                </div>
                            </div>
                            <button 
                                onClick={onClose} 
                                className="p-2 hover:bg-slate-800 rounded-full transition-all text-slate-400 group"
                            >
                                <XIcon className="h-6 w-6 group-hover:rotate-90 transition-transform" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="flex-1 overflow-y-auto p-5 sm:p-8 custom-scrollbar">
                            {view === 'search' && (
                                <>
                                    {renderSearch()}
                                    
                                    {/* Main Results Container Area */}
                                    <div className="flex-1">
                                         {keyword === "" && (
                                            <>
                                                {/* Recommendations */}
                                                <div className="mb-8 mt-8">
                                                    <h3 className="text-slate-500 text-xs font-bold uppercase tracking-widest mb-4">本月随机推荐</h3>
                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                                        {recommendations.map(comic => (
                                                            <div 
                                                                key={comic.id}
                                                                onClick={() => handleSelectComic(comic)}
                                                                className="relative aspect-[3/4] rounded-lg overflow-hidden border border-slate-800 cursor-pointer group"
                                                            >
                                                                <img src={comic.cover} className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-all" referrerPolicy="no-referrer" />
                                                                <div className="absolute inset-x-0 bottom-0 p-2 bg-black/60 backdrop-blur-sm">
                                                                    <p className="text-[10px] text-white font-bold truncate">{comic.title}</p>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Favorites Button */}
                                                <button 
                                                    onClick={() => setShowFavorites(!showFavorites)}
                                                    className="w-full mb-6 p-4 bg-slate-800/50 hover:bg-slate-800 border border-slate-700/50 hover:border-[var(--theme-color)]/30 rounded-2xl flex items-center justify-between transition-all group"
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <div className="p-2 bg-[var(--theme-color)]/10 rounded-lg">
                                                            <StarIcon className="h-5 w-5 text-[var(--theme-color)]" />
                                                        </div>
                                                        <span className="text-white font-bold">我的收藏</span>
                                                        <span className="text-xs bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full">{favorites.length}</span>
                                                    </div>
                                                    <ChevronRightIcon className={`h-5 w-5 text-slate-500 transition-transform ${showFavorites ? 'rotate-90' : ''}`} />
                                                </button>

                                                {/* Collapsible Favorites Grid */}
                                                {showFavorites && favorites.length > 0 && (
                                                    <div className="mb-8 animate-in fade-in slide-in-from-top-4">
                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                                            {favorites.map(comic => (
                                                                <div 
                                                                    key={comic.id}
                                                                    onClick={() => handleSelectComic(comic)}
                                                                    className="relative aspect-[3/4] rounded-lg overflow-hidden border border-slate-800 cursor-pointer group"
                                                                >
                                                                    <img src={comic.cover} className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-all" referrerPolicy="no-referrer" />
                                                                    <div className="absolute inset-x-0 bottom-0 p-2 bg-black/60 backdrop-blur-sm">
                                                                        <p className="text-[10px] text-white font-bold truncate">{comic.title}</p>
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </>
                            )}
                            {view === 'detail' && renderDetail()}
                        </div>

                        {view === 'reader' && renderReader()}

                            {/* Footer (Search result count or info) */}
                            {view === 'search' && results.length > 0 && (
                                <div className="p-4 bg-black/20 border-t border-slate-800/50 text-[10px] text-slate-600 text-center uppercase tracking-widest font-mono">
                                    发现 {results.length} 个本地存档记录
                                </div>
                            )}
                        </motion.div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default JMModal;
