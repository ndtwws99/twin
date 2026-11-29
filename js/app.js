// =========================================================================
// 1. TRẠNG THÁI ỨNG DỤNG (STATE)
// =========================================================================
let posts = [];
let searchQuery = '';
let isGlobalMuted = true;
let globalPlaybackRate = 1.0;
let showCaptions = true;

let activePostIndex = 0;
let activeStoryElapsedMs = 0;
let isStoryPaused = false;
let activeCommentPostId = null;

let selectedGradientCss = GRADIENT_PRESETS[0].css;
let unifiedMediaType = 'none';
let unifiedMediaUrl = '';
let detectedNewVideoOrientation = 'landscape';

function loadPosts() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                posts = parsed;
                return;
            }
        }
    } catch (err) {
        console.warn('Không thể đọc dữ liệu đã lưu:', err);
    }
    posts = JSON.parse(JSON.stringify(INITIAL_POSTS));
}

function savePosts() {
    try {
        const serializable = posts.filter(p => !(p.videoUrl && p.videoUrl.startsWith('blob:')));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch (err) {
        console.warn('Không thể lưu dữ liệu vào bộ nhớ:', err);
    }
}

// =========================================================================
// 2. RENDER DANH SÁCH DỌC TIKTOK TRÀN VIỀN 100% & TÍNH KHUNG ĐEN DYNAMIC
// =========================================================================
function getFilteredPosts() {
    return posts.filter(post => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
            post.caption.toLowerCase().includes(q) ||
            post.author.toLowerCase().includes(q) ||
            post.displayName.toLowerCase().includes(q) ||
            (post.hashtags || '').toLowerCase().includes(q)
        );
    });
}

function applyDynamicStageSizing() {
    const viewport = document.getElementById('stage-viewport');
    if (!viewport) return;
    const stageW = viewport.clientWidth;
    const stageH = viewport.clientHeight;
    if (!stageW || !stageH) return;

    document.querySelectorAll('.dynamic-media-frame').forEach(frame => {
        const postType = frame.dataset.type || 'video';
        if (postType === 'video') {
            frame.style.width = '100%';
            frame.style.height = '100%';
        } else {
            const targetWidth = Math.min(stageW, Math.round(stageH * (9 / 16)));
            frame.style.width = `${targetWidth}px`;
            frame.style.height = `${stageH}px`;
        }
    });
}

function initStageResizeObserver() {
    const viewport = document.getElementById('stage-viewport');
    if (!viewport || typeof ResizeObserver === 'undefined') {
        window.addEventListener('resize', applyDynamicStageSizing);
        return;
    }
    const observer = new ResizeObserver(() => {
        applyDynamicStageSizing();
    });
    observer.observe(viewport);
}

