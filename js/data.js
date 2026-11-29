// =========================================================================
// CẤU HÌNH HỆ THỐNG & DỮ LIỆU MẪU TWIN
// =========================================================================

const STORAGE_KEY = 'twin_social_feed_v1';
const STORY_DURATION_MS = 30000; // 30 giây tự động chuyển tiếp
const PLAYBACK_RATES = [1.0, 1.25, 1.5, 2.0, 0.5];

const GRADIENT_PRESETS = [
    { name: 'Twin Đỏ Tím', css: 'linear-gradient(135deg, #E60023 0%, #8338EC 100%)' },
    { name: 'Hoàng Hôn', css: 'linear-gradient(135deg, #FF512F 0%, #DD2476 100%)' },
    { name: 'Đại Dương Sâu', css: 'linear-gradient(135deg, #0F2027 0%, #203A43 50%, #2C5364 100%)' },
    { name: 'Rừng Đêm', css: 'linear-gradient(135deg, #134E5E 0%, #71B280 100%)' },
    { name: 'Tím Huyền Bí', css: 'linear-gradient(135deg, #4158D0 0%, #C850C0 46%, #FFCC70 100%)' },
    { name: 'Đen Tối Giản', css: 'linear-gradient(135deg, #141E30 0%, #243B55 100%)' }
];

const INITIAL_POSTS = [
    {
        id: 'twin-video-1',
        type: 'video',
        orientation: 'landscape',
        author: 'cinematic_lens',
        displayName: 'Cinematic Lens',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
        caption: 'Ánh nắng chiều xuyên qua rừng thông — Video khung ngang hiển thị nguyên tỷ lệ trên Desktop & Mobile.',
        hashtags: '#twin #nature #cinematic #landscape',
        videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        likes: 10400,
        saves: 991,
        shares: 911,
        liked: false,
        saved: false,
        followed: false,
        comments: [
            { id: 'c1', author: 'minh_anh', text: 'Khung hình ngang hiển thị nguyên bản nhìn đã mắt thật sự!' },
            { id: 'c2', author: 'hoang_nam', text: 'Màu phim đẹp quá bạn ơi.' }
        ]
    },
    {
        id: 'twin-story-1',
        type: 'story',
        author: 'tram_cam_xuc',
        displayName: 'Trạm Cảm Xúc',
        avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=120&q=80',
        caption: '“Đôi khi điều bạn cần nhất không phải là chạy thật nhanh, mà là dừng lại 30 giây để lắng nghe chính mình.”',
        hashtags: '#twin #tin30s #chualanh #quotes',
        imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
        bgGradient: GRADIENT_PRESETS[2].css,
        likes: 856,
        saves: 214,
        shares: 98,
        liked: true,
        saved: true,
        followed: true,
        comments: [
            { id: 'c3', author: 'linh_chi', text: 'Đọc xong thấy nhẹ lòng hẳn, hết 30s tự chuyển bài tiện ghê.' }
        ]
    },
    {
        id: 'twin-video-2',
        type: 'video',
        orientation: 'portrait',
        author: 'tokyo_nights',
        displayName: 'Tokyo Nights',
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80',
        caption: 'Nhịp sống đêm dưới ánh đèn neon — Video khung dọc cân đối ở giữa với viền tối hai bên.',
        hashtags: '#twin #vertical #neon #streetvibe',
        videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-girl-in-neon-light-1282-large.mp4',
        likes: 2340,
        saves: 412,
        shares: 185,
        liked: false,
        saved: false,
        followed: false,
        comments: [
            { id: 'c4', author: 'duy_khanh', text: 'Viền tối 2 bên tự co giãn khi thu nhỏ cửa sổ rất mượt.' }
        ]
    },
    {
        id: 'twin-story-2',
        type: 'story',
        author: 'goc_nho_design',
        displayName: 'Góc Nhỏ Design',
        avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=120&q=80',
        caption: 'Mẹo thiết kế tối giản: Hãy để khoảng trống thở thay vì cố nhồi nhét quá nhiều chi tiết vào một khung hình.',
        hashtags: '#twin #design #minimalism #tin30s',
        imageUrl: '',
        bgGradient: GRADIENT_PRESETS[0].css,
        likes: 512,
        saves: 120,
        shares: 45,
        liked: false,
        saved: false,
        followed: false,
        comments: []
    }
];