function renderTikTokFeed() {
    const feedEl = document.getElementById('tiktok-feed');
    const emptyEl = document.getElementById('empty-state');
    const filtered = getFilteredPosts();

    if (!filtered.length) {
        feedEl.innerHTML = '';
        emptyEl.classList.remove('hidden');
        emptyEl.classList.add('flex');
        return;
    }

    emptyEl.classList.add('hidden');
    emptyEl.classList.remove('flex');

    feedEl.innerHTML = filtered.map((post, idx) => {
        const isVideo = post.type === 'video';
        const orientation = isVideo ? (post.orientation || 'landscape') : 'portrait';
        const commentCount = (post.comments || []).length;
        const savesCount = typeof post.saves === 'number' ? post.saves : (post.saved ? 1 : 0);
        const sharesCount = typeof post.shares === 'number' ? post.shares : 0;

        const mediaHtml = isVideo
            ? `
                <video
                    id="video-el-${post.id}"
                    src="${escapeHTML(post.videoUrl)}"
                    class="w-full h-full object-contain bg-[#181818] cursor-pointer"
                    loop
                    playsinline
                    ${isGlobalMuted ? 'muted' : ''}
                    onclick="toggleVideoPlayback('${post.id}')"
                    onloadedmetadata="handleVideoLoaded(this, '${post.id}', ${idx})"
                    ontimeupdate="handleVideoTimeUpdate(this, ${idx})"
                    onplay="syncPlayPauseIcon(${idx}, true)"
                    onpause="syncPlayPauseIcon(${idx}, false)"
                ></video>
              `
            : `
                <div onclick="toggleStoryPause()" class="w-full h-full relative flex flex-col justify-between p-6 sm:p-8 text-white cursor-pointer story-animate" style="background: ${escapeHTML(post.bgGradient || GRADIENT_PRESETS[0].css)};">
                    ${post.imageUrl ? `<img src="${escapeHTML(post.imageUrl)}" alt="" class="absolute inset-0 w-full h-full object-cover z-0">` : ''}
                    ${post.imageUrl ? `<div class="absolute inset-0 bg-gradient-to-b from-black/30 via-black/35 to-black/75 z-0"></div>` : ''}

                    <div class="relative z-10 h-6"></div>

                    <div class="relative z-10 my-auto px-2 text-center">
                        <p class="font-display font-bold text-xl sm:text-2xl leading-relaxed text-shadow-crisp">
                            ${escapeHTML(post.caption)}
                        </p>
                    </div>

                    <div class="relative z-10 h-28"></div>
                </div>
              `;

        return `
            <article data-index="${idx}" data-post-id="${post.id}" class="tiktok-snap-item relative w-full h-full bg-[#181818] flex items-center justify-center overflow-hidden">
                <div id="media-frame-${post.id}" data-type="${post.type}" data-orientation="${orientation}" class="dynamic-media-frame relative h-full flex items-center justify-center overflow-hidden bg-[#181818] pb-14 md:pb-0">
                    ${mediaHtml}
                </div>

                <!-- Lớp phủ góc dưới trái -->
                <div class="pointer-events-none absolute inset-x-0 bottom-[106px] md:bottom-[52px] bg-gradient-to-t from-black/75 via-black/25 to-transparent pt-16 pb-3 px-4 md:px-5 pr-20 z-10">
                    <div class="max-w-lg pointer-events-auto">
                        <div class="flex items-center gap-2.5 mb-2">
                            <img src="${escapeHTML(post.avatar)}" alt="${escapeHTML(post.displayName)}" class="w-8 h-8 rounded-full object-cover border border-white/30 shrink-0">
                            <span class="font-semibold text-sm text-white text-shadow-crisp truncate max-w-[160px]">${escapeHTML(post.displayName)}</span>
                            <button onclick="toggleFollow('${post.id}')" class="px-3.5 py-1 rounded-full text-xs font-bold transition-all active:scale-95 ${post.followed ? 'bg-white/20 text-white hover:bg-white/30 backdrop-blur-sm' : 'bg-[#FE2C55] hover:bg-[#E60023] text-white shadow-sm'}">
                                ${post.followed ? 'Đang theo dõi' : 'Follow'}
                            </button>
                        </div>
                        <div class="caption-block ${showCaptions ? '' : 'hidden'} space-y-1.5">
                            ${isVideo
                                ? `<p class="text-xs sm:text-sm text-white/95 leading-snug line-clamp-2 text-shadow-crisp">${escapeHTML(post.caption)}</p>`
                                : `<span class="inline-block text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/15 text-white/90 backdrop-blur-md">Tin nhanh 30s • Tự chuyển bài</span>`
                            }
                            ${post.hashtags ? `<p class="text-[11px] font-medium text-white/70 text-shadow-crisp truncate">${escapeHTML(post.hashtags)}</p>` : ''}
                        </div>
                    </div>
                </div>

                <!-- Cột tương tác góc dưới phải -->
                <div class="absolute right-3 md:right-5 bottom-[114px] md:bottom-[64px] z-20 flex flex-col items-center gap-4 text-white">
                    <button onclick="toggleLike('${post.id}')" class="flex flex-col items-center gap-1 group active:scale-90 transition-transform">
                        <i data-lucide="heart" class="w-7 h-7 ${post.liked ? 'text-[#FE2C55] fill-[#FE2C55]' : 'text-white fill-white/95'} icon-shadow-crisp"></i>
                        <span class="text-[11px] font-bold text-shadow-crisp">${formatCount(post.likes)}</span>
                    </button>

                    <button onclick="openCommentDrawer('${post.id}')" class="flex flex-col items-center gap-1 active:scale-90 transition-transform">
                        <i data-lucide="message-circle" class="w-7 h-7 text-white fill-white/95 icon-shadow-crisp"></i>
                        <span class="text-[11px] font-bold text-shadow-crisp">${formatCount(commentCount)}</span>
                    </button>

                    <button onclick="toggleSave('${post.id}')" class="flex flex-col items-center gap-1 active:scale-90 transition-transform">
                        <i data-lucide="bookmark" class="w-7 h-7 ${post.saved ? 'text-amber-400 fill-amber-400' : 'text-white fill-white/95'} icon-shadow-crisp"></i>
                        <span class="text-[11px] font-bold text-shadow-crisp">${formatCount(savesCount)}</span>
                    </button>

                    <button onclick="sharePost('${post.id}')" class="flex flex-col items-center gap-1 active:scale-90 transition-transform">
                        <i data-lucide="forward" class="w-7 h-7 text-white fill-white/95 icon-shadow-crisp"></i>
                        <span class="text-[11px] font-bold text-shadow-crisp">${formatCount(sharesCount)}</span>
                    </button>
                </div>

                <!-- Thanh tiến trình & điều khiển đáy -->
                <div class="absolute inset-x-0 bottom-14 md:bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3.5 md:px-5 pt-2 pb-2.5">
                    <div onclick="${isVideo ? `seekVideo(event, '${post.id}', ${idx})` : 'toggleStoryPause()'}" class="player-progress-wrap w-full py-1.5 cursor-pointer">
                        <div class="player-progress-track w-full h-[3px] bg-white/30 rounded-full overflow-hidden transition-all">
                            <div id="player-progress-${idx}" class="h-full bg-[#FE2C55] rounded-full transition-[width] duration-100 ease-linear" style="width: 0%;"></div>
                        </div>
                    </div>

                    <div class="flex items-center justify-between text-white mt-0.5">
                        <div class="flex items-center gap-3">
                            <button onclick="${isVideo ? `toggleVideoPlayback('${post.id}')` : 'toggleStoryPause()'}" title="Phát / Tạm dừng" class="p-1 hover:text-white/80 active:scale-90 transition-transform">
                                <span id="play-pause-icon-${idx}" class="flex items-center justify-center">
                                    <i data-lucide="pause" class="w-4 h-4 fill-white"></i>
                                </span>
                            </button>
                            <span id="player-time-${idx}" class="text-xs font-medium tabular-nums tracking-tight text-white/90">
                                ${isVideo ? '00:00 / 00:00' : '00:00 / 00:30'}
                            </span>
                        </div>

                        <div class="flex items-center gap-3.5 text-white/90">
                            ${isVideo ? `
                                <button onclick="cyclePlaybackRate()" title="Tốc độ phát" class="rate-badge text-xs font-bold hover:text-white px-1 py-0.5 rounded transition-colors">
                                    ${Number.isInteger(globalPlaybackRate) ? `${globalPlaybackRate}.0x` : `${globalPlaybackRate}x`}
                                </button>
                            ` : `
                                <span class="text-[11px] font-semibold text-white/75">30s</span>
                            `}

                            <button onclick="toggleCaptions()" title="Bật / Tắt mô tả (CC)" class="cc-btn px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none transition-colors ${showCaptions ? 'border-white/80 text-white' : 'border-white/30 text-white/40'}">
                                CC
                            </button>

                            ${isVideo ? `
                                <button onclick="toggleGlobalMute()" title="Bật / Tắt âm thanh" class="p-1 hover:text-white active:scale-90 transition-transform">
                                    <i data-lucide="${isGlobalMuted ? 'volume-x' : 'volume-2'}" class="w-4 h-4"></i>
                                </button>
                            ` : ''}

                            <button onclick="sharePost('${post.id}')" title="Tùy chọn khác" class="p-1 hover:text-white active:scale-90 transition-transform">
                                <i data-lucide="more-horizontal" class="w-4 h-4"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    activePostIndex = 0;
    activeStoryElapsedMs = 0;
    isStoryPaused = false;
    feedEl.scrollTop = 0;

    lucide.createIcons();
    applyDynamicStageSizing();
    setupFeedScrollListener();
    activatePostAtIndex(0);
}

// =========================================================================
// 3. ĐIỀU KHIỂN TRÌNH PHÁT VIDEO & TIN 30S
// =========================================================================
function formatMediaTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) return '00:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function handleVideoLoaded(videoEl, postId, idx) {
    if (!videoEl.videoWidth || !videoEl.videoHeight) return;
    const orientation = videoEl.videoWidth > videoEl.videoHeight ? 'landscape' : 'portrait';
    const post = posts.find(p => p.id === postId);
    if (post) post.orientation = orientation;
    videoEl.playbackRate = globalPlaybackRate;

    const timeEl = document.getElementById(`player-time-${idx}`);
    if (timeEl) {
        timeEl.textContent = `${formatMediaTime(videoEl.currentTime)} / ${formatMediaTime(videoEl.duration)}`;
    }
}

function handleVideoTimeUpdate(videoEl, idx) {
    if (!videoEl.duration) return;
    const pct = Math.min(100, (videoEl.currentTime / videoEl.duration) * 100);
    const bar = document.getElementById(`player-progress-${idx}`);
    const timeEl = document.getElementById(`player-time-${idx}`);
    if (bar) bar.style.width = `${pct}%`;
    if (timeEl) {
        timeEl.textContent = `${formatMediaTime(videoEl.currentTime)} / ${formatMediaTime(videoEl.duration)}`;
    }
}

function seekVideo(event, postId, idx) {
    const v = document.getElementById(`video-el-${postId}`);
    if (!v || !v.duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    v.currentTime = ratio * v.duration;
    handleVideoTimeUpdate(v, idx);
}

function syncPlayPauseIcon(idx, isPlaying) {
    const holder = document.getElementById(`play-pause-icon-${idx}`);
    if (!holder) return;
    holder.innerHTML = isPlaying
        ? '<i data-lucide="pause" class="w-4 h-4 fill-white"></i>'
        : '<i data-lucide="play" class="w-4 h-4 fill-white"></i>';
    lucide.createIcons();
}

function cyclePlaybackRate() {
    const currentIdx = PLAYBACK_RATES.indexOf(globalPlaybackRate);
    globalPlaybackRate = PLAYBACK_RATES[(currentIdx + 1) % PLAYBACK_RATES.length];
    document.querySelectorAll('video').forEach(v => {
        v.playbackRate = globalPlaybackRate;
    });
    const label = Number.isInteger(globalPlaybackRate) ? `${globalPlaybackRate}.0x` : `${globalPlaybackRate}x`;
    document.querySelectorAll('.rate-badge').forEach(el => {
        el.textContent = label;
    });
    showToast(`Tốc độ phát: ${label}`);
}

function toggleCaptions() {
    showCaptions = !showCaptions;
    document.querySelectorAll('.caption-block').forEach(el => {
        el.classList.toggle('hidden', !showCaptions);
    });
    document.querySelectorAll('.cc-btn').forEach(btn => {
        btn.className = `cc-btn px-1.5 py-0.5 rounded border text-[10px] font-bold leading-none transition-colors ${showCaptions ? 'border-white/80 text-white' : 'border-white/30 text-white/40'}`;
    });
    showToast(showCaptions ? 'Đã bật mô tả (CC)' : 'Đã tắt mô tả (CC)');
}

function setupFeedScrollListener() {
    const feedEl = document.getElementById('tiktok-feed');
    if (!feedEl || feedEl.dataset.bound === '1') return;
    feedEl.dataset.bound = '1';

    let scrollTimeout = null;
    feedEl.addEventListener('scroll', () => {
        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
            const itemHeight = feedEl.clientHeight;
            if (!itemHeight) return;
            const newIdx = Math.round(feedEl.scrollTop / itemHeight);
            if (newIdx !== activePostIndex) {
                activatePostAtIndex(newIdx);
            }
        }, 60);
    });

    window.addEventListener('keydown', (e) => {
        if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            scrollFeedBy(1);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            scrollFeedBy(-1);
        }
    });
}

function activatePostAtIndex(index) {
    const filtered = getFilteredPosts();
    if (!filtered.length) return;
    const clampedIndex = Math.max(0, Math.min(index, filtered.length - 1));
    activePostIndex = clampedIndex;
    activeStoryElapsedMs = 0;
    isStoryPaused = false;

    filtered.forEach((post, idx) => {
        if (post.type === 'video') {
            const v = document.getElementById(`video-el-${post.id}`);
            if (v) {
                v.muted = isGlobalMuted;
                v.playbackRate = globalPlaybackRate;
                if (idx === clampedIndex) {
                    v.play().catch(() => {});
                } else {
                    v.pause();
                }
            }
        } else {
            const bar = document.getElementById(`player-progress-${idx}`);
            const timeEl = document.getElementById(`player-time-${idx}`);
            if (bar) bar.style.width = '0%';
            if (timeEl) timeEl.textContent = '00:00 / 00:30';
            syncPlayPauseIcon(idx, idx === clampedIndex);
        }
    });
}

function scrollFeedBy(delta) {
    const feedEl = document.getElementById('tiktok-feed');
    const filtered = getFilteredPosts();
    if (!feedEl || !filtered.length) return;
    const nextIdx = (activePostIndex + delta + filtered.length) % filtered.length;
    feedEl.scrollTo({
        top: nextIdx * feedEl.clientHeight,
        behavior: 'smooth'
    });
    activatePostAtIndex(nextIdx);
}

function startStoryAutoNextLoop() {
    const tickMs = 100;
    setInterval(() => {
        const modalOpen = !document.getElementById('create-modal').classList.contains('hidden');
        const drawerOpen = !document.getElementById('comment-drawer').classList.contains('hidden');
        if (modalOpen || drawerOpen || isStoryPaused) return;

        const filtered = getFilteredPosts();
        const currentPost = filtered[activePostIndex];
        if (!currentPost || currentPost.type !== 'story') return;

        activeStoryElapsedMs += tickMs;
        const progressPct = Math.min(100, (activeStoryElapsedMs / STORY_DURATION_MS) * 100);
        const elapsedSec = Math.min(30, Math.floor(activeStoryElapsedMs / 1000));

        const bar = document.getElementById(`player-progress-${activePostIndex}`);
        const timeEl = document.getElementById(`player-time-${activePostIndex}`);
        if (bar) bar.style.width = `${progressPct}%`;
        if (timeEl) timeEl.textContent = `${formatMediaTime(elapsedSec)} / 00:30`;

        if (activeStoryElapsedMs >= STORY_DURATION_MS) {
            activeStoryElapsedMs = 0;
            if (filtered.length > 1) {
                scrollFeedBy(1);
            }
        }
    }, tickMs);
}

function toggleStoryPause() {
    isStoryPaused = !isStoryPaused;
    syncPlayPauseIcon(activePostIndex, !isStoryPaused);
    showToast(isStoryPaused ? 'Đã tạm dừng Tin 30s' : 'Tiếp tục chạy Tin 30s');
}

function toggleVideoPlayback(postId) {
    const v = document.getElementById(`video-el-${postId}`);
    if (!v) return;
    if (v.paused) {
        v.play().catch(() => {});
    } else {
        v.pause();
        showToast('Đã tạm dừng Video');
    }
}

function toggleGlobalMute() {
    isGlobalMuted = !isGlobalMuted;
    document.querySelectorAll('video').forEach(v => {
        v.muted = isGlobalMuted;
    });
    preserveScrollAndRerender();
    showToast(isGlobalMuted ? 'Đã tắt âm thanh' : 'Đã bật âm thanh');
}

// =========================================================================
// 4. TƯƠNG TÁC XÃ HỘI
// =========================================================================
function preserveScrollAndRerender() {
    const feedEl = document.getElementById('tiktok-feed');
    const savedIdx = activePostIndex;
    renderTikTokFeed();
    if (feedEl && savedIdx > 0) {
        feedEl.scrollTop = savedIdx * feedEl.clientHeight;
        activatePostAtIndex(savedIdx);
    }
}

function toggleLike(postId) {
    const post = posts.find(p => p.id === postId);
    if (!post) return;
    post.liked = !post.liked;
    post.likes += post.liked ? 1 : -1;
    savePosts();
    preserveScrollAndRerender();
}

function toggleSave(postId) {
    const post = posts.find(p => p.id === postId);
    if (!post) return;
    post.saved = !post.saved;
    post.saves = Math.max(0, (post.saves || 0) + (post.saved ? 1 : -1));
    savePosts();
    preserveScrollAndRerender();
    showToast(post.saved ? 'Đã lưu ghim vào hồ sơ Twin!' : 'Đã bỏ lưu ghim');
}

function toggleFollow(postId) {
    const post = posts.find(p => p.id === postId);
    if (!post) return;
    post.followed = !post.followed;
    savePosts();
    preserveScrollAndRerender();
    showToast(post.followed ? `Đã theo dõi @${post.author}` : `Đã bỏ theo dõi @${post.author}`);
}

function sharePost(postId) {
    const post = posts.find(p => p.id === postId);
    if (post) {
        post.shares = (post.shares || 0) + 1;
        savePosts();
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}#${postId}`;
    const tempInput = document.createElement('input');
    tempInput.value = shareUrl;
    document.body.appendChild(tempInput);
    tempInput.select();
    try {
        document.execCommand('copy');
        showToast('Đã sao chép liên kết bài đăng Twin!');
    } catch (err) {
        showToast('Liên kết bài đăng đã sẵn sàng chia sẻ!');
    }
    document.body.removeChild(tempInput);
}

function openCommentsForCurrent() {
    const filtered = getFilteredPosts();
    if (filtered[activePostIndex]) {
        openCommentDrawer(filtered[activePostIndex].id);
    }
}

function openCommentDrawer(postId) {
    activeCommentPostId = postId;
    document.getElementById('comment-drawer').classList.remove('hidden');
    renderCommentList();
}

function closeCommentDrawer() {
    activeCommentPostId = null;
    document.getElementById('comment-drawer').classList.add('hidden');
}

function renderCommentList() {
    const post = posts.find(p => p.id === activeCommentPostId);
    if (!post) return;
    const listEl = document.getElementById('comment-list');
    const titleEl = document.getElementById('comment-drawer-title');
    const comments = post.comments || [];

    titleEl.textContent = `Bình luận (${comments.length})`;
    if (!comments.length) {
        listEl.innerHTML = `<p class="text-sm text-gray-400 text-center py-10">Chưa có bình luận nào. Hãy là người đầu tiên chia sẻ cảm nghĩ!</p>`;
        return;
    }

    listEl.innerHTML = comments.map(c => `
        <div class="flex items-start gap-3">
            <div class="w-8 h-8 rounded-full bg-gray-200 text-gray-700 font-bold text-xs flex items-center justify-center shrink-0 uppercase">
                ${escapeHTML(c.author.charAt(0))}
            </div>
            <div class="flex-1 bg-gray-100 rounded-2xl px-3.5 py-2">
                <p class="text-xs font-bold text-gray-900">@${escapeHTML(c.author)}</p>
                <p class="text-sm text-gray-800 mt-0.5">${escapeHTML(c.text)}</p>
            </div>
        </div>
    `).join('');
}

function submitComment(e) {
    e.preventDefault();
    const input = document.getElementById('comment-input');
    const text = input.value.trim();
    if (!text || !activeCommentPostId) return;

    const post = posts.find(p => p.id === activeCommentPostId);
    if (!post) return;
    if (!post.comments) post.comments = [];
    post.comments.push({
        id: 'cmt-' + Date.now(),
        author: 'ban_user',
        text
    });

    input.value = '';
    savePosts();
    renderCommentList();
    preserveScrollAndRerender();
}

// =========================================================================
// 5. TÌM KIẾM & ĐẶT LẠI DÒNG THỜI GIAN
// =========================================================================
function handleSearch(val) {
    searchQuery = val;
    const desktopInput = document.getElementById('search-input');
    const mobileInput = document.getElementById('mobile-search-input');
    if (desktopInput && desktopInput.value !== val) desktopInput.value = val;
    if (mobileInput && mobileInput.value !== val) mobileInput.value = val;

    const clearBtn = document.getElementById('clear-search');
    if (clearBtn) {
        clearBtn.classList.toggle('hidden', !val.trim());
    }
    renderTikTokFeed();
}

function toggleDesktopSearchPopover(forceClose = false) {
    const popover = document.getElementById('desktop-search-popover');
    const input = document.getElementById('search-input');
    if (!popover) return;
    if (forceClose || !popover.classList.contains('hidden')) {
        popover.classList.add('hidden');
    } else {
        popover.classList.remove('hidden');
        if (input) input.focus();
    }
}

function toggleMobileSearchBar(forceClose = false) {
    const bar = document.getElementById('mobile-search-bar');
    const input = document.getElementById('mobile-search-input');
    if (!bar) return;
    if (forceClose || !bar.classList.contains('hidden')) {
        bar.classList.add('hidden');
        if (forceClose && input && input.value) {
            handleSearch('');
        }
    } else {
        bar.classList.remove('hidden');
        if (input) input.focus();
    }
}

function clearSearch() {
    const input = document.getElementById('search-input');
    input.value = '';
    handleSearch('');
    input.focus();
}

function resetFilters() {
    searchQuery = '';
    const dInput = document.getElementById('search-input');
    const mInput = document.getElementById('mobile-search-input');
    if (dInput) dInput.value = '';
    if (mInput) mInput.value = '';
    const clearBtn = document.getElementById('clear-search');
    if (clearBtn) clearBtn.classList.add('hidden');
    renderTikTokFeed();
}

// =========================================================================
// 6. MODAL TẠO BÀI ĐĂNG THỐNG NHẤT (VIDEO & TIN 30S)
// =========================================================================
function openCreateModal() {
    const modal = document.getElementById('create-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    initGradientPicker();
    updateUnifiedPreview();
    lucide.createIcons();
}

function closeCreateModal() {
    const modal = document.getElementById('create-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function initGradientPicker() {
    const container = document.getElementById('gradient-picker');
    container.innerHTML = GRADIENT_PRESETS.map((g, idx) => `
        <button type="button" onclick="selectCreateGradient('${g.css}', this)"
            title="${g.name}"
            class="w-7 h-7 rounded-full border-2 ${idx === 0 ? 'border-pinterest-dark scale-110' : 'border-white'} shadow transition-transform"
            style="background: ${g.css};"></button>
    `).join('');
    selectedGradientCss = GRADIENT_PRESETS[0].css;
}

function selectCreateGradient(css, btn) {
    selectedGradientCss = css;
    document.querySelectorAll('#gradient-picker button').forEach(b => {
        b.classList.remove('border-pinterest-dark', 'scale-110');
        b.classList.add('border-white');
    });
    btn.classList.remove('border-white');
    btn.classList.add('border-pinterest-dark', 'scale-110');
    updateUnifiedPreview();
}

function handleUnifiedVideoFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    unifiedMediaType = 'video';
    unifiedMediaUrl = URL.createObjectURL(file);
    detectedNewVideoOrientation = 'landscape';

    document.getElementById('unified-video-label').textContent = file.name;
    document.getElementById('unified-image-label').textContent = 'Chọn Ảnh (Tin 30s)';
    document.getElementById('unified-image-file').value = '';
    document.getElementById('unified-media-url').value = '';
    document.getElementById('clear-media-btn').classList.remove('hidden');
    updateUnifiedPreview();
}

function handleUnifiedImageFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        unifiedMediaType = 'image';
        unifiedMediaUrl = e.target.result;
        document.getElementById('unified-image-label').textContent = file.name;
        document.getElementById('unified-video-label').textContent = 'Chọn Video';
        document.getElementById('unified-video-file').value = '';
        document.getElementById('unified-media-url').value = '';
        document.getElementById('clear-media-btn').classList.remove('hidden');
        updateUnifiedPreview();
    };
    reader.readAsDataURL(file);
}

function handleUnifiedUrlInput(rawUrl) {
    const url = rawUrl.trim();
    const clearBtn = document.getElementById('clear-media-btn');
    document.getElementById('unified-video-label').textContent = 'Chọn Video';
    document.getElementById('unified-image-label').textContent = 'Chọn Ảnh (Tin 30s)';

    if (!url) {
        unifiedMediaType = 'none';
        unifiedMediaUrl = '';
        clearBtn.classList.add('hidden');
        updateUnifiedPreview();
        return;
    }

    clearBtn.classList.remove('hidden');
    unifiedMediaUrl = url;
    const isVideoLink = /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url) || url.includes('video');
    unifiedMediaType = isVideoLink ? 'video' : 'image';
    updateUnifiedPreview();
}

function clearUnifiedMedia() {
    unifiedMediaType = 'none';
    unifiedMediaUrl = '';
    document.getElementById('unified-video-file').value = '';
    document.getElementById('unified-image-file').value = '';
    document.getElementById('unified-media-url').value = '';
    document.getElementById('unified-video-label').textContent = 'Chọn Video';
    document.getElementById('unified-image-label').textContent = 'Chọn Ảnh (Tin 30s)';
    document.getElementById('clear-media-btn').classList.add('hidden');
    updateUnifiedPreview();
}

function handleUnifiedVideoMetadata(videoEl) {
    if (!videoEl.videoWidth || !videoEl.videoHeight) return;
    const isLandscape = videoEl.videoWidth > videoEl.videoHeight;
    detectedNewVideoOrientation = isLandscape ? 'landscape' : 'portrait';
    const badge = document.getElementById('unified-orientation-badge');
    badge.textContent = isLandscape
        ? `Video ngang (${videoEl.videoWidth}×${videoEl.videoHeight}) • Tràn 2 bên`
        : `Video dọc (${videoEl.videoWidth}×${videoEl.videoHeight}) • Viền đen 2 bên`;
}

function updateUnifiedPreview() {
    const text = document.getElementById('unified-text-input').value.trim();
    const modePill = document.getElementById('detected-mode-pill');
    const headerLabel = document.getElementById('preview-header-label');
    const submitLabel = document.getElementById('unified-submit-label');
    const gradientSection = document.getElementById('gradient-section');

    const storyBox = document.getElementById('unified-story-preview');
    const previewImg = document.getElementById('preview-story-img');
    const previewOverlay = document.getElementById('preview-story-overlay');
    const previewText = document.getElementById('preview-story-text');

    const videoBox = document.getElementById('unified-video-preview');
    const videoPlayer = document.getElementById('unified-video-player');

    if (unifiedMediaType === 'video' && unifiedMediaUrl) {
        modePill.textContent = 'Chế độ: Video tự phát lặp';
        headerLabel.textContent = 'Xem trước Video';
        submitLabel.textContent = 'Đăng Video';
        gradientSection.classList.add('opacity-40', 'pointer-events-none');

        storyBox.classList.add('hidden');
        videoBox.classList.remove('hidden');
        if (videoPlayer.src !== unifiedMediaUrl) {
            document.getElementById('unified-orientation-badge').textContent = 'Đang nhận diện khung hình...';
            videoPlayer.src = unifiedMediaUrl;
        }
    } else {
        modePill.textContent = unifiedMediaType === 'image' ? 'Chế độ: Tin ảnh + chữ (30s tự Next)' : 'Chế độ: Tin văn bản (30s tự Next)';
        headerLabel.textContent = 'Xem trước Tin 30s (tự chuyển bài)';
        submitLabel.textContent = 'Đăng Tin 30s';
        gradientSection.classList.remove('opacity-40', 'pointer-events-none');

        videoBox.classList.add('hidden');
        videoPlayer.pause();
        videoPlayer.removeAttribute('src');
        storyBox.classList.remove('hidden');

        storyBox.style.background = selectedGradientCss;
        previewText.textContent = text || 'Nội dung tin của bạn sẽ hiển thị tại đây và tự động chuyển sang bài kế tiếp sau 30 giây...';

        if (unifiedMediaType === 'image' && unifiedMediaUrl) {
            previewImg.src = unifiedMediaUrl;
            previewImg.classList.remove('hidden');
            previewOverlay.classList.remove('hidden');
        } else {
            previewImg.classList.add('hidden');
            previewOverlay.classList.add('hidden');
        }
    }
}

function handleUnifiedCreate(e) {
    e.preventDefault();
    const caption = document.getElementById('unified-text-input').value.trim();
    const hashtags = document.getElementById('unified-tags-input').value.trim();

    if (!caption) return;

    if (unifiedMediaType === 'video' && unifiedMediaUrl) {
        posts.unshift({
            id: 'post-video-' + Date.now(),
            type: 'video',
            orientation: detectedNewVideoOrientation,
            author: 'ban_user',
            displayName: 'Bạn (D)',
            avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80',
            caption,
            hashtags: hashtags || '#twin #video',
            videoUrl: unifiedMediaUrl,
            likes: 1,
            saves: 0,
            shares: 0,
            liked: true,
            saved: false,
            followed: false,
            comments: []
        });
        showToast('Đã đăng Video mới lên dòng thời gian Twin!');
    } else {
        posts.unshift({
            id: 'post-story-' + Date.now(),
            type: 'story',
            author: 'ban_user',
            displayName: 'Bạn (D)',
            avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80',
            caption,
            hashtags: hashtags || '#twin #tin30s',
            imageUrl: unifiedMediaType === 'image' ? unifiedMediaUrl : '',
            bgGradient: selectedGradientCss,
            likes: 1,
            saves: 0,
            shares: 0,
            liked: true,
            saved: false,
            followed: false,
            comments: []
        });
        showToast('Đã đăng Tin 30s mới lên dòng thời gian Twin!');
    }

    savePosts();
    document.getElementById('form-unified-create').reset();
    clearUnifiedMedia();
    closeCreateModal();
    resetFilters();
}

// =========================================================================
// 7. TIỆN ÍCH CHUNG & KHỞI CHẠY
// =========================================================================
function confirmResetDemo() {
    posts = JSON.parse(JSON.stringify(INITIAL_POSTS));
    savePosts();
    resetFilters();
    showToast('Đã khôi phục toàn bộ dữ liệu mẫu!');
}

function formatCount(num) {
    if (num >= 1000) return (num / 1000).toFixed(1).replace('.0', '') + 'K';
    return num.toString();
}

function showToast(msg) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'bg-pinterest-dark text-white text-xs sm:text-sm font-medium px-5 py-2.5 rounded-full shadow-xl flex items-center gap-2 transition-all duration-300 opacity-0 translate-y-2';
    el.innerHTML = `<span class="w-2 h-2 rounded-full bg-pinterest-red"></span><span>${escapeHTML(msg)}</span>`;
    container.appendChild(el);
    requestAnimationFrame(() => el.classList.remove('opacity-0', 'translate-y-2'));
    setTimeout(() => {
        el.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => el.remove(), 300);
    }, 2800);
}

function escapeHTML(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

window.addEventListener('DOMContentLoaded', () => {
    loadPosts();
    initStageResizeObserver();
    renderTikTokFeed();
    startStoryAutoNextLoop();
});
