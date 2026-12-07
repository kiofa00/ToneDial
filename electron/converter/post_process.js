const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFileSync, spawn, spawnSync } = require('child_process');

/**
 * BỘ QUY TẮC CHUẨN HOÁ TÊN FILE VÀ METADATA GOOGLE DRIVE MUSIC
 * - 43 ca sĩ chuẩn hoá tiền tố riêng ([J97], [MTP], [Vũ], [MCK], [Trung Quân], [Trúc Nhân], [Taylor Swift]...)
 * - Nhạc Trung Quốc: Jay Chou -> 'Jay Chou', các ca sĩ khác -> Pinyin chuẩn quốc tế
 * - Thể loại [Genre] chuẩn: VIE, ENG, CHINA, JAPAN, KOREA, CHILL, LOFI, SPAIN...
 * - Bóc tách thông minh Tiêu đề & Ca sĩ từ YouTube (hỗ trợ cả .info.json từ yt-dlp, kênh upload, prod., Rap Việt...)
 * - Tự động nhận diện nghệ sĩ trong danh mục 1.400+ nghệ sĩ + biệt danh (alias) + tra cứu đối chiếu iTunes
 * - Chuẩn hóa nghệ sĩ kết hợp (collab) về ca sĩ chính
 * - Chuẩn hóa W/n về Wn (tránh lỗi ký tự gạch chéo đặc biệt trên Windows)
 * - Chỉ lưu giữ Title, Artist, Genre (loại bỏ hoàn toàn Album, Date/Year, Cover Art)
 * - Giữ nguyên 100% chất lượng MP3 âm thanh gốc qua FFmpeg (-c copy -map 0:a)
 */

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Regex ranh giới từ hỗ trợ đầy đủ Unicode (Tiếng Việt, Trung, Nhật, Hàn)
function uWordRegex(pattern) {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'iu');
}

// 1. Danh sách 43 Artist Prefixes đặc thù (đồng bộ 100% với thư viện G:\My Drive\Music)
const ARTIST_PREFIX_MAP = [
  { match: /^(?:jack(?:\s*[-–]\s*j97|\s+j97)?|j97)$/iu, looseMatch: uWordRegex('j97'), prefix: 'J97', artist: 'J97', genre: 'VIE' },
  { match: uWordRegex('sơn tùng(?:\\s*m-?tp)?|son tung(?:\\s*m-?tp)?|m-tp|mtp'), prefix: 'MTP', artist: 'Sơn Tùng M-TP', genre: 'VIE' },
  { match: /^(?:vũ\.?|hoàng thái vũ)$/iu, prefix: 'Vũ', artist: 'Vũ.', genre: 'VIE', legacyPrefixes: ['VU'] },
  { match: uWordRegex('rpt\\s*mck|mck|nger|nghiêm\\s*tổng|nghiem\\s*tong'), prefix: 'MCK', artist: 'RPT MCK', genre: 'VIE' },
  { match: uWordRegex('justatee'), prefix: 'Justatee', artist: 'JustaTee', genre: 'VIE' },
  { match: /^(?:đen|đen\s*vâu|den\s*vau)$/iu, prefix: 'Đen', artist: 'Đen', genre: 'VIE' },
  { match: uWordRegex('1ng'), prefix: '1nG', artist: '1nG', genre: 'VIE' },
  { match: uWordRegex('w\\/n|wn'), prefix: 'Wn', artist: 'Wn', genre: 'VIE' },
  { match: uWordRegex('wave\\s*to\\s*earth|wavetoearth'), prefix: 'WAVETOEARTH', artist: 'wave to earth', genre: 'ENG' },
  { match: uWordRegex('da\\s*lab'), prefix: 'Da Lab', artist: 'Da LAB', genre: 'VIE' },
  { match: uWordRegex('lyly'), prefix: 'LYLY', artist: 'LyLy', genre: 'VIE' },
  { match: uWordRegex('trung\\s*quân(?:\\s*idol)?|trung\\s*quan(?:\\s*idol)?'), prefix: 'Trung Quân', artist: 'Trung Quân', genre: 'VIE', legacyPrefixes: ['TRUNG QUAN'] },
  { match: uWordRegex('trúc\\s*nhân|truc\\s*nhan'), prefix: 'Trúc Nhân', artist: 'Trúc Nhân', genre: 'VIE', legacyPrefixes: ['TRUC NHAN'] },
  { match: uWordRegex('độ\\s*mixi|do\\s*mixi|mixigaming|mixi'), prefix: 'MIXI', artist: 'Độ Mixi', genre: 'VIE' },
  { match: uWordRegex('amee'), prefix: 'AMEE', artist: 'AMEE', genre: 'VIE' },
  { match: /^min$/iu, prefix: 'MIN', artist: 'MIN', genre: 'VIE' },
  { match: uWordRegex('mr\\.?\\s*siro'), prefix: 'Mr. Siro', artist: 'Mr. Siro', genre: 'VIE' },
  { match: /^(?:thắng|vũ\s*đinh\s*trọng\s*thắng)$/iu, prefix: 'Thắng', artist: 'Thắng', genre: 'VIE' },
  { match: /^ado$/iu, prefix: 'ADO', artist: 'Ado', genre: 'JAPAN' },
  { match: uWordRegex('taylor\\s*swift'), prefix: 'Taylor Swift', artist: 'Taylor Swift', genre: 'ENG' },
  { match: uWordRegex('billie\\s*eilish'), prefix: 'Billie Eilish', artist: 'Billie Eilish', genre: 'ENG' },
  { match: uWordRegex('bruno\\s*mars'), prefix: 'Bruno Mars', artist: 'Bruno Mars', genre: 'ENG' },
  { match: uWordRegex('alan\\s*walker'), prefix: 'Alan Walker', artist: 'Alan Walker', genre: 'ENG' },
  { match: /^(?:justin\s*bieber|jb)$/iu, looseMatch: uWordRegex('justin\\s*bieber'), prefix: 'JB', artist: 'Justin Bieber', genre: 'ENG' },
  { match: uWordRegex('ed\\s*sheeran'), prefix: 'Ed Sheeran', artist: 'Ed Sheeran', genre: 'ENG' },
  { match: uWordRegex('ariana\\s*grande'), prefix: 'Ariana Grande', artist: 'Ariana Grande', genre: 'ENG' },
  { match: uWordRegex('katy\\s*perry'), prefix: 'Katy Perry', artist: 'Katy Perry', genre: 'ENG' },
  { match: uWordRegex('maroon\\s*5'), prefix: 'Maroon 5', artist: 'Maroon 5', genre: 'ENG' },
  { match: uWordRegex('the\\s*weeknd'), prefix: 'THE WEEKND', artist: 'The Weeknd', genre: 'ENG' },
  { match: uWordRegex('coldplay'), prefix: 'Coldplay', artist: 'Coldplay', genre: 'ENG' },
  { match: uWordRegex('imagine\\s*dragons'), prefix: 'Imagine Dragons', artist: 'Imagine Dragons', genre: 'ENG' },
  { match: uWordRegex('eminem'), prefix: 'Eminem', artist: 'Eminem', genre: 'ENG' },
  { match: uWordRegex('adele'), prefix: 'Adele', artist: 'Adele', genre: 'ENG' },
  { match: uWordRegex('michael\\s*jackson'), prefix: 'Michael Jackson', artist: 'Michael Jackson', genre: 'ENG' },
  { match: uWordRegex('avril\\s*lavigne'), prefix: 'Avril Lavigne', artist: 'Avril Lavigne', genre: 'ENG' },
  { match: uWordRegex('xxxtentacion'), prefix: 'XXXTENTACION', artist: 'XXXTENTACION', genre: 'ENG' },
  { match: uWordRegex('the\\s*chainsmokers'), prefix: 'The Chainsmokers', artist: 'The Chainsmokers', genre: 'ENG' },
  { match: uWordRegex('olivia\\s*rodrigo'), prefix: 'Olivia Rodrigo', artist: 'Olivia Rodrigo', genre: 'ENG' },
  { match: uWordRegex('sam\\s*smith'), prefix: 'Sam Smith', artist: 'Sam Smith', genre: 'ENG' },
  { match: uWordRegex('john\\s*k|john\\.k|johnk'), prefix: 'JohnK', artist: 'John K', genre: 'ENG' },
  { match: /^nf$/iu, prefix: 'NF', artist: 'NF', genre: 'ENG' },
  { match: uWordRegex('deamn'), prefix: 'DEAMN', artist: 'DEAMN', genre: 'ENG' },
  { match: uWordRegex('cavetown'), prefix: 'Cavetown', artist: 'Cavetown', genre: 'ENG' }
];

// Tập hợp các Prefix hợp lệ của thư viện Google Drive Music
const BASE_GENRE_PREFIXES = new Set([
  'VIE', 'ENG', 'ENGLISH', 'CHINA', 'JAPAN', 'KOREA',
  'SPAIN', 'SPANISH', 'FRENCH', 'RUSSIA', 'THAI', 'POR', 'PHI', 'INDO',
  'CHILL', 'LOFI', 'LOL'
]);

const VALID_PREFIX_LOOKUP = new Map();
for (const g of BASE_GENRE_PREFIXES) {
  const canonical = g === 'ENGLISH' ? 'ENG' : (g === 'SPANISH' ? 'SPAIN' : g);
  VALID_PREFIX_LOOKUP.set(g.toLowerCase(), { prefix: canonical, genre: canonical, ap: null });
}
for (const ap of ARTIST_PREFIX_MAP) {
  VALID_PREFIX_LOOKUP.set(ap.prefix.toLowerCase(), { prefix: ap.prefix, genre: ap.genre, ap });
  if (ap.legacyPrefixes) {
    for (const lp of ap.legacyPrefixes) {
      VALID_PREFIX_LOOKUP.set(lp.toLowerCase(), { prefix: ap.prefix, genre: ap.genre, ap });
    }
  }
}

const VIETNAMESE_KNOWN = [
  'Chi Dân', 'Hoàng Tôn', 'Thùy Chi', 'Miu Lê', 'Erik', 'Hannie', 'Trịnh Thiên Ân',
  'Young Puppy', 'J.ADE', 'TIA', 'Táo', 'Lynk Lee', 'FBBOIZ', 'Yanbi', 'Low G',
  'HIEUTHUHAI', 'tlinh', 'MIN', 'Trịnh Thăng Bình', 'Dương Domic', 'buitruonglinh',
  'WEAN', 'Văn Toàn', 'CONGB', 'Chủ Tịch Mai', 'Mr. Siro', 'Sơn Tùng M-TP', 'Vũ.',
  'RPT MCK', 'Đen', 'Wn', 'OSAD', 'Binz', 'SOOBIN', 'Rhymastic', 'JustaTee', 'Karik',
  'B Ray', 'Phan Mạnh Quỳnh', 'Vũ Cát Tường', 'Hoàng Dũng', 'MONO', 'Noo Phước Thịnh',
  'Hà Anh Tuấn', 'Đức Phúc', 'Quân A.P', 'Trung Quân', 'Bùi Anh Tuấn', 'Hương Tràm',
  'Văn Mai Hương', 'Bảo Anh', 'Hồ Ngọc Hà', 'Đông Nhi', 'Soobin Hoàng Sơn', 'Jack',
  'K-ICM', 'Hoài Lâm', 'Châu Khải Phong', 'Đạt G', 'Du Uyên', 'Phan Duy Anh', 'Đình Dũng',
  'Lê Bảo Bình', 'Khắc Việt', 'Tuấn Hưng', 'Bằng Kiều', 'Duy Mạnh', 'Khánh Phương',
  'Ưng Hoàng Phúc', 'Hồ Quang Hiếu', 'Lương Bích Hữu', 'Khởi My', 'Phạm Quỳnh Anh',
  'Ngô Kiến Huy', 'Khổng Tú Quỳnh', 'Lou Hoàng', 'Only C', 'Châu Đăng Khoa', 'Orange',
  'JSOL', 'Cara', 'GREY D', 'RHYDER', 'Captain Boy', 'Quang Hùng MasterD', 'Song Luân',
  'Anh Tú', 'Anh Tú Atus', 'Ali Hoàng Dương', 'Hùng Huỳnh', 'Pháp Kiều', 'HURRYKNG',
  'Negav', 'Tage', 'G-Ducky', 'GDucky', '16 Typh', 'Gon', 'Suboi', 'Kimmese', 'Kien',
  'Thắng', 'Ngọt', 'Cá Hồi Hoang', 'Chillies', 'The Cassette', 'Da LAB', 'Oplus',
  '7UPPERCUTS', 'Obito', 'OgeNus', 'Yeolan', 'COOLKID', 'Vương Bình', 'Lâm Bảo Ngọc',
  'Wren Evans', 'Tăng Duy Tân', 'Double2T', 'Pháo', 'Liu Grace', 'Mikelodic', '24k.Right',
  'Wxrdie', 'Gill', 'Robber', 'HUSTLANG Robber', 'Mason Nguyễn', 'MANBO', 'Kewtiie',
  'Hải Đăng Doo', 'Bùi Công Nam', 'Quốc Thiên', 'Suni Hạ Linh', 'Phương Mỹ Chi',
  'Hòa Minzy', 'Phương Ly', 'Bích Phương', 'Tóc Tiên', 'Hoàng Thùy Linh', 'Mỹ Tâm',
  'Mỹ Anh', 'Marzuz', '52Hz', 'RIO', 'Shiki', 'Dangrangto', 'The Flob', 'Thịnh Suy',
  'Vũ Thanh Vân', 'Madihu', 'Trang', 'Kha', 'Changg', 'Juky San', 'Hoàng Duyên',
  'Phùng Khánh Linh', 'VSTRA', 'Tyronee', 'Tiên Tiên', 'Vũ Thảo My', 'Myra Trần',
  'Ngô Lan Hương', 'LAMOON', 'Ánh Sáng AZA', 'Saabirose', 'PiaLinh', 'Cầm', 'Pay',
  'hooligan.', 'Lăng LD', 'Ricky Star', 'Seachains', 'Lil Wuyn', 'Blacka', 'Phúc Du',
  'Đạt Maniac', 'Sol7', 'Coldzy', 'VSoul', 'B-Wine', 'Tez', 'Freaky', 'Dế Choắt',
  'Andree Right Hand', 'BigDaddy', 'Thái VG', 'Wowy', 'Masew', 'Hoaprox', 'Touliver',
  'Hứa Kim Tuyền', 'Kai Đinh', 'Andiez', 'Vũ Phụng Tiên', 'Việt Anh'
];

const JAPANESE_ARTISTS = [
  'Ryuichi Sakamoto', '坂本龍一', 'Joe Hisaishi', '久石譲', 'Kenshi Yonezu', '米津玄師',
  'Gen Hoshino', '星野源', 'YOASOBI', 'King Gnu', 'Ado', 'Fujii Kaze', 'Eve', 'Vaundy',
  'Aimyon', 'Radwimps', 'Potsu', 'Ikimonogakari', 'LiSA', 'Aimer', 'Mrs. GREEN APPLE',
  'Official HIGE DANdism', 'Yorushika', 'ZUTOMAYO', 'Creepy Nuts', 'imase', 'Yuuri', 'tuki.',
  'milet', 'Wanuka', '和ぬか', 'Toya Takase', 'Takase Touya', '高瀬統也', 'natori', 'なとり',
  'BURNOUT SYNDROMES', 'KANA-BOON', 'wacci', 'Saucy Dog', 'Nakiso', 'なきそ', 'BUMP OF CHICKEN',
  'SPYAIR', 'SEKAI NO OWARI', 'cinnamons', 'evening cinema', 'BOYSTYLE', 'Maki Otsuki',
  'Ai Otsuka', 'Hitoto Yo', '一青窈', 'Maiko Fujita', '藤田麻衣子', 'Tomonari Sora', '友成空',
  'Yuika', '『ユイカ』', 'ShibayanRecords', 'Akano', 'Nozomi Kitay', 'HANA', 'CHANMINA',
  'Gokuraku Radio', '極楽RADIO', 'Masaki Suda', '菅田将暉', 'Taketo Kawasaki', '川崎鷹也',
  'Toshio Masuda', 'Youmi Kimura', 'Makoto Miyazaki', 'Christina Kuong', 'DISH//',
  'Novelbright', 'Masayuki Suzuki', 'Ling Tosite Sigure', 'Sakanaction', 'Tani Yuuki',
  'HoneyWorks', 'Uru', 'majiko', 'Hiroyuki Sawano', 'DAOKO', 'yama', 'macaroni enpitsu'
];

const KOREAN_ARTISTS = [
  'BTS', 'BLACKPINK', 'TWICE', 'EXO', 'BIGBANG', 'G-DRAGON', 'IU', 'aespa', 'NewJeans',
  'IVE', 'LE SSERAFIM', '(G)I-DLE', 'I-DLE', 'ITZY', 'Red Velvet', 'SEVENTEEN',
  'Stray Kids', 'NCT', 'NCT 127', 'NCT DREAM', 'TXT', 'ENHYPEN', 'BABYMONSTER', 'ILLIT',
  'KISS OF LIFE', 'DAY6', 'AKMU', '10CM', 'BOL4', 'Taeyeon', 'ZICO', 'Crush', 'PSY',
  'JENNIE', 'ROSÉ', 'JISOO', 'JUNG KOOK', 'Jung Kook', 'JIMIN', 'SUGA', 'Agust D',
  'JEON SOMI', 'EVERGLOW', 'MOMOLAND', 'STAYC', 'NMIXX', 'MAMAMOO', 'Hwasa', 'Sunmi',
  'Chungha', 'Heize', 'Punch', 'LOCO', 'Jay Park', 'pH-1', 'BIBI', 'LeeHi', 'Epik High',
  'WINNER', 'iKON', 'TREASURE', 'BEAST', 'Gaho', 'The Black Skirts', '검정치마',
  'Park Boram', 'Henry', 'FTISLAND', 'Lee Jung Ok', 'YOON MIRAE', 'Yoon Mi-rae',
  'Yoari', 'CHANYEOL', 'D.O.', 'Kasac', 'g1nger', 'CNBLUE', 'T-ara', 'Wonder Girls',
  'DAVICHI', 'K.Will', 'NCT WISH', 'MC MONG'
];

// Biệt danh (Alias) -> Nghệ sĩ chuẩn
const ARTIST_ALIASES = {
  'rpt mck': 'RPT MCK',
  'mck': 'RPT MCK',
  'nger': 'RPT MCK',
  'mck // nger': 'RPT MCK',
  'nghiêm tổng': 'RPT MCK',
  'nghiem tong': 'RPT MCK',
  'hoàng long mck': 'RPT MCK',
  'lý lữ ca': 'Obito',
  'ly lu ca': 'Obito',
  'tobiee': 'Obito',
  'young tobiee': 'Obito',
  'obito': 'Obito',
  'nhà hóa học đống đa': 'Low G',
  'nha hoa hoc dong da': 'Low G',
  'w/n': 'Wn',
  'wn': 'Wn',
  'sơn tùng': 'Sơn Tùng M-TP',
  'son tung': 'Sơn Tùng M-TP',
  'sơn tùng mtp': 'Sơn Tùng M-TP',
  'son tung mtp': 'Sơn Tùng M-TP',
  'm-tp': 'Sơn Tùng M-TP',
  'mtp': 'Sơn Tùng M-TP',
  'j97': 'J97',
  'jack - j97': 'J97',
  'jack j97': 'J97',
  'đen vâu': 'Đen',
  'den vau': 'Đen',
  'hoàng thái vũ': 'Vũ.',
  'vũ': 'Vũ.',
  'vũ.': 'Vũ.',
  'justatee': 'JustaTee',
  'da lab': 'Da LAB',
  'ogenus': 'OgeNus',

  // Japan Artists & Aliases
  '一青窈': 'Hitoto Yo',
  '藤田麻衣子': 'Maiko Fujita',
  '米津玄師': 'Kenshi Yonezu',
  'kenshi yonezu': 'Kenshi Yonezu',
  '有華': 'Yuka',
  '友成空': 'Tomonari Sora',
  'tomonari sora': 'Tomonari Sora',
  '高瀬統也': 'Takase Touya',
  'toya takase': 'Takase Touya',
  'takase touya': 'Takase Touya',
  'なとり': 'natori',
  'なきそ': 'Nakiso',
  '菅田将暉': 'Masaki Suda',
  'masaki suda': 'Masaki Suda',
  '川崎鷹也': 'Taketo Kawasaki',
  'taketo kawasaki': 'Taketo Kawasaki',
  '和ぬか': 'Wanuka',
  '星野源': 'Gen Hoshino',
  'gen hoshino': 'Gen Hoshino',
  '坂本龍一': 'Ryuichi Sakamoto',
  '久石譲': 'Joe Hisaishi',
  '大槻真希': 'Maki Otsuki',
  'maki otsuki': 'Maki Otsuki',
  '大塚愛': 'Ai Otsuka',
  'ai otsuka': 'Ai Otsuka',
  '『ユイカ』': 'Yuika',
  'ユイカ': 'Yuika',
  'yuika': 'Yuika',
  'sekai no owari': 'SEKAI NO OWARI',
  'mrs. green apple': 'Mrs. GREEN APPLE',
  'burnout syndromes': 'BURNOUT SYNDROMES',
  'bump of chicken': 'BUMP OF CHICKEN',
  'kana-boon': 'KANA-BOON',
  'spyair': 'SPYAIR',
  'saucy dog': 'Saucy Dog',
  'radwimps': 'RADWIMPS',
  'official hige dandism': 'Official HIGE DANdism',
  'shibayanrecords': 'ShibayanRecords',
  'cinnamons, evening cinema': 'cinnamons, evening cinema',
  'cinnamons': 'cinnamons, evening cinema',
  'gokuraku radio': 'Gokuraku Radio',
  '極楽radio': 'Gokuraku Radio',
  'fujii kaze': 'Fujii Kaze',
  'vaundy': 'Vaundy',
  'aimyon': 'Aimyon',
  'yoasobi': 'YOASOBI',

  // Korea Artists & Aliases
  '검정치마': 'The Black Skirts',
  'the black skirts': 'The Black Skirts',
  '볼빨간사춘기': 'BOL4',
  'bol4': 'BOL4',
  'bolppalgan puberty': 'BOL4',
  'd.o.': 'D.O.',
  'doh kyung soo': 'D.O.',
  '도경수': 'D.O.',
  'taeyeon': 'TAEYEON',
  '태연': 'TAEYEON',
  'leehi': 'LEEHI',
  'lee hi': 'LEEHI',
  '이하이': 'LEEHI',
  'bigbang': 'BIGBANG',
  '빅뱅': 'BIGBANG',
  'bts': 'BTS',
  '방탄소년단': 'BTS',
  'chanyeol': 'CHANYEOL',
  '찬열': 'CHANYEOL',
  'yoon mirae': 'YOON MIRAE',
  'yoon mi-rae': 'YOON MIRAE',
  '윤미래': 'YOON MIRAE',
  'yoari': 'Yoari',
  '요아리': 'Yoari',
  'ftisland': 'FTISLAND',
  'ft island': 'FTISLAND',
  'ft아일랜드': 'FTISLAND',
  'red velvet': 'Red Velvet',
  '레드벨벳': 'Red Velvet',
  'aespa': 'aespa',
  '에스파': 'aespa',
  'newjeans': 'NewJeans',
  '뉴진스': 'NewJeans',
  'seventeen': 'SEVENTEEN',
  '세븐틴': 'SEVENTEEN',
  'park boram': 'Park Boram',
  '박보람': 'Park Boram',
  'gaho': 'Gaho',
  '가호': 'Gaho'
};

// 2. Nhận diện các bài hát của Jay Chou (Châu Kiệt Luân) -> [CHINA] & 'Jay Chou'
const JAY_CHOU_PATTERNS = [
  uWordRegex('jay\\s*chou|châu\\s*kiệt\\s*luân|chau\\s*kiet\\s*luan|zhou\\s*jielun|周杰伦|周杰倫'),
  /biển hoa|hoa hải|花海/iu,
  /bóng bay tỏ tình|bong bóng tỏ tình|love confession|告白气球/iu,
  /cực quang tháng bảy|七月的极光/iu,
  /一路向北|all the way north/iu,
  /dạ khúc|nocturne|夜曲/iu,
  /sứ thanh hoa|thanh hoa sứ|blue and white porcelain|青花瓷/iu,
  /pháo hoa vội tàn|pháo hoa dễ nguội|pháo hoa dễ tàn|fireworks cool easily|烟花易冷/iu,
  /khách điếm hồng trần|hồng trần khách trạm|hong chen ke zhan|红尘客栈/iu,
  /lan đình tự|orchid pavilion|兰亭序/iu,
  /trời hửng nắng|tình thiên|晴天/iu,
  /bồ công anh đích ước định|lời hứa bồ công anh|a dandelion's promise|蒲公英的约定/iu,
  /đợi em tan học|chờ em tan học|等你下课/iu,
  /bộ phim dài nhất|the longest movie|最长的电影/iu,
  /hương lúa|đạo hương|rice field|稻香/iu,
  /thất lý hương|seven miles fragrance|七里香/iu
];

// 3. Từ điển Ca sĩ Trung Quốc sang chuẩn Pinyin
const CHINESE_ARTIST_PINYIN = {
  'jay chou': 'Jay Chou', 'châu kiệt luân': 'Jay Chou', 'chau kiet luan': 'Jay Chou', 'zhou jielun': 'Jay Chou', '周杰伦': 'Jay Chou', '周杰倫': 'Jay Chou',
  'cát đông kỳ': 'Ge Dongqi', 'ge dongqi': 'Ge Dongqi', '葛东琪': 'Ge Dongqi',
  'châu thâm': 'Zhou Shen', 'zhou shen': 'Zhou Shen', '周深': 'Zhou Shen',
  'hoa thần vũ': 'Hua Chenyu', 'hua chenyu': 'Hua Chenyu', '华晨宇': 'Hua Chenyu',
  'vương tĩnh văn': 'Wang Jingwen', 'vương tĩnh văn không mập': 'Wang Jingwen', 'wang jingwen': 'Wang Jingwen', '王靖雯': 'Wang Jingwen', '王靖雯不胖': 'Wang Jingwen',
  'sầm ninh nhi': 'Yoyo Sham', 'yoyo sham': 'Yoyo Sham', '岑宁儿': 'Yoyo Sham',
  'thái kiện nhã': 'Tanya Chua', 'tanya chua': 'Tanya Chua', '蔡健雅': 'Tanya Chua',
  'vương nhị lãng': 'Wang Erlang', 'wang erlang': 'Wang Erlang', '王贰浪': 'Wang Erlang',
  'giang ngữ thần': 'Jessie Chiang', 'jessie chiang': 'Jessie Chiang', '江语晨': 'Jessie Chiang',
  'hồ hạ': 'Hu Xia', 'hu xia': 'Hu Xia', '胡夏': 'Hu Xia',
  'trần tuyết ngưng': 'Chen Xuening', 'chen xuening': 'Chen Xuening', '陈雪凝': 'Chen Xuening',
  'trương tử hào': 'Zhang Zihao', 'zhang zihao': 'Zhang Zihao', '张紫豪': 'Zhang Zihao',
  'nhậm nhiên': 'Ren Ran', 'ren ran': 'Ren Ran', '任然': 'Ren Ran',
  'ôn dịch tâm': 'Wen Yixin', 'wen yixin': 'Wen Yixin', '温奕心': 'Wen Yixin',
  'ngải thần': 'Ai Chen', 'ai chen': 'Ai Chen', '艾辰': 'Ai Chen',
  'đậu bao': 'Dou Bao', 'dou bao': 'Dou Bao', '豆包': 'Dou Bao',
  'tống đông dã': 'Song Dongye', 'song dongye': 'Song Dongye', '宋冬野': 'Song Dongye',
  'tào cách': 'Gary Chaw', 'gary chaw': 'Gary Chaw', '曹格': 'Gary Chaw',
  'hoắc tôn': 'Huo Zun', 'huo zun': 'Huo Zun', 'henry huo': 'Huo Zun', '霍尊': 'Huo Zun',
  'dữu trừng khánh': 'Harlem Yu', 'harlem yu': 'Harlem Yu', '庾澄庆': 'Harlem Yu',
  'đới bội ni': 'Penny Tai', 'penny tai': 'Penny Tai', '戴佩妮': 'Penny Tai',
  'phùng đề mạc': 'Feng Timo', 'feng timo': 'Feng Timo', '冯提莫': 'Feng Timo',
  'âm khuyết thi thính': 'Yin Que Shi Ting', 'yin que shi ting': 'Yin Que Shi Ting', 'triệu phương tịnh': 'Zhao Fangjing', 'zhao fangjing': 'Zhao Fangjing', '音阙诗听': 'Yin Que Shi Ting', '赵方婧': 'Zhao Fangjing',
  'đặng tử kỳ': 'G.E.M.', 'g.e.m.': 'G.E.M.', 'deng ziqi': 'G.E.M.', '邓紫棋': 'G.E.M.',
  'vương tuấn kỳ': 'Wang Junqi', 'wang junqi': 'Wang Junqi', '王俊琪': 'Wang Junqi',
  'thích vy': 'Qi Wei', 'qi wei': 'Qi Wei', '戚薇': 'Qi Wei',
  'bao việt': 'Bao Yue', 'bao yue': 'Bao Yue', '包越': 'Bao Yue',
  'vương thi an': 'Diana Wang', 'diana wang': 'Diana Wang', '王诗安': 'Diana Wang',
  'mã dã': 'Ma Ye', 'ma ye': 'Ma Ye', '马也': 'Ma Ye',
  'hứa gia tuệ': 'Xu Jiahui', 'xu jiahui': 'Xu Jiahui', '许佳慧': 'Xu Jiahui',
  'đội trưởng': 'Young Captain', 'young captain': 'Young Captain', '队长': 'Young Captain',
  'thiên nhuận': 'Qian Run', 'qian run': 'Qian Run', '千润': 'Qian Run',
  'tư nam': 'Si Nan', 'si nan': 'Si Nan', '司南': 'Si Nan',
  'a nguyệt nguyệt': 'A YueYue', 'a yueyue': 'A YueYue', 'ayueyue': 'A YueYue', '阿yueyue': 'A YueYue',
  'triệu chiếu': 'Zhao Zhao', 'zhao zhao': 'Zhao Zhao', '赵照': 'Zhao Zhao',
  'tăng chiêu vĩ': 'Zeng Zhaowei', 'zeng zhaowei': 'Zeng Zhaowei', '曾昭玮': 'Zeng Zhaowei',
  'vương căng lâm': 'Wang Jinlin', 'wang jinlin': 'Wang Jinlin', '王矜霖': 'Wang Jinlin',
  'đới toàn': 'Dai Quan', 'dai quan': 'Dai Quan', '戴荃': 'Dai Quan',
  'na anh': 'Na Ying', 'na ying': 'Na Ying', '那英': 'Na Ying',
  'chu tam': 'Zhou San', 'zhou san': 'Zhou San', '周三': 'Zhou San',
  'uông phong': 'Wang Feng', 'wang feng': 'Wang Feng', '汪峰': 'Wang Feng',
  'tiết chi khiêm': 'Joker Xue', 'joker xue': 'Joker Xue', '薛之谦': 'Joker Xue',
  'trương kính hiên': 'Hins Cheung', 'hins cheung': 'Hins Cheung', '张敬轩': 'Hins Cheung',
  'vương diễm vi': 'Evangeline Wang', 'evangeline wang': 'Evangeline Wang', '王艳薇': 'Evangeline Wang',
  'uông tô lang': 'Silence Wang', 'silence wang': 'Silence Wang', '汪苏泷': 'Silence Wang',
  'đơn y thuần': 'Shan Yichun', 'shan yichun': 'Shan Yichun', '单依纯': 'Shan Yichun',
  'doãn tích miên': 'Yin Ximian', 'yin ximian': 'Yin Ximian', '尹昔眠': 'Yin Ximian',
  'nga lâu': 'E Lou', 'e lou': 'E Lou', '俄楼': 'E Lou',
  'cổ nguyệt': 'Gu Yue', 'gu yue': 'Gu Yue', '古月': 'Gu Yue',
  'lý viên kiệt': 'Li Yuanjie', 'li yuanjie': 'Li Yuanjie', '李袁杰': 'Li Yuanjie',
  'chu huệ mẫn': 'Vivian Chow', 'vivian chow': 'Vivian Chow', '周慧敏': 'Vivian Chow',
  'trần gia kiệt': 'Chen Jiajie', 'chen jiajie': 'Chen Jiajie', '陈嘉杰': 'Chen Jiajie',
  'dp longzhu': 'DP Longzhu', 'dp龙猪': 'DP Longzhu',
  'phác thụ': 'Pu Shu', 'pu shu': 'Pu Shu', '朴树': 'Pu Shu',
  'lý ngọc cương': 'Li Yugang', 'li yugang': 'Li Yugang', '李玉刚': 'Li Yugang',
  'lợi bỉ': 'LBI', 'lbi lợi bỉ': 'LBI', 'lbi利比': 'LBI', '利比': 'LBI',
  'trương viễn': 'Zhang Yuan', 'zhang yuan': 'Zhang Yuan', '张远': 'Zhang Yuan',
  'trình hưởng': 'Cheng Xiang', 'cheng xiang': 'Cheng Xiang', '程响': 'Cheng Xiang',
  'mao bất dịch': 'Mao Buyi', 'mao buyi': 'Mao Buyi', '毛不易': 'Mao Buyi',
  'lâm tuấn kiệt': 'JJ Lin', 'jj lin': 'JJ Lin', '林俊杰': 'JJ Lin',
  'trần dịch tấn': 'Eason Chan', 'eason chan': 'Eason Chan', '陈奕迅': 'Eason Chan'
};

// Từ điển nghệ sĩ mở rộng (đã gộp từ artists.json)
const EXTENDED_ARTISTS = [
  "Chi Dân", "Hoàng Tôn", "Thùy Chi", "Miu Lê", "Erik", "Hannie", "Trịnh Thiên Ân", "Young Puppy",
  "J.ADE", "TIA", "Táo", "Lynk Lee", "FBBOIZ", "Yanbi", "Low G", "HIEUTHUHAI", "tlinh", "MIN",
  "Trịnh Thăng Bình", "Dương Domic", "buitruonglinh", "WEAN", "Văn Toàn", "CONGB", "Chủ Tịch Mai",
  "Mr. Siro", "Sơn Tùng M-TP", "Vũ.", "RPT MCK", "Đen", "Wn", "OSAD", "Binz", "SOOBIN", "Rhymastic",
  "JustaTee", "Karik", "B Ray", "Phan Mạnh Quỳnh", "Vũ Cát Tường", "Hoàng Dũng", "MONO",
  "Noo Phước Thịnh", "Hà Anh Tuấn", "Đức Phúc", "Quân A.P", "Trung Quân", "Bùi Anh Tuấn", "Hương Tràm",
  "Văn Mai Hương", "Bảo Anh", "Hồ Ngọc Hà", "Đông Nhi", "Soobin Hoàng Sơn", "Jack", "K-ICM", "Hoài Lâm",
  "Châu Khải Phong", "Đạt G", "Du Uyên", "Phan Duy Anh", "Đình Dũng", "Lê Bảo Bình", "Khắc Việt",
  "Tuấn Hưng", "Bằng Kiều", "Duy Mạnh", "Khánh Phương", "Ưng Hoàng Phúc", "Hồ Quang Hiếu",
  "Lương Bích Hữu", "Khởi My", "Phạm Quỳnh Anh", "Ngô Kiến Huy", "Khổng Tú Quỳnh", "Lou Hoàng",
  "Only C", "Châu Đăng Khoa", "Orange", "JSOL", "Cara", "GREY D", "RHYDER", "Captain Boy",
  "Quang Hùng MasterD", "Song Luân", "Anh Tú", "Ali Hoàng Dương", "Hùng Huỳnh", "Pháp Kiều", "HURRYKNG",
  "Negav", "Tage", "G-Ducky", "16 Typh", "Gon", "Suboi", "Kimmese", "Kien", "Thắng", "Ngọt",
  "Cá Hồi Hoang", "Chillies", "The Cassette", "Da LAB", "Oplus", "7UPPERCUTS", "Ryuichi Sakamoto",
  "坂本龍一", "Joe Hisaishi", "久石譲", "Kenshi Yonezu", "米津玄師", "Gen Hoshino", "星野源", "YOASOBI", "King Gnu",
  "Ado", "Fujii Kaze", "Eve", "Vaundy", "Aimyon", "Radwimps", "Potsu", "Marino", "Post Malone",
  "Swae Lee", "Selena Gomez", "Marshmello", "Rosa Linn", "The Chainsmokers", "Lando!", "$t3PPA",
  "$uNDOWN", ".Uzu", "10CM", "14 Casper", "1nG", "1theK (원더케이)", "2 Unlimited", "21 Savage",
  "24K.Right", "24kGoldn", "2PM", "2T", "4 Non Blondes", "50 Cent", "52Hz", "8 Bit Universe",
  "A YueYue", "A$AP Rocky", "A-Lin", "A.R. Rahman", "AHN YEEUN", "AJR", "AKASAKI", "AMEE", "APJ",
  "AURORA", "AViVA", "Adele", "Aesthetic", "Aetherwake", "Afour", "Ai Chen", "Air", "Aira Vellune",
  "Akano", "Akiesha Triplett", "Akon", "Alan Walker", "Alessia Cara", "Alex Porat", "Alexander Rybak",
  "Alexandre Desplat", "Alf Wardhana", "Ali Gatie", "Alicia Keys", "Allie X", "American Authors",
  "Ampyx", "Amy Adams", "Amy Winehouse", "An Vũ", "Andiez", "Andrea Bocelli", "Anh Khang",
  "Anh Quân Idol", "Anh Trai Say Hi", "Anirudh Ravichander", "Anitta", "Anna Kendrick", "Anne-Marie",
  "Anson Seabra", "Aoi Teshima", "Apollo Kane", "Arctic Monkeys", "Ariana Grande", "Arjun Sahota",
  "Arknights", "AronChupa", "Artem Pivovarov", "Ashe", "Astrid S", "Auburn", "Audioslave",
  "Auli'i Cravalho", "Ava Max", "Avicii", "Avril Lavigne", "Axel Johansson", "Axwell Λ Ingrosso",
  "Aya Nakamura", "Ayasa", "Aziz Hedra", "B.o.B", "BABYMONSTER", "BANNERS", "BBC Radio 1Xtra",
  "BEAST(비스트)", "BENEE", "BIBI", "BIGBANG", "BIGDADDY", "BLACKPINK", "BTS", "Backstreet Boys",
  "Banda Caferana - O Sucesso Continua", "Bao Yue", "Barbatuques", "Bastille", "Bazzi",
  "Beau Young Prince", "Becky G", "Bee Gees", "Beeme Arts", "Bekar", "Belakolly", "Bella Poarch",
  "Bellini", "Bem", "Benson Boone", "Benzamin", "Best Slowed Songs Playlist", "Biba", "Big Shaq",
  "Big Thief", "BigXthaPlug", "Billie Eilish", "Blackberry Smoke", "Blackbi", "Blood Orange",
  "Blossoms", "Bo Burnham", "BoA", "Bobby McFerrin", "Bon Jovi", "Boney M.", "Bonnstertgr",
  "BoyWithUke", "Boyce Avenue", "Bozitt", "Brad Breeck", "Bradley Cooper", "Bri Tolani",
  "Britney Spears", "Bruno Mars", "Bubuluwu", "Buck Owens", "Burbank", "Bích Phương", "Bùi Trường Linh",
  "BẢO ANH", "Bảo Yến Rosie", "CHEN", "CHRYSTAL", "CKay", "CNBLUE", "COOLKID", "CORTIS", "CZEE",
  "Cafuné", "Calum Scott", "Calvin Harris", "Camila Cabello", "Camille", "Cao Hiếu Minh", "Cardi B",
  "Carly Rae Jepsen", "Carmen Twillie", "Carolina Gaitán - La Gaita", "Carpenters", "Cavetown",
  "Central Cee", "Champlain", "Changg", "Charles", "Charlie Puth", "Chen Jiajie", "Chen Xuening",
  "Chezile", "Chi Pu", "Chibi Hoàng Yến", "Childish Gambino", "Cho hết ngày nắng đẹp",
  "Choco Trúc Phương", "Chord Overstreet", "Chris Andrian Yang", "Chris Brown", "Christina Perri",
  "Christine Welch", "Christopher Jackson", "Chu Duyên", "Chu3isme", "Cigarettes After Sex",
  "City Girls", "Claire Rosinkranz", "Clairo", "Clara Mae", "Coi Leray", "Coldplay", "Coolio",
  "Counting Crows", "Cover Nation", "Cowboy.exe", "Coyote Theory", "Crazy Frog",
  "Creedence Clearwater Revival", "Crush", "CuBox", "Cuntsniffer", "Cup of Joe", "Current Joys",
  "Cà Nâu", "Cầm", "Cẩm Vân Phạm", "Củ Cải", "D Billions", "D Empty", "D-51", "D.Kies", "D.O.", "DADUC",
  "DAOKO", "DAVICHI", "DAY26", "DAZBEE", "DEAMN", "DJ Awesome", "DJ Kuba", "DJ Snake", "DOH KYUNG SOO",
  "DP Longzhu", "DSK", "DTAP", "DUCCI", "Daddy Yankee", "Dai Quan", "Dangrangto", "Daniel Caesar",
  "Daniel Powter", "Daniel Rosty", "Darci", "DatKaa", "David Guetta", "David Kushner", "Daya",
  "Dayglow", "Dazy", "Dean Lewis", "Dean Martin", "Delinquent", "Desiigner", "Destiny's Child", "Dhruv",
  "Diana Wang", "Dick", "Diverse", "Diviners", "Djo", "Dkayz", "Doechii", "Doja Cat", "Dominic Fike",
  "Dorthy Kosmicki", "Dou Bao", "Double2T", "Doãn Hiếu", "Draven Godrics", "Dua Lipa", "DucMinh",
  "DuongG", "DvD", "Dwayne Johnson", "Dương Hoàng Yến", "E Lou", "EKKSTACY", "EMILY", "EMIN", "EMOTINE",
  "ERIK", "EVERGLOW", "EXO", "EZ TUNZ", "Eagles", "Easykid", "Ed Sheeran", "Edward Sharpe",
  "El Guincho", "Elijah Who", "Ella Mai", "Ellie Goulding", "Else", "Elvis Presley", "ElyOtto",
  "Em Xinh Say Hi", "Emile Mosseri", "Emily Watts", "Eminem", "Emma Heesters", "En", "EnZo LT ♪",
  "Engelbert Humperdinck", "Escape Plan", "Evanescence", "Evangeline Wang", "F.I.R.", "F.R. David",
  "FAY", "FIFTY FIFTY", "FINNEAS", "FREAKY", "Faime", "Fall Out Boy", "Fasetya", "Feng Timo",
  "Fifth Harmony", "Fitz and the Tantrums", "Flo Rida", "FloD", "For Reverse", "Fort Atlantic",
  "Foster The People", "Francis Lai", "Frank Sinatra", "Frankie Valli and the Four Seasons",
  "Fredrik Saroea", "French Montana", "Fun.", "Future", "G-DRAGON", "G-Eazy", "G.E.M.", "GAYLE",
  "GERDNANG", "GIMS", "GRAHAM", "GReeeeN", "Gabby Barrett", "Gabriela Bee", "Gal D", "Gary Chaw",
  "Ge Dongqi", "George Ezra", "Ghost", "Gigi Perez", "Giulio Cercato", "Glass Animals",
  "Glee Gia Thiều", "Goose house", "Gorillaz", "Green Day", "GreenD", "Grover Washington", "Gryffin",
  "Gu Yue", "Guen", "Gummy", "Guns N' Roses", "Gurinder Gill", "Gusttavo Lima", "H2K", "HADES",
  "HIGE DANDISM", "HONNE", "HOYO-MiX", "HYBS", "Hai Sam", "Half Pint", "Halo", "Halsey", "Han Sara",
  "Hans Zimmer", "Harlem Yu", "Haro", "Harry Styles", "Hawaiian Daikikies", "Hayd", "Hayho",
  "Hearts2Hearts", "Hekii", "Herb Alpert", "Hige Dandism", "Higher Brothers", "Hikaru Utada",
  "Hillsong UNITED", "Hins Cheung", "Hiroyuki Sawano", "Hiền Hồ", "Hngle", "Hoa Vinh", "Hoaprox",
  "HoneyWorks", "Hoobastank", "Hozier", "Hoàng Duyên", "Hoàng Hải", "Hoàng Thuỳ Linh", "Hu Xia",
  "Hua Chenyu", "Hugh Jackman", "Huo Zun", "Huy Tran", "Huy Vạc", "HuyR", "Huỳnh Tú", "Hwa Sa",
  "Hyakkei", "Hà Lê", "Hà Nhi", "Hào", "Hương Ly", "Hải Sâm", "Hằng ssi", "Hồ Việt Trung", "ILLIT",
  "INKI", "IU", "IV OF SPADES", "Icona Pop", "Ikimonogakari", "Illenium", "Imagine Dragons", "Indila",
  "Inkos’Yamagcokama", "Isabella", "Israel Kamakawiwo'ole", "J Balvin", "J97", "JANK", "JENNIE",
  "JEON SOMI", "JIMMY NGUYỄN", "JISOO", "JMSN", "JVKE", "Jack Stauber", "Jaeheerino",
  "Jaithep Raroengjai", "James Alyn", "James Arthur", "Jamie Miller", "Jamnes Clive", "Jason Derulo",
  "Jason Derülo", "Jason Mraz", "Jay Chou", "Jayesslee", "Jeff Bernat", "Jennifer Lopez",
  "Jeremy Soule", "Jeremy Zucker", "Jessica Darrow", "Jessie Chiang", "Jessie J", "Jie Dao Ban", "Jiki",
  "Jocelyn Paramita", "Joel Adams", "Johann Pachelbel", "Johannes Johansson", "John K", "John Legend",
  "John Michael Howell", "John Newman", "John Powell", "Joji", "Joker Xue", "Jon Lajoie", "Jonas Blue",
  "Jordan Johansen", "Joseph Solomon", "Joseph Vincent", "Journey", "Judas Priest", "Juice WRLD",
  "Juky San", "Julia Wolf", "Juliana Chahayed", "Jung Kook", "Justin Bieber", "Justin Hurwitz",
  "Justin Timberlake", "Justine Skye", "K'NAAN", "K.Will", "KA$HDAMI", "KALEO", "KAROL G",
  "KAT CUNNING", "KENG HARIT", "KIM LONG", "KIỀU ANH", "KIỀU CHI", "KOTA the Friend", "Kadant",
  "Kairon", "Kali Uchis", "Kanye West", "Karrot", "Kasac", "Katie Sky", "Katie Sky ♫", "Katy Perry",
  "Kay Trần", "Keala Settle", "Kelly Clarkson", "Kendrick Lamar", "Kesha", "Kevin McLellan",
  "Kevindauroi", "Kha", "Khalid", "Khiêm", "Khói", "Khải", "Khổng Minh", "Kidz", "Kim Na-young", "Kina",
  "Kings Of Leon", "Kise Trần", "Kiss", "Klaus Badelt", "Kocchi no Kento", "Kohmi Hirose",
  "Kristen Bell", "Krix", "Kuana Torres Kahele", "Kudasaibeats", "Kurt Hugo Schneider", "Kuun Đức Nam",
  "Kygo", "L'Arc-en-Ciel", "L'Orchestra Numerique", "LANY", "LEEHI", "LIES Band", "LK", "LLusion",
  "LNGSHOT", "LOU HOÀNG", "LP", "LSD", "La La Land", "La Mano 1.9", "Lady Gaga", "Lah Pat",
  "Lam Trường", "Lamp", "Lana Del Rey", "Laufey", "Laurindo Almeida", "Lauv", "LeAnn Rimes",
  "League Of Legends", "League of Legends", "League of Legends Music", "Leah Marie Perez", "Lenka",
  "Leona Lewis", "Lewis Capaldi", "Li Yuanjie", "LiL Z", "Lia Ouyang Rusli", "Liana Flores", "Libianca",
  "LightKeys", "Lil Dicky", "Lil Mosey", "Lil Nas", "Lil Nas X", "Lil Peep", "Lil Pump", "Lil Wayne",
  "Lil Wuyn", "Lin-Manuel Miranda", "Ling Tosite Sigure", "Linh Phi", "Linkin Park", "Little Mix",
  "Loco", "Long Cao", "Long Nón Lá", "Long Phạm", "Lord Huron", "Lord Kael", "Lorde", "Loren Allred",
  "Los Retros", "Lost Frequencies", "Louis Tomlinson", "Lu", "Ludovico Einaudi", "Luis Fonsi",
  "Lukas Graham", "Lux", "Luxuyen", "LyLy", "Lyn Lapid", "Lynk Nguyen", "LÊ THIỆN HIẾU", "Lâm Bảo Ngọc",
  "Lân Nhã", "Lã.", "Lý Hải", "Lưu Hương Giang", "Lệ Quyên", "Lộn Xộn Band", "MAIQUINN", "MAYDAYs",
  "MC Fioti", "MC MONG", "MIIA", "MISS LUXURY", "MOMOLAND", "MONSTAR", "MYLINA", "Ma Ye", "Macklemore",
  "Madeon", "Madihu", "Madilyn Bailey", "Madison Beer", "Maes", "Magic System", "Maigo", "Major Lazer",
  "Maluma", "Manchester Orchestra", "Marcus Layton Mix", "Marian Hill", "Marianne Beaulieu", "Maroon 5",
  "Martin Garrix", "Marwa Loud", "Masaharu Fukuyama", "Masayuki Suzuki", "Matryoshka", "Matt Maltese",
  "Max Elto", "May Piano", "Meg", "Meghan Trainor", "Mei Kamino", "Mei Ying", "Meizar Safiq",
  "Melanie Martinez", "Mer", "Metro Boomin", "Michael Giacchino", "Michael Jackson",
  "Michael Learns To Rock", "Michelle Williams", "Michita", "Migos", "Miguel", "MiiNa",
  "Mika Nakashima", "Mike Perry", "Mike Posner", "Miki Matsubara", "Miles Away", "Milet", "Miley Cyrus",
  "Milky Chance", "Mindme", "Minh Huy", "Minh Vuong M4U", "Minh Đinh", "MinhHaiTran", "Minionn",
  "Mitski", "MiyaGi", "Miền Ký Ức Vol 14", "Mogli", "Moira Dela Torre", "Montell Fish", "Mood Listen",
  "Mr. T", "Muse", "MusicSLL", "Muộii", "Myla", "Myra Trần", "Måneskin", "Mỹ Linh", "Mỹ Tâm",
  "NAMNOIGI", "NB3 Hoài Bảo", "NCT WISH", "NDMT", "NF", "NHA", "NIKI", "NIT", "Na Ying", "NamDuc",
  "Namirin", "Naomi Scott", "Nathan Evans", "Neko Lê", "Nelly", "New West", "NewJeans", "Nguyenn",
  "Nguyên Hà", "Nguyễn Hùng", "Nguyễn Minh Xuân Ái", "Nguyễn Thương", "Nguyễn Trung Đức",
  "Ngô Lan Hương", "Ngắn", "Ngọc Dolil", "Ngọc Kara", "Như Việt", "Nick Strand", "Nicki Minaj", "Nico",
  "Niia", "Ninho", "Nirvana", "No Suits", "Nom Tunes", "Nostalgia Lab", "Novelbright", "Nujabes",
  "Nulbarich", "O Sen", "OAO", "ONE PIECE公式YouTubeチャンネル", "Obito", "Obrien Studio Ghibli",
  "Of Monsters and Men", "Ofenbach", "Olew", "Oliver Tree", "Olivia Dean", "Olivia Rodrigo",
  "Omar Apollo", "One Direction", "One Piece OST", "One Punch Man", "OneRepublic", "Orchestra Club",
  "Owl City", "P!nk", "P3GASUSS MIX", "PAR SG", "PARIS The Prince", "PARYS", "PC", "PONchet", "PVRIS",
  "Paiste42", "Paloma Faith", "Pamungkas", "Paramore", "Passenger",
  "Pastor Angela Abrams and Outpour Worship Assembly", "Patrick Watson", "Paul Partohap", "Peach Pit",
  "Peach Tree Rascals", "Peint", "PenQuinVilla Cee", "Penguin Piano", "Penny Tai", "Peppa Pig",
  "Perry Como", "Peso Pluma", "PewDiePie", "Phineas", "Phoebe Bridgers", "Phong Max", "PhucXp",
  "Pháo Northside", "Phí Phương Anh", "Phùng Khánh Linh", "Phúc Du", "Phương Ly", "Phương Ý", "Phạm Kỳ",
  "Phạm Nguyên Ngọc", "Phạm Trưởng", "PiXXiE", "Pinguini Tattici Nucleari", "Pink Floyd", "Pink Sweat$",
  "Pitbull", "Pixel Neko", "Pop Mage", "Pop Smoke", "Porter Robinson", "Powfu", "Praise Cats",
  "Prajakta Shukre", "Princess Chelsea", "QNT", "Qi Wei", "Qian Run", "Quang Vinh", "Quang Đăng Trần",
  "Queen", "Quinn", "Quốc Thiên", "R. City", "RADWIMPS", "RESCENE", "Radio Hamburg", "Radiohead",
  "Rae Sremmurd", "Rag'n'Bone Man", "Raphael", "Rascal Flatts", "Ravyn Lenae", "Red Hot Chili Peppers",
  "Red Velvet", "RedT", "Reddy", "Redfoo", "RedmanVids", "Regina Song", "Rema", "Remind", "Ren Ran",
  "Revel Day", "Rex Orange County", "Rhianne", "Richard Carter", "Rihanna", "Rimi Natsukawa",
  "Ritt Momney", "Rixton", "Roar", "Rob $tone", "Robin Schulz", "Robin Thicke", "Roddy Ricch", "Roga.",
  "Ronboogz", "Rude Boy", "Rudimental", "Rum", "Russ", "Ruth B.", "Ryan", "Ryan.B", "S.T Sơn Thạch",
  "SEANPOET", "SHAUN", "SIAMÉS", "SIVAN", "SOFY", "SOLIDSHERE", "SOUTHALID", "SOYOU",
  "ST.319 Entertainment", "STARSET", "SUNMI", "SZA", "Sabi", "Sabrina Carpenter", "Sad Puppy", "Saib",
  "Sam Smith", "Samuel Kim", "Sapientdream", "Sasha Alex Sloan", "Saweetie", "Scarlett Johansson",
  "Seafret", "Sean", "Sean Kingston", "Shaboozey", "Shakira", "Shaquees", "Shartnuss", "Shawn Mendes",
  "Shaya Zamora", "Shayne Ward", "She", "Shen Yicheng", "Shiloh Dynasty", "Shoti", "Shou Kousaka",
  "Si Nan", "Sia", "Siini", "Silence Wang", "Silentó", "Skylar Grey", "Song Dongye", "Song Thư",
  "Soothing Relaxation", "SoulShade Reworks", "Spandau Ballet", "Ssangmundong Children", "Stacey Ryan",
  "Stahl", "Stephen Sanchez", "Steve Lacy", "Sub Urban", "Sufjan Stevens", "Suni Hạ Linh", "Survivor",
  "Sylvan Esso", "System Of A Down", "Sáo", "T-Team", "T-ara", "T.R.I", "TAEYANG", "TAEYEON", "TAMA",
  "TIKATANA", "TIÊN COOKIE", "TK", "TLong", "TOMORROW", "TOULIVER", "TREASURE", "TRÍ", "TUẤN CRY",
  "TUẤN VÕ", "TWICE", "Tai Verdes", "TamKa PKL", "Tangerine Kitty", "Tani Yuuki", "Tanya Chua",
  "Tate McRae", "Taylor Swift", "TeA", "Tez", "Tez Cadey", "Thanh Bình", "Thanh Hưng", "The Beatles",
  "The Bird And The Bee", "The Black Eyed Peas", "The Calling", "The Cinematic Orchestra", "The Cure",
  "The Flob", "The Foundations", "The Fray", "The Girl Next Door", "The Itchyworms",
  "The Neighbourhood", "The Ninja Kidz", "The Oh Hellos", "The Palm Tree Boy", "The Ronettes",
  "The Script", "The Sheep", "The Uchpochmack", "The Vamps", "The Verve", "The Wall Nutszz",
  "The Walters", "The Weeknd", "TheFatRat", "Thhyke.", "Thiều Bảo Trâm", "Thái Đinh", "Thảo Ly",
  "Thảo Tâm", "Thế Anh Shinichi", "Thế Bảo", "Thịnh Suy", "Timbaland", "Tinh Hà Say Hi", "Tiên Tiên",
  "Tom Odell", "Tommee Profitt", "Tones And I", "Top Tik Tok", "Toto", "Touliver", "Tove Lo", "Trang",
  "Travis Scott", "Trevor Daniel", "Troy", "Troye Sivan", "Trungg I.U", "Trúc Nhân", "Trương Thảo Nhi",
  "Trần Mạnh Cường", "Trịnh Đình Quang", "Tsuki's Odyssey", "Tuyên", "Twenty One Pilots", "Tyga",
  "Tyla", "Tyler", "Tóc Tiên", "Tùng", "Tùng TeA", "Tăng Duy Tân", "Tạ Quang Thắng", "Tọi", "UMIE",
  "Uru", "Usher", "Uyen Linh", "Uğur Özvurmaz", "VIETNAM", "VLENDING 블렌딩", "VSTRA", "Vacations",
  "Vance Joy", "Vang Golden G", "Vanh", "Vegedream", "Vendredi sur Mer", "Verzache", "Vexento",
  "Vicetone", "Vicki DeLor", "Vincen García", "Viruss", "Vishal Bhardwaj", "Vivian Chow", "Việt Anh",
  "Vkv", "VoVanDuc", "Vong Sarom", "Vsoul", "Vy Oanh", "VyVy", "VŨ DUY KHÁNH", "VŨ PHỤNG TIÊN",
  "Vũ Đặng Quốc Việt", "Vương Anh Tú", "Vương Bình", "WHEE!", "WILLIS", "WILLOW", "Walk Off the Earth",
  "Wang Erlang", "Wang Feng", "Wang Jingwen", "Wang Jinlin", "Wang Junqi", "Wansentai", "Wen Yixin",
  "Westlife", "Why Don't We", "Will", "Winno", "Witt Lowry", "Wiz Khalifa", "Wonder Girls",
  "Wren Evans", "Written Duc", "Wxrdie", "XG", "XXXTENTACION", "Xomu", "Xu Jiahui", "YNW Melly",
  "Yael Naïm", "Yamê", "Yan Nguyễn", "Yang", "Yas", "Yasuharu Takanashi", "Yeat", "Yellow House",
  "Yin Ximian", "Yiruma", "Yong Anhh", "Yorushika", "Young Captain", "Young Thug", "Yoyo Sham", "Yuika",
  "Yuka", "Yumi Shizukusa", "Yuuri", "YẾN TATOO", "ZABO", "ZAYN", "Zack Tabudlo", "Zara", "Zedd",
  "Zella Day", "Zeng Zhaowei", "Zhang Zihao", "Zhao Fangjing", "Zhao Zhao", "Zhou San", "Zhou Shen",
  "Zion", "Ziv Zaifman", "Zooey Deschanel", "aimyon", "alex_g_offline", "ancient heiakim",
  "back number", "beabadoobee", "biosphere", "blackbear", "brent_biker", "chef's", "christina perri",
  "coke", "d4vd", "elijah woods", "fellow fellow", "fishy", "frad", "fvvk", "gnash", "h0n", "hard life",
  "hooligan.", "hqhuy", "iKON", "imase", "jimama", "keshi", "kim gun", "kis", "kobasolo",
  "macaroni enpitsu", "majiko", "marli", "marzuz", "michaubass", "midzuo", "mikeeysmind", "milet",
  "minami", "mj apanay (ft. aren park)", "movie ver.", "msmy", "natori", "nicotine", "opm.", "phankeo",
  "potsu", "reidenshi", "rhianne", "s0nder", "sakanaction", "sombr", "tama", "thuy", "tuki.",
  "twenty one pilots", "vaultboy", "wave to earth", "will.i.am", "wiv", "yama", "yanaginagi",
  "yebeibei_", "yedira", "yoonmirae", "zuiken", "Ân Ngờ", "Đan Trường", "Đinh Mạnh Ninh",
  "Đặng Thanh Tuyền", "Độ Mixi", "ĐỨC TRƯỜNG", "ឆន សុវណ្ណារាជ [ Lyrics Video ]", "『超かぐや姫 ! 』公式", "いつか",
  "お呪い", "さか", "すずめ", "ただ声一つ", "どうして", "まつり", "まふまふちゃんねる", "エミュレーション (mode:totonee)", "キラメキ", "シルエット",
  "シンデレラボーイ", "スパークル", "タイニーリトル・アジアンタム", "ノートンビート", "ヒカリアレ [アニメバージョン]", "プロポーズ", "ワンダーランズ×ショウタイム",
  "一青窈", "塞壬唱片-MSR", "好きだから。", "弾きこもり", "星云之音 - xingyun", "星團音樂", "有華", "本当だよ", "極楽RADIO", "楽音", "群青",
  "花束", "藤田麻衣子", "踊り子", "鬼ノ宴", "검정치마", "납뽁", "뎁트 (Dept)", "볼빨간사춘기", "에픽하이 Epik High", "ＥＭＯＪＩＬＯＦＩ ツ"
];

const MASTER_ARTIST_LIST = Array.from(new Set([
  ...VIETNAMESE_KNOWN,
  ...JAPANESE_ARTISTS,
  ...KOREAN_ARTISTS,
  ...Object.values(CHINESE_ARTIST_PINYIN),
  ...EXTENDED_ARTISTS
]));

const MASTER_ARTIST_MAP = new Map();
for (const a of MASTER_ARTIST_LIST) {
  if (a && !MASTER_ARTIST_MAP.has(a.toLowerCase())) {
    MASTER_ARTIST_MAP.set(a.toLowerCase(), a);
  }
}
// Ưu tiên tên chuẩn trong VIETNAMESE_KNOWN
for (const a of VIETNAMESE_KNOWN) {
  MASTER_ARTIST_MAP.set(a.toLowerCase(), a);
}

const VIETNAMESE_ARTIST_SET = new Set(VIETNAMESE_KNOWN.map(a => a.toLowerCase()));
const JAPANESE_ARTIST_SET = new Set(JAPANESE_ARTISTS.map(a => a.toLowerCase()));
const KOREAN_ARTIST_SET = new Set(KOREAN_ARTISTS.filter(a => a !== '1theK').map(a => a.toLowerCase()));
const CHINESE_PINYIN_VALUES = new Set(Object.values(CHINESE_ARTIST_PINYIN).map(a => a.toLowerCase()));

// Các kênh tổng hợp / nhà đài / hãng đĩa không phải tên ca sĩ hát chính
const AGGREGATOR_UPLOADER_REGEX = /^(?:love music|khang dzai|tpt music|brozone|bee •bee•|dung truong|ánh dương|anh duong|mưa\.|mua\.|muso|6th sense|vmas|vie channel(?:\s*-\s*music)?|htv2(?:\s*-\s*vie channel)?|vieon|datvietvac|giomuadongz|st\.?\s*319(?:\s*entertainment)?|metub(?:\s*network)?|yinyang\s*media|pops\s*music|zing\s*mp3|nhaccuatui|bhmedia|gut\s*label|spacespeakers(?:\s*label|\s*group)?|1thek(?:\s*\(.*?\))?|smtown|hybe\s*labels|jyp\s*entertainment|yg\s*entertainment|stone\s*music(?:\s*entertainment)?|starship\s*tv|kq\s*entertainment|cube\s*entertainment|warner\s*music(?:\s*vietnam)?|universal\s*music(?:\s*vietnam)?|sony\s*music(?:\s*vietnam)?|88rising|2see(?:\s*reaction)?|lofi\s*girl|chilledcow|cloudkid|proximity|trap\s*nation|bass\s*nation|ncs|nocopyrightsounds|suicidesheep|mrsuicidesheep|vevo|various\s*artists)$/iu;

function normalizeFullwidth(str) {
  if (!str) return '';
  return str
    .replace(/\u29F8/g, '/')
    .replace(/｜/g, '|')
    .replace(/＂/g, '"')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/：/g, ':')
    .replace(/＊/g, '*')
    .replace(/＜/g, '<')
    .replace(/＞/g, '>')
    .replace(/＼/g, '\\')
    .replace(/？/g, '?');
}

function stripOuterQuotes(str) {
  if (!str) return '';
  let s = str.trim();
  // Bỏ cặp nháy bao quanh toàn bộ chuỗi hoặc cụm từ độc lập nhưng giữ nguyên nháy đơn bên trong từ (Don't, I'm, Party's)
  s = s.replace(/^['"「『《【]+|['"」』》】]+$/g, '').trim();
  s = s.replace(/(?<![\p{L}\p{N}])['"]([^'"]+)['"](?![\p{L}\p{N}])/gu, '$1');
  s = s.replace(/"/g, '');
  return s.trim();
}

function toTitleCase(str) {
  if (!str) return '';
  return str.split(' ').map(w => {
    if (!w) return '';
    // Giữ nguyên định dạng từ có dấu nháy trong tiếng Anh như Don't, I'm, Party's
    const leadMatch = w.match(/^([(\[{]*)(.*)$/u);
    const prefix = leadMatch ? leadMatch[1] : '';
    const core = leadMatch ? leadMatch[2] : w;
    if (!core) return w;
    return prefix + core.charAt(0).toUpperCase() + core.slice(1).toLocaleLowerCase('vi-VN');
  }).join(' ');
}

// Bóc tách thông tin Producer (prod. X / prod by X / produced by X)
function stripProducerCredits(str) {
  if (!str) return { text: '', hadUnparenthesizedProd: false };
  let s = str;
  // 1. Dạng nằm trong ngoặc: (prod. Gaz), [Prod. by HINO]
  s = s.replace(/\s*[\(\[\{]\s*(?:prod\.?(?:\s+by)?|produced\s+by)\s+[^\)\]\}]+[\)\]\}]/giu, '');
  // 2. Dạng không ngoặc: prod. gaz, Prod. by HINO, produced by Kewtiie
  const unparenRegex = /\s+(?<![\p{L}\p{N}])(?:prod\.(?:\s*by)?|prod\s+by|produced\s+by)\s+[^()\[\]{}|]+$/iu;
  const hadUnparenthesizedProd = unparenRegex.test(s);
  s = s.replace(unparenRegex, '');
  return { text: s.trim(), hadUnparenthesizedProd };
}

function lookupChinesePinyin(str) {
  if (!str) return null;
  const lower = str.trim().toLowerCase();
  if (CHINESE_ARTIST_PINYIN[lower]) return CHINESE_ARTIST_PINYIN[lower];
  return null;
}

function isKnownArtist(str) {
  if (!str) return null;
  const trimmed = str.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  if (ARTIST_ALIASES[lower]) return ARTIST_ALIASES[lower];
  const cn = lookupChinesePinyin(trimmed);
  if (cn) return cn;

  for (const ap of ARTIST_PREFIX_MAP) {
    if (ap.match.test(trimmed) || (ap.looseMatch && ap.looseMatch.test(trimmed))) {
      return ap.artist;
    }
  }
  return MASTER_ARTIST_MAP.get(lower) || null;
}

function matchArtistPrefixWord(str) {
  if (!str) return null;
  const stripped = stripOuterQuotes(stripProducerCredits(str).text);
  const direct = isKnownArtist(stripped);
  if (direct) return direct;

  // Kiểm tra alias ở đầu chuỗi (vd: "nghiem tong x ...", "lý lữ ca ft ...", "Châu Kiệt Luân (Jay Chou)")
  for (const [alias, canonical] of Object.entries(ARTIST_ALIASES)) {
    if (alias.length >= 3) {
      const reg = new RegExp(`^${escapeRegExp(alias)}(?:\\s+(?:x|ft\\.?|feat\\.?|&|và|va)\\s+|[,\\/]|\\s*\\(|$)`, 'iu');
      if (reg.test(stripped)) return canonical;
    }
  }

  for (const [cnAlias, pinyin] of Object.entries(CHINESE_ARTIST_PINYIN)) {
    if (cnAlias.length >= 2) {
      const reg = new RegExp(`^${escapeRegExp(cnAlias)}(?:\\s+(?:x|ft\\.?|feat\\.?|&|và|va)\\s+|[,\\/]|\\s*\\(|$)`, 'iu');
      if (reg.test(stripped)) return pinyin;
    }
  }

  for (const k of MASTER_ARTIST_LIST) {
    if (k.length >= 3) {
      try {
        const reg = new RegExp(`^${escapeRegExp(k)}(?:(?![\\p{L}\\p{N}.])(?:\\s+(?:x|ft\\.?|feat\\.?|&|và|va)\\s+|[,\\/]|\\s*\\(|$))`, 'iu');
        if (reg.test(stripped)) return MASTER_ARTIST_MAP.get(k.toLowerCase()) || k;
      } catch (_) {}
    }
  }
  return null;
}

function resolvePrimaryArtist(artistStr) {
  if (!artistStr) return '';
  let s = normalizeFullwidth(artistStr);
  s = stripProducerCredits(s).text;
  s = s.replace(/(?<![\p{L}\p{N}])w\/n(?![\p{L}\p{N}])/giu, 'Wn');
  s = s.replace(/^[-–|/\s]+/, '').trim();

  // Kiểm tra alias toàn chuỗi trước khi cắt "//" (vd: "MCK // Nger")
  const wholeKnown = isKnownArtist(s);
  if (wholeKnown) return wholeKnown;

  s = s.split(/\s*\/{2,}\s*/)[0].trim();
  s = s.replace(/\s*\[.*?\]/g, '').trim();
  // Loại bỏ tên phiên âm phụ trong ngoặc đơn sau tên ca sĩ, vd: "Châu Kiệt Luân (Jay Chou)", "NewJeans (뉴진스)"
  s = s.replace(/\s*\([^()]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  // Loại bỏ chữ Hàn/Nhật/Trung đi kèm sau tên nghệ sĩ Latinh, vd: "aespa 에스파", "IVE 아이브"
  if (/[A-Za-z]/.test(s)) {
    s = s.replace(/\s+[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\u3040-\u30ff]+$/u, '').trim();
  }
  s = stripOuterQuotes(s);
  if (/^ac\/dc$/i.test(s)) return 'AC/DC';

  const directAfterClean = isKnownArtist(s);
  if (directAfterClean) return directAfterClean;

  const parts = s
    .split(/(\s+và\s+|\s+va\s+|\s+với\s+|\s+ft\.?\s+|\s+feat\.?\s+|\s+x\s+|\s+&\s+|\s*,\s*|\s+\/\s+)/iu)
    .map(p => p.trim())
    .filter(p => p && !/^(và|va|với|ft\.?|feat\.?|x|&|,|\/)$/iu.test(p));

  if (parts.length > 0) {
    const firstMatch = matchArtistPrefixWord(parts[0]);
    if (firstMatch) return firstMatch;
    if (parts[0].length >= 2 && !/^(official|channel|music|video|topic|various|artists)$/iu.test(parts[0])) {
      return isKnownArtist(parts[0]) || parts[0];
    }
  }

  for (const part of parts) {
    const known = matchArtistPrefixWord(part);
    if (known) return known;
  }

  return parts[0] || s;
}

function normalizeUploader(rawUploader = '') {
  let u = normalizeFullwidth(rawUploader || '').trim();
  if (!u) return { artist: '', isTopicChannel: false };

  // Kênh tự động của YouTube Music: "<Artist> - Topic"
  let isTopicChannel = false;
  if (/\s+-\s+topic$/i.test(u)) {
    u = u.replace(/\s+-\s+topic$/i, '').trim();
    isTopicChannel = true;
  }

  if (AGGREGATOR_UPLOADER_REGEX.test(u)) {
    return { artist: '', isTopicChannel: false };
  }

  const aliasMatch = isKnownArtist(u);
  if (aliasMatch) {
    return { artist: aliasMatch, isTopicChannel };
  }

  u = u
    .replace(/\s*(?:official\s*youtube\s*channel|official\s*channel|youtube\s*channel|official\s*music|official|channel|entertainment|music|label|records|studio|tv|network)\s*$/iu, '')
    .trim();

  if (!u || AGGREGATOR_UPLOADER_REGEX.test(u)) {
    return { artist: '', isTopicChannel: false };
  }

  return { artist: resolvePrimaryArtist(u), isTopicChannel };
}

function cleanRawNoise(str) {
  if (!str) return '';
  let s = normalizeFullwidth(str)
    .replace(/\.mp3$/i, '')
    .trim();

  // Chỉ xóa nhãn nhiễu ở đầu chuỗi như [MV], [FOCUS CAM], [Official Video], [Vietsub], [4K]... (không xóa tên nghệ sĩ)
  const leadingNoiseTag = /^\[(?:hd|4k|mv|m\/v|mv\s*hd(?:\s*1080p)?|official(?:\s*mv|\s*video|\s*audio)?|audio|lyrics?(?:\s*video)?|vietsub[^[\]]*|focus\s*cam|fancam|live[^[\]]*|performance[^[\]]*|special\s*clip|visualizer|karaoke|ost|teaser)\]\s*/iu;
  while (leadingNoiseTag.test(s)) {
    s = s.replace(leadingNoiseTag, '').trim();
  }
  return s;
}

function isJunkSegment(segment) {
  let s = (segment || '').trim();
  if (!s) return true;
  if (s.includes(' - ') || /\s*\/{2,}\s*/.test(s)) return false;

  const inner = s.replace(/^[\(\[\{【「]/, '').replace(/[\)\]\}】」]$/, '').trim();
  if (/^(?:official|mv|m[\/\\]?v|audio|visualizer|official\s*visualizer|lyrics?|mv\s*lyrics?|lyrics?\s*video|audio\s*version|performance|performance\s*video|mv\s*full|mv\s*hd|mv\s*hd\s*1080p|1080p|4k|hd|vietsub(?:\s*\+\s*pinyin|\s*\+\s*lyrics?)?|pinyin|slowed(?:\s*\+?\s*reverb)?|speed\s*up|sped\s*up|cukak|karaoke|beat|instrumental|focus\s*cam)$/iu.test(inner)) {
    return true;
  }
  if (/^(?:official|performance|live|special)\s+(?:music\s+video|m[\/\\]?v|audio|visualizer|lyrics?\s+video|audio\s+version|performance(?:\s+at\b.*)?|video|mv\s+full|stage|clip)$/iu.test(inner)) {
    return true;
  }
  if (/^(?:live\s+performance|live\s+at|rap\s*việt|anh\s*trai\s*"?say\s*hi"?|em\s*xinh\s*"?say\s*hi"?|chị\s*đẹp|anh\s*trai\s*vượt\s*ngàn\s*chông\s*gai|the\s*masked\s*singer|ca\s*sĩ\s*mặt\s*nạ)\b/iu.test(inner)) {
    return true;
  }
  if (/\[(?:performance|live|stage|audio|mv|mv\s*lyrics?|lyrics?|official|visualizer)\]/iu.test(s)) {
    return true;
  }
  if (inner.includes(',') && inner.split(/\s+/).length > 8 && /\b(buồn vui|gian khó|chia sẻ|sẻ chia|đã có anh|ở đây)\b/iu.test(inner)) {
    return true;
  }
  return false;
}

// Kiểm tra một mảnh cắt theo dấu " - " có phải thông tin phụ (Team HLV, Official MV, OST, Prod...) không
function isContextDashPart(part, totalParts) {
  const s = (part || '').trim();
  if (!s) return true;
  if (isJunkSegment(s)) return true;
  const inner = s.replace(/^[\(\[\{【「]/, '').replace(/[\)\]\}】」]$/, '').trim();
  if (/^(?:prod\.?(?:\s+by)?|produced\s+by)\s+/iu.test(inner)) return true;
  if (/^(?:ost|nhạc\s*phim)\b/iu.test(inner)) return true;
  if (totalParts >= 3 && /^team\s+[\p{L}\p{N}]/iu.test(inner)) return true;
  if (totalParts >= 3 && /^(?:rap\s*việt|anh\s*trai|em\s*xinh|chị\s*đẹp|tập\s*\d+|ep\.?\s*\d+)\b/iu.test(inner)) return true;
  return false;
}

// Dấu hiệu chắc chắn thuộc về Tên Bài Hát (không bao giờ là tên Ca sĩ)
function hasSongOnlyMarker(segment) {
  const s = (segment || '').trim();
  if (!s) return false;
  // Ngoặc chứa (remix), (cover), (live), (acoustic), (ost), (ft. ...), (visualizer), (mv), (audio), (lyrics)...
  if (/[\(\[\{][^\)\]\}]*\b(?:remix|cover|live|acoustic|demo|ost|visualizer|official|music\s*video|m\/v|mv|audio|lyrics?|vietsub|slowed|speed\s*up|sped\s*up|lofi|lo-fi|ver\.?|version|ft\.?|feat\.?)\b[^\)\]\}]*[\)\]\}]/iu.test(s)) {
    return true;
  }
  // Bọc trong dấu nháy đơn / nháy kép / ngoặc tên bài kiểu Á Đông: 'Vạn Lần', "Nàng", 《跳楼机》, 「...」
  if (/^['"「『《][^'"」』》]{1,80}['"」』》](?:\s*[\(\[\{].*[\)\]\}])?$/u.test(s)) {
    return true;
  }
  return false;
}

function cleanTrackTitle(titleStr) {
  let s = cleanRawNoise(titleStr);
  s = stripProducerCredits(s).text;

  // Xóa các ngoặc chứa thông tin video/phiên bản nhiễu nhưng GIỮ LẠI (Remix) / (Cover)
  s = s.replace(/\s*[\(\[\{【「][^\)\]\}】」]*\b(official|music\s*video|m[\/\\]?v|visualizer|audio|lyrics?|behind\s*the\s*scenes|performance|focus\s*cam|special\s*clip|dance\s*practice|4k|hd|1080p|vietsub|pinyin|slowed|speed\s*up|sped\s*up|album|track|cukak|low\s*cortisol\s*song|bộ\s*tứ\s*báo\s*thủ)\b[^\)\]\}】」]*[\)\]\}】」]/giu, '');
  // Xóa (ft. ...) / ft. ... khỏi tiêu đề
  s = s.replace(/\s*[\(\[\{]\s*(?:ft\.?|feat\.?|featuring)\s+[^\)\]\}]+[\)\]\}]/giu, '');
  s = s.replace(/\s+(?<![\p{L}\p{N}])(?:ft\.?|feat\.?|featuring)\s+[^()\[\]{}|]+$/giu, '');
  // Xóa đuôi nhiễu không ngoặc
  s = s.replace(/\s*(?<![\p{L}\p{N}])(official\s*(music\s*video|m[\/\\]?v|visualizer|audio|lyrics?(?:\s*video)?|video)?|music\s*video|m[\/\\]?v|visualizer|audio|lyrics?(?:\s*video)?|mv\s*lyrics?|video|vietsub|pinyin)\s*$/giu, '').trim();

  s = stripOuterQuotes(s);
  s = s.replace(/[\\/:*?"<>|]/g, ' ').trim();
  s = s.replace(/[\(\[\{【「\)\]\}】」]/g, ' ').trim();
  s = s.replace(/\s*[-–|/]+\s*$/, '').trim();
  s = s.replace(/\s+/g, ' ').trim();

  return toTitleCase(s);
}

function cleanArtistSegment(str) {
  if (!str) return '';
  let s = normalizeFullwidth(str);
  s = stripProducerCredits(s).text;
  s = s
    .replace(/^[-–|/\s]+/, '')
    .replace(/^\[(?:hd|4k|mv|mv\s*hd|audio)\]\s*/iu, '')
    .replace(/\s*[\(\[\{【「][^\)\]\}】」]*\b(official|mv|visualizer|audio|lyrics?|audio\s*version)\b[^\)\]\}】」]*[\)\]\}】」]/giu, '')
    .replace(/\s*(?<![\p{L}\p{N}])(lyrics?(?:\s*video)?|official|visualizer|audio|mv)\s*$/giu, '')
    .trim();
  return stripOuterQuotes(s);
}

function normCompare(str) {
  if (!str) return '';
  return normalizeFullwidth(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchesUploaderArtist(segment, uploaderArtist) {
  if (!segment || !uploaderArtist) return false;
  const segPrimary = resolvePrimaryArtist(cleanArtistSegment(segment));
  const nSeg = normCompare(segPrimary);
  const nUp = normCompare(uploaderArtist);
  if (!nSeg || !nUp) return false;
  return nSeg === nUp;
}

function hasArtistCollabConnector(str) {
  if (!str) return false;
  // Bỏ phần trong ngoặc trước khi xét dấu kết hợp ca sĩ
  const outsideParens = str.replace(/[\(\[\{][^\)\]\}]*[\)\]\}]/g, ' ');
  return /\s+(?:x|&|và|ft\.?|feat\.?)\s+/iu.test(outsideParens);
}

function looksLikeUnaccentedVietnamese(str) {
  if (!str) return false;
  const words = str.toLowerCase().split(/\s+/);
  const vnMarkers = new Set([
    'anh', 'em', 'khong', 'nhung', 'nguoi', 'yeu', 'mot', 'cua', 'trong',
    'ngay', 'dem', 'buon', 'nho', 'chuyen', 'minh', 'thap', 'phai', 'dung',
    'biet', 'lam', 'sao', 'qua', 'roi', 'van', 'lan', 'nang', 'tinh', 'dau',
    'mua', 'doi', 'tim', 've', 'di', 'co', 'la', 'va', 'tu'
  ]);
  let hits = 0;
  for (const w of words) {
    if (vnMarkers.has(w)) hits++;
  }
  return hits >= 2;
}

function applyGenreAndPrefix(titleCandidate, artistCandidate, extraMeta = {}) {
  let finalArtist = resolvePrimaryArtist(artistCandidate);
  let finalPrefix = null;
  let finalGenre = null;

  const combinedCheck = `${extraMeta.rawTitle || ''} ${titleCandidate} ${finalArtist} ${(extraMeta.videoTags || []).join(' ')}`;

  // 1. Kiểm tra Jay Chou
  for (const p of JAY_CHOU_PATTERNS) {
    if (p.test(`${extraMeta.rawTitle || ''} ${finalArtist}`)) {
      finalPrefix = 'CHINA';
      finalGenre = 'CHINA';
      finalArtist = 'Jay Chou';
      break;
    }
  }

  // 2. Kiểm tra từ điển Ca sĩ Trung Quốc Pinyin
  if (!finalPrefix) {
    const cnArtist = lookupChinesePinyin(finalArtist);
    if (cnArtist || CHINESE_PINYIN_VALUES.has(finalArtist.toLowerCase())) {
      finalArtist = cnArtist || finalArtist;
      finalPrefix = 'CHINA';
      finalGenre = 'CHINA';
    }
  }

  // 3. Kiểm tra 43 Tiền tố Ca sĩ đặc thù
  if (!finalPrefix) {
    for (const ap of ARTIST_PREFIX_MAP) {
      if (ap.match.test(finalArtist) || (ap.looseMatch && ap.looseMatch.test(finalArtist))) {
        finalPrefix = ap.prefix;
        finalGenre = ap.genre;
        finalArtist = ap.artist;
        break;
      }
    }
  }

  // 4. Xác định theo Quốc gia / Ngôn ngữ
  if (!finalPrefix) {
    const lowerArtist = finalArtist.toLowerCase();
    const textSample = `${titleCandidate} ${finalArtist}`;

    if (KOREAN_ARTIST_SET.has(lowerArtist)) {
      finalPrefix = 'KOREA';
      finalGenre = 'KOREA';
    } else if (JAPANESE_ARTIST_SET.has(lowerArtist)) {
      finalPrefix = 'JAPAN';
      finalGenre = 'JAPAN';
    } else if (VIETNAMESE_ARTIST_SET.has(lowerArtist)) {
      finalPrefix = 'VIE';
      finalGenre = 'VIE';
    } else if (/[\u3040-\u30ff]/.test(textSample)) {
      finalPrefix = 'JAPAN';
      finalGenre = 'JAPAN';
    } else if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(textSample)) {
      finalPrefix = 'KOREA';
      finalGenre = 'KOREA';
    } else if (
      /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/iu.test(combinedCheck) ||
      looksLikeUnaccentedVietnamese(titleCandidate)
    ) {
      finalPrefix = 'VIE';
      finalGenre = 'VIE';
    } else if (/[\u4e00-\u9fa5]/.test(textSample)) {
      finalPrefix = 'CHINA';
      finalGenre = 'CHINA';
    } else {
      finalPrefix = 'ENG';
      finalGenre = 'ENG';
    }
  }

  return {
    prefix: finalPrefix,
    title: titleCandidate,
    artist: finalArtist || 'Various Artists',
    genre: finalGenre,
    filename: `[${finalPrefix}] ${titleCandidate}.mp3`
  };
}

function parseYouTubeTrack(rawTitle, rawUploader = '', extraMeta = {}) {
  const { artist: uploaderArtist, isTopicChannel } = normalizeUploader(rawUploader);

  // Nếu YouTube Music có sẵn track + artist chuẩn (không chứa ' - ' hay nhãn nhiễu)
  if (extraMeta.ytTrack && extraMeta.ytArtist && !extraMeta.ytTrack.includes(' - ')) {
    const cleanYtTitle = cleanTrackTitle(extraMeta.ytTrack);
    const cleanYtArtist = resolvePrimaryArtist(extraMeta.ytArtist);
    if (cleanYtTitle && cleanYtArtist) {
      return applyGenreAndPrefix(cleanYtTitle, cleanYtArtist, { ...extraMeta, rawTitle });
    }
  }

  const s = cleanRawNoise(rawTitle);

  // 1. Tách theo pipe |
  let segments = [];
  if (s.includes('|')) {
    segments = s.split('|').map(p => p.trim()).filter(p => !isJunkSegment(p));
    if (segments.length === 0) segments = [s.split('|')[0].trim()];
  } else {
    segments = [s];
  }

  let artistCandidate = '';
  let titleCandidate = '';
  let ambiguousPair = null;

  // Ưu tiên 1: Nếu segment 0 có " - " hoặc " // " (và không phải nguyên cụm nghệ danh kiểu "Jack - J97 | Thiên Lý Ơi")
  const firstSeg = segments[0] || '';
  const firstSegIsSingleArtist = segments.length >= 2 && Boolean(isKnownArtist(cleanArtistSegment(firstSeg)));
  if (!firstSegIsSingleArtist && (firstSeg.includes(' - ') || /\s*\/{2,}\s*/.test(firstSeg))) {
    let target = firstSeg;
    if (/\s*\/{2,}\s*/.test(target) && !target.includes(' - ')) {
      target = target.replace(/\s*\/{2,}\s*/, ' - ');
    }
    const rawParts = target.split(' - ').map(p => p.trim()).filter(Boolean);
    const filteredParts = rawParts.filter(p => !isContextDashPart(p, rawParts.length));
    const parts = filteredParts.length >= 2 ? filteredParts : rawParts;

    if (parts.length === 1 && segments.length >= 2) {
      segments[0] = parts[0];
    } else if (parts.length >= 2) {
      const rawLeft = parts[0];
      const rawRight = parts.slice(1).join(' - ');

      const leftProdInfo = stripProducerCredits(rawLeft);
      const rightProdInfo = stripProducerCredits(rawRight);

      const cleanLeft = cleanArtistSegment(leftProdInfo.text);
      const cleanRight = cleanArtistSegment(rightProdInfo.text);

      if ((!cleanRight || isJunkSegment(rawRight)) && segments.length >= 2) {
        segments[0] = cleanLeft;
      } else if (/^from\s+/iu.test(rawRight)) {
        titleCandidate = rawLeft;
        const matchFrom = rawRight.match(/^from\s+([^:]+)/iu);
        artistCandidate = matchFrom ? matchFrom[1].trim() : uploaderArtist;
      } else {
        const leftIsSong = hasSongOnlyMarker(rawLeft);
        const rightIsSong = hasSongOnlyMarker(rawRight);

        const leftMatchesUp = matchesUploaderArtist(cleanLeft, uploaderArtist);
        const rightMatchesUp = matchesUploaderArtist(cleanRight, uploaderArtist);

        const leftPrimary = resolvePrimaryArtist(cleanLeft);
        const rightPrimary = resolvePrimaryArtist(cleanRight);
        const leftKnown = matchArtistPrefixWord(cleanLeft) || isKnownArtist(leftPrimary);
        const rightKnown = matchArtistPrefixWord(cleanRight) || isKnownArtist(rightPrimary);

        const leftCollab = hasArtistCollabConnector(leftProdInfo.text);
        const rightCollab = hasArtistCollabConnector(rightProdInfo.text);

        if (leftIsSong && !rightIsSong) {
          titleCandidate = rawLeft;
          artistCandidate = rightKnown || (uploaderArtist && isKnownArtist(uploaderArtist)) || rightPrimary;
        } else if (rightIsSong && !leftIsSong) {
          artistCandidate = leftKnown || (uploaderArtist && isKnownArtist(uploaderArtist)) || leftPrimary;
          titleCandidate = rawRight;
        } else if (leftMatchesUp && !rightMatchesUp) {
          artistCandidate = leftKnown || uploaderArtist || leftPrimary;
          titleCandidate = rawRight;
        } else if (rightMatchesUp && !leftMatchesUp) {
          titleCandidate = rawLeft;
          artistCandidate = rightKnown || uploaderArtist || rightPrimary;
        } else if (leftKnown && !rightKnown) {
          artistCandidate = leftKnown;
          titleCandidate = rawRight;
        } else if (rightKnown && !leftKnown) {
          titleCandidate = rawLeft;
          artistCandidate = rightKnown;
        } else if (rightProdInfo.hadUnparenthesizedProd && !leftProdInfo.hadUnparenthesizedProd) {
          // Dạng phổ biến indie/rap Việt: "tên bài - nghệ sĩ prod. producer"
          titleCandidate = rawLeft;
          artistCandidate = rightKnown || (uploaderArtist && isKnownArtist(uploaderArtist)) || rightPrimary;
        } else if (rightCollab && !leftCollab) {
          titleCandidate = rawLeft;
          artistCandidate = rightPrimary;
        } else if (leftCollab && !rightCollab) {
          artistCandidate = leftPrimary;
          titleCandidate = rawRight;
        } else if (uploaderArtist && isKnownArtist(uploaderArtist)) {
          // Kênh chính chủ của nghệ sĩ đã biết đăng bài dùng nghệ danh phụ
          titleCandidate = rawLeft;
          artistCandidate = isKnownArtist(uploaderArtist);
        } else {
          // Mặc định tạm thời Artist - Title, nhưng đánh dấu để đối chiếu iTunes nếu cả 2 chưa rõ
          artistCandidate = leftPrimary;
          titleCandidate = rawRight;
          if (!leftKnown && !rightKnown) {
            ambiguousPair = { left: cleanTrackTitle(rawLeft), right: cleanTrackTitle(rawRight), rawLeft, rawRight };
          }
        }
      }
    }
  }

  // Ưu tiên 2: Nếu chưa có và có nhiều segment phân cách bởi "|"
  if (!titleCandidate && segments.length >= 2) {
    const p0 = segments[0];
    const p1 = segments[1];

    const cleanP0 = cleanArtistSegment(p0);
    const cleanP1 = cleanArtistSegment(p1);

    const p0Primary = resolvePrimaryArtist(cleanP0);
    const p1Primary = resolvePrimaryArtist(cleanP1);
    const p0Known = matchArtistPrefixWord(cleanP0) || isKnownArtist(p0Primary);
    const p1Known = matchArtistPrefixWord(cleanP1) || isKnownArtist(p1Primary);
    const p1HasCollab = hasArtistCollabConnector(p1);

    if (matchesUploaderArtist(cleanP1, uploaderArtist) || p1Known || p1HasCollab) {
      titleCandidate = p0;
      artistCandidate = p1Known || p1Primary || cleanP1;
    } else if (matchesUploaderArtist(cleanP0, uploaderArtist) || p0Known) {
      artistCandidate = p0Known || p0Primary || cleanP0;
      titleCandidate = p1;
    } else {
      titleCandidate = p0;
      artistCandidate = p1Primary || cleanP1;
    }
  }

  // Ưu tiên 3: Không có " - " và "|", kiểm tra dạng K-Pop / MV: Artist 'Title' MV
  if (!titleCandidate) {
    const singleSeg = segments[0] || s;
    const quotedMatch = singleSeg.match(/^(.+?)\s+['"「『《]([^'"」』》]{2,80})['"」』》]/u);
    if (quotedMatch) {
      const maybeArtist = resolvePrimaryArtist(cleanArtistSegment(quotedMatch[1]));
      const known = matchArtistPrefixWord(maybeArtist) || (matchesUploaderArtist(maybeArtist, uploaderArtist) ? uploaderArtist : null);
      if (known) {
        artistCandidate = known;
        titleCandidate = quotedMatch[2];
      }
    }
  }

  // Fallback cuối
  if (!titleCandidate) {
    titleCandidate = segments[0] || s;
    artistCandidate = uploaderArtist;
  }

  if (!artistCandidate) {
    artistCandidate = (isTopicChannel && uploaderArtist) ? uploaderArtist : (uploaderArtist || 'Various Artists');
  }

  const cleanedTitle = cleanTrackTitle(titleCandidate);
  const result = applyGenreAndPrefix(cleanedTitle, artistCandidate, { ...extraMeta, rawTitle });
  if (ambiguousPair) {
    result._ambiguousPair = ambiguousPair;
  }
  return result;
}

function getCountryByGenre(genre, prefix, title) {
  const p = (prefix || genre || '').toUpperCase();
  if (['VIE', 'MTP', 'VŨ', 'VU', 'MCK', 'J97', 'ĐEN', 'JUSTATEE', 'WN', '1NG', 'LYLY', 'TRUNG QUÂN', 'TRUNG QUAN', 'TRÚC NHÂN', 'TRUC NHAN', 'MIXI', 'AMEE', 'MIN', 'MR. SIRO', 'THẮNG', 'DA LAB'].includes(p)) return 'VN';
  if (['ENG', 'ENGLISH', 'TAYLOR SWIFT', 'BILLIE EILISH', 'BRUNO MARS', 'ALAN WALKER', 'JB', 'KATY PERRY', 'ARIANA GRANDE', 'MAROON 5', 'ED SHEERAN', 'THE WEEKND', 'COLDPLAY', 'IMAGINE DRAGONS', 'DEAMN', 'JOHNK', 'MICHAEL JACKSON', 'ADELE', 'EMINEM', 'XXXTENTACION', 'THE CHAINSMOKERS', 'OLIVIA RODRIGO', 'AVRIL LAVIGNE', 'NF', 'SAM SMITH', 'WAVETOEARTH', 'CAVETOWN'].includes(p)) return 'US';
  if (['JAPAN', 'ADO'].includes(p)) return 'JP';
  if (['KOREA'].includes(p)) return 'KR';
  if (['CHINA'].includes(p)) return 'TW';
  if (['SPAIN', 'SPANISH'].includes(p)) return 'ES';
  if (['FRENCH'].includes(p)) return 'FR';
  if (['RUSSIA'].includes(p)) return 'RU';
  if (['THAI'].includes(p)) return 'TH';
  if (['CHILL', 'LOFI'].includes(p)) {
    if (/[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/iu.test(title || '')) return 'VN';
    return 'US';
  }
  return 'VN';
}

function queryITunesList(term, country, limit = 5) {
  return new Promise((resolve) => {
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term) + '&country=' + country + '&entity=song&limit=' + limit;
    const req = https.get(url, { headers: { 'User-Agent': 'MusicMetadataResolver/2.0' }, timeout: 4000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve(Array.isArray(json.results) ? json.results : []);
        } catch (_) {
          resolve([]);
        }
      });
    });
    req.on('error', () => resolve([]));
    req.on('timeout', () => { req.destroy(); resolve([]); });
  });
}

// Chỉ nhận kết quả iTunes khi tên bài thực sự khớp (tránh lấy nhầm bài cover ngẫu nhiên)
async function searchITunesArtistByTitle(title, country) {
  const results = await queryITunesList(title, country, 10);
  const nTitle = normCompare(title);
  if (!nTitle) return null;

  if (country === 'JP') {
    for (const r of results) {
      const nTrack = normCompare(cleanTrackTitle(r.trackName || ''));
      if (nTrack === nTitle || nTrack.startsWith(nTitle + ' ')) {
        const art = r.artistName || '';
        if (JAPANESE_ARTIST_SET.has(art.toLowerCase()) || /[\u3040-\u30ff\u4e00-\u9fa5]/.test(art)) {
          return { title: r.trackName, artist: r.artistName };
        }
      }
    }
    return null;
  }

  if (country === 'KR') {
    for (const r of results) {
      const nTrack = normCompare(cleanTrackTitle(r.trackName || ''));
      if (nTrack === nTitle || nTrack.startsWith(nTitle + ' ')) {
        const art = r.artistName || '';
        if (KOREAN_ARTIST_SET.has(art.toLowerCase()) || /[\uac00-\ud7af]/.test(art)) {
          return { title: r.trackName, artist: r.artistName };
        }
      }
    }
    return null;
  }

  for (const r of results) {
    const nTrack = normCompare(cleanTrackTitle(r.trackName || ''));
    if (nTrack === nTitle || nTrack.startsWith(nTitle + ' ')) {
      return { title: r.trackName, artist: r.artistName };
    }
  }
  return null;
}

// Đối chiếu cặp (left, right) mơ hồ với iTunes để xác định bên nào là Title, bên nào là Artist
async function disambiguatePairViaITunes(left, right, country) {
  const results = await queryITunesList(`${left} ${right}`, country, 5);
  const nLeft = normCompare(left);
  const nRight = normCompare(right);
  if (!nLeft || !nRight) return null;

  for (const r of results) {
    const nTrack = normCompare(cleanTrackTitle(r.trackName || ''));
    const nArtist = normCompare(resolvePrimaryArtist(r.artistName || ''));

    const trackMatchesLeft = nTrack === nLeft || nTrack.startsWith(nLeft + ' ');
    const artistMatchesRight = nArtist === nRight || nArtist.includes(nRight) || nRight.includes(nArtist);
    if (trackMatchesLeft && artistMatchesRight) {
      return { title: left, artist: resolvePrimaryArtist(r.artistName) || right };
    }

    const trackMatchesRight = nTrack === nRight || nTrack.startsWith(nRight + ' ');
    const artistMatchesLeft = nArtist === nLeft || nArtist.includes(nLeft) || nLeft.includes(nArtist);
    if (trackMatchesRight && artistMatchesLeft) {
      return { title: right, artist: resolvePrimaryArtist(r.artistName) || left };
    }
  }
  return null;
}

// Đọc metadata và streams hiện có trong file MP3 qua ffprobe
function readExistingTags(filePath) {
  try {
    const stdout = execFileSync('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ], { encoding: 'utf8' });
    const parsed = JSON.parse(stdout);
    const rawTags = (parsed && parsed.format && parsed.format.tags) || {};
    const tags = {};
    for (const [k, v] of Object.entries(rawTags)) {
      tags[k] = v;
      tags[k.toLowerCase()] = v;
    }
    tags._hasImageStream = Boolean(parsed && parsed.streams && parsed.streams.some(s => s.codec_type === 'video'));
    return tags;
  } catch (_) {
    return {};
  }
}

// Đọc file .info.json do yt-dlp xuất ra (nếu có)
function readYtDlpInfoJson(mp3Path) {
  const baseNoExt = mp3Path.replace(/\.mp3$/i, '');
  const candidates = [`${baseNoExt}.info.json`];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const info = JSON.parse(fs.readFileSync(p, 'utf8'));
        return { info, jsonPath: p };
      } catch (_) {}
    }
  }
  return null;
}

// Kiểm tra xem một file đã có [PREFIX] có bị lỗi đảo tên / dính rác từ lần chạy cũ không
function isBrokenPrefixedFile(rawBody, rawArtist) {
  if (!rawBody) return false;
  // Title còn dính "prod. ..."
  if (/(?<![\p{L}\p{N}])(?:prod\.|prod\s+by|produced\s+by)\s+/iu.test(rawBody)) return true;
  // Title còn dính " - " kèm Team HLV hoặc nghệ sĩ đã biết
  if (rawBody.includes(' - ')) {
    const subParts = rawBody.split(' - ').map(p => p.trim()).filter(Boolean);
    if (subParts.some(p => /^team\s+/iu.test(p) || Boolean(isKnownArtist(p)))) return true;
  }
  // Artist bị dính dấu hiệu của bài hát như (remix), (cover), (mv), prod. ...
  if (hasSongOnlyMarker(rawArtist) || /(?<![\p{L}\p{N}])(?:prod\.|prod\s+by|produced\s+by)\s+/iu.test(rawArtist)) {
    return true;
  }
  // Title thực chất là nghệ danh/ca sĩ đã biết trong khi Artist không phải ca sĩ đã biết
  const bodyClean = stripProducerCredits(rawBody).text;
  if (isKnownArtist(bodyClean) && rawArtist && !isKnownArtist(rawArtist)) {
    return true;
  }
  return false;
}

// Phân tích và gán chuẩn Metadata & Prefix cho file
function analyzeFile(filename, existingTags = {}, ytInfo = null) {
  const rawArtistTag = (existingTags.artist || '').trim();

  // Nếu có .info.json trực tiếp từ yt-dlp -> dùng dữ liệu gốc chính xác tuyệt đối từ YouTube
  if (ytInfo) {
    const rawYtTitle = ytInfo.fulltitle || ytInfo.title || filename.replace(/\.mp3$/i, '');
    const rawYtUploader = ytInfo.uploader || ytInfo.channel || rawArtistTag;
    const ytArtist = ytInfo.artist || (Array.isArray(ytInfo.artists) && ytInfo.artists[0]) || '';
    const ytTrack = ytInfo.track || '';
    const videoTags = Array.isArray(ytInfo.tags) ? ytInfo.tags : [];
    return parseYouTubeTrack(rawYtTitle, rawYtUploader, {
      ytArtist,
      ytTrack,
      videoTags,
      rawTitle: rawYtTitle
    });
  }

  const prefixMatch = filename.match(/^\[([^\[\]]+)\]\s*(.*)\.mp3$/i);
  const rawPrefix = prefixMatch ? prefixMatch[1].trim() : null;
  const validPrefixEntry = rawPrefix ? VALID_PREFIX_LOOKUP.get(rawPrefix.toLowerCase()) : null;
  const rawBody = prefixMatch ? prefixMatch[2] : filename.replace(/\.mp3$/i, '');

  // Nếu file đã có [PREFIX] hợp lệ của thư viện Google Drive
  if (validPrefixEntry) {
    // Tự động sửa lại nếu phát hiện file từng bị đảo ngược Title <-> Artist hoặc dính "Prod." / "Team ..."
    if (isBrokenPrefixedFile(rawBody, rawArtistTag)) {
      const reconstructed = rawArtistTag ? `${rawArtistTag} - ${rawBody}` : rawBody;
      return parseYouTubeTrack(reconstructed, '');
    }

    // Kiểm tra Jay Chou trên file đã có prefix
    for (const p of JAY_CHOU_PATTERNS) {
      if (p.test(`${rawBody} ${rawArtistTag}`)) {
        return {
          prefix: 'CHINA',
          artist: 'Jay Chou',
          genre: 'CHINA',
          title: cleanTrackTitle(rawBody)
        };
      }
    }

    if (validPrefixEntry.ap) {
      return {
        prefix: validPrefixEntry.ap.prefix,
        artist: validPrefixEntry.ap.artist,
        genre: validPrefixEntry.ap.genre,
        title: cleanTrackTitle(rawBody)
      };
    }

    let normalizedArtist = resolvePrimaryArtist(rawArtistTag) || 'Various Artists';
    const cnPinyin = lookupChinesePinyin(normalizedArtist);
    if (cnPinyin) {
      return {
        prefix: 'CHINA',
        artist: cnPinyin,
        genre: 'CHINA',
        title: cleanTrackTitle(rawBody)
      };
    }

    // Kiểm tra nếu normalizedArtist thuộc danh sách 43 ca sĩ có prefix riêng (trừ CHILL / LOFI giữ nguyên)
    const keepMoodPrefix = ['CHILL', 'LOFI', 'LOL'].includes(validPrefixEntry.prefix.toUpperCase());
    if (!keepMoodPrefix) {
      for (const ap of ARTIST_PREFIX_MAP) {
        if (ap.match.test(normalizedArtist) || (ap.looseMatch && ap.looseMatch.test(normalizedArtist))) {
          return {
            prefix: ap.prefix,
            artist: ap.artist,
            genre: ap.genre,
            title: cleanTrackTitle(rawBody)
          };
        }
      }
    }

    return {
      prefix: validPrefixEntry.prefix,
      artist: normalizedArtist,
      genre: validPrefixEntry.genre,
      title: cleanTrackTitle(rawBody)
    };
  }

  // File mới tải từ yt-dlp (bao gồm cả video có nhãn đầu như [MV], [FOCUS CAM], [Vietsub]...)
  return parseYouTubeTrack(filename, rawArtistTag);
}

function cleanupInfoJsonFiles(targetDir) {
  try {
    const leftovers = fs.readdirSync(targetDir).filter(f => f.endsWith('.info.json'));
    for (const jf of leftovers) {
      try { fs.unlinkSync(path.join(targetDir, jf)); } catch (_) {}
    }
  } catch (_) {}
}

// Xử lý toàn bộ thư mục nhạc
async function processFolder(targetDir) {
  console.log('===================================================================');
  console.log('   TỰ ĐỘNG CHUẨN HOÁ TÊN FILE & METADATA (ARTIST, GENRE, TITLE)   ');
  console.log('   (CHỈ GIỮ TITLE, ARTIST, GENRE - LOẠI BỎ ALBUM, DATE, COVER ART) ');
  console.log('===================================================================');
  console.log(`Thư mục xử lý: ${targetDir}\n`);

  if (!fs.existsSync(targetDir)) {
    console.error(`[!] Không tìm thấy thư mục: ${targetDir}`);
    return;
  }

  const files = fs.readdirSync(targetDir).filter(f => f.toLowerCase().endsWith('.mp3') && !f.startsWith('__temp_'));
  if (files.length === 0) {
    cleanupInfoJsonFiles(targetDir);
    console.log('[!] Không có file MP3 nào trong thư mục.');
    return;
  }

  console.log(`Tìm thấy ${files.length} file MP3 cần kiểm tra và chuẩn hoá.\n`);

  let successCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const srcPath = path.join(targetDir, f);
    const existingTags = readExistingTags(srcPath);
    const ytInfoBundle = readYtDlpInfoJson(srcPath);
    let resolved = analyzeFile(f, existingTags, ytInfoBundle ? ytInfoBundle.info : null);

    // Nếu cặp (Left - Right) chưa rõ ai là ca sĩ, đối chiếu nhanh với iTunes
    if (resolved._ambiguousPair) {
      const { left, right } = resolved._ambiguousPair;
      const country = getCountryByGenre(resolved.genre, resolved.prefix, `${left} ${right}`);
      try {
        const verified = await disambiguatePairViaITunes(left, right, country);
        if (verified) {
          resolved = applyGenreAndPrefix(cleanTrackTitle(verified.title), verified.artist);
        }
      } catch (_) {}
    }

    resolved.artist = resolvePrimaryArtist(resolved.artist) || 'Various Artists';

    // Nếu artist là generic hoặc Unknown, thử tra cứu iTunes (chỉ nhận khi khớp đúng tên bài)
    if (!resolved.artist || /^(various artists|various|unknown|lo-fi music|official)$/i.test(resolved.artist)) {
      const country = getCountryByGenre(resolved.genre, resolved.prefix, resolved.title);
      try {
        const itunes = await searchITunesArtistByTitle(resolved.title, country);
        if (itunes && itunes.artist) {
          resolved = applyGenreAndPrefix(resolved.title, resolvePrimaryArtist(itunes.artist));
        }
      } catch (_) {}
    }

    const newFilename = `[${resolved.prefix}] ${resolved.title}.mp3`;
    const tempPath = path.join(targetDir, `__temp_${Date.now()}_${i}.mp3`);
    const dstPath = path.join(targetDir, newFilename);

    const hasAlbum = Boolean(existingTags.album || existingTags.album_artist);
    const hasDate = Boolean(existingTags.date || existingTags.year || existingTags.tdrc || existingTags.tyer);
    const hasCover = Boolean(existingTags._hasImageStream);

    if (f === newFilename &&
        existingTags.title === resolved.title &&
        existingTags.artist === resolved.artist &&
        existingTags.genre === resolved.genre &&
        !hasAlbum &&
        !hasDate &&
        !hasCover) {
      if (ytInfoBundle && ytInfoBundle.jsonPath) {
        try { fs.unlinkSync(ytInfoBundle.jsonPath); } catch (_) {}
      }
      if (ytInfoBundle && ytInfoBundle.info && ytInfoBundle.info.id) {
        saveDownloadedVideoId(ytInfoBundle.info.id, f);
      }
      console.log(`[${i + 1}/${files.length}] [✓ Đã chuẩn] "${f}" (Artist: ${resolved.artist} | Genre: ${resolved.genre})`);
      skippedCount++;
      continue;
    }

    console.log(`[${i + 1}/${files.length}] Đang xử lý: "${f}"`);
    console.log(`   -> Tên mới : "${newFilename}"`);
    console.log(`   -> Artist  : "${resolved.artist}"`);
    console.log(`   -> Genre   : "${resolved.genre}"`);
    console.log(`   -> Title   : "${resolved.title}"`);

    try {
      execFileSync('ffmpeg', [
        '-i', srcPath,
        '-map', '0:a',
        '-map_metadata', '-1',
        '-metadata', `title=${resolved.title}`,
        '-metadata', `artist=${resolved.artist}`,
        '-metadata', `genre=${resolved.genre}`,
        '-c', 'copy',
        '-id3v2_version', '3',
        tempPath,
        '-y'
      ], { stdio: 'ignore' });

      fs.unlinkSync(srcPath);
      if (ytInfoBundle && ytInfoBundle.jsonPath) {
        try { fs.unlinkSync(ytInfoBundle.jsonPath); } catch (_) {}
      }

      let finalDstPath = dstPath;
      let counter = 1;
      while (fs.existsSync(finalDstPath) && finalDstPath.toLowerCase() !== srcPath.toLowerCase()) {
        const ext = path.extname(newFilename);
        const base = newFilename.slice(0, -ext.length);
        finalDstPath = path.join(targetDir, `${base} (${counter})${ext}`);
        counter++;
      }
      fs.renameSync(tempPath, finalDstPath);
      if (ytInfoBundle && ytInfoBundle.info && ytInfoBundle.info.id) {
        saveDownloadedVideoId(ytInfoBundle.info.id, path.basename(finalDstPath));
      }

      console.log(`   [✓] Chuẩn hoá thành công!\n`);
      successCount++;
    } catch (err) {
      console.error(`   [!] Lỗi khi ghi ID3 tags cho file: ${f}`, err.message);
      if (fs.existsSync(tempPath)) {
        try { fs.unlinkSync(tempPath); } catch (_) {}
      }
      errorCount++;
    }
  }

  cleanupInfoJsonFiles(targetDir);

  console.log('===================================================================');
  console.log(`[✓] HOÀN TẤT: ${successCount} cập nhật | ${skippedCount} đã chuẩn | ${errorCount} lỗi`);
  console.log('===================================================================\n');
}

// ===================================================================
// ĐỒNG BỘ PHIÊN YOUTUBE TỪ EDGE & TRÍCH XUẤT PRIVATE PLAYLIST
// ===================================================================

const AUTH_BASE_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'yt-dlp-playlist-auth'
);
const COOKIE_FILE = path.join(AUTH_BASE_DIR, 'youtube_cookies.txt');
const DOWNLOADED_IDS_FILE = path.join(AUTH_BASE_DIR, 'downloaded_ids.txt');
const DRIVE_MUSIC_DIR = 'G:\\My Drive\\Music';
const EXT_DIR = path.join(__dirname, 'edge_bridge_ext');

function ensureAuthDirs() {
  fs.mkdirSync(AUTH_BASE_DIR, { recursive: true });
}

function findEdgePath() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const candidates = [
    path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return p;
    }
  }
  return null;
}

function openUrlInEdge(url) {
  const edgePath = findEdgePath();
  if (edgePath) {
    const child = spawn(edgePath, [url], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    return true;
  }

  const child = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
  return false;
}

function testPlaylistWithYtDlp(playlistUrl, useCookies = true) {
  const args = ['--no-update'];
  if (useCookies) {
    if (!fs.existsSync(COOKIE_FILE)) return false;
    args.push('--cookies', COOKIE_FILE);
  }
  args.push('--flat-playlist', '-s', '--playlist-items', '1:1', playlistUrl);

  const res = spawnSync('yt-dlp', args, {
    stdio: 'ignore',
    windowsHide: true
  });
  return res.status === 0;
}

function hasValidYouTubeLoginCookies(cookies) {
  if (!Array.isArray(cookies) || cookies.length === 0) return false;
  const authCookies = cookies.filter(c => {
    const d = (c.domain || '').toLowerCase();
    return (
      d === 'youtube.com' ||
      d === '.youtube.com' ||
      d.endsWith('.youtube.com') ||
      d === 'google.com' ||
      d === '.google.com'
    );
  });

  const names = new Set(authCookies.map(c => c.name));
  const hasPrimarySid =
    names.has('SID') || names.has('__Secure-1PSID') || names.has('__Secure-3PSID');
  const hasAuthProof =
    names.has('SAPISID') ||
    names.has('__Secure-1PAPISID') ||
    names.has('__Secure-3PAPISID') ||
    names.has('LOGIN_INFO');

  return hasPrimarySid && hasAuthProof;
}

function isRelevantCookieDomain(domain) {
  const d = (domain || '').toLowerCase();
  return (
    d === 'youtube.com' ||
    d.endsWith('.youtube.com') ||
    d === 'google.com' ||
    d.endsWith('.google.com')
  );
}

function writeNetscapeCookies(cookies, outputPath) {
  const lines = [
    '# Netscape HTTP Cookie File',
    '# Generated automatically from Microsoft Edge session for yt-dlp',
    ''
  ];

  for (const c of cookies) {
    if (!c || !c.domain || !c.name) continue;
    if (!isRelevantCookieDomain(c.domain)) continue;

    const name = String(c.name).replace(/[\r\n\t]/g, '');
    const value = String(c.value ?? '').replace(/[\r\n\t]/g, '');
    if (!name) continue;

    const domain = String(c.domain);
    const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
    const cookiePath = c.path || '/';
    const secure = c.secure ? 'TRUE' : 'FALSE';

    const rawExp = typeof c.expirationDate === 'number' ? c.expirationDate : c.expires;
    const expires =
      typeof rawExp === 'number' && rawExp > 0 ? String(Math.floor(rawExp)) : '0';

    lines.push([domain, includeSubdomains, cookiePath, secure, expires, name, value].join('\t'));
  }

  ensureAuthDirs();
  fs.writeFileSync(outputPath, lines.join('\n') + '\n', 'utf8');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSyncPageHtml(extDirPath) {
  const escapedExtPath = escapeHtml(extDirPath);
  const jsExtPath = JSON.stringify(extDirPath);

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Đồng bộ phiên YouTube từ Microsoft Edge</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0f172a;
      --card: #1e293b;
      --border: #334155;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --warn: #fbbf24;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 640px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 28px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.4);
    }
    .status-row {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 18px;
      font-weight: 600;
    }
    .spinner {
      width: 22px;
      height: 22px;
      border: 3px solid #334155;
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      flex-shrink: 0;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .sub {
      margin: 10px 0 0;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.5;
    }
    .guide {
      display: none;
      margin-top: 22px;
      padding-top: 20px;
      border-top: 1px solid var(--border);
    }
    .guide.visible { display: block; }
    .badge {
      display: inline-block;
      background: rgba(56, 189, 248, 0.15);
      color: var(--accent);
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 10px;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 17px;
    }
    ol {
      margin: 0;
      padding-left: 20px;
      line-height: 1.75;
      font-size: 14px;
    }
    li + li { margin-top: 8px; }
    .copy-box {
      margin-top: 8px;
      display: flex;
      gap: 8px;
      align-items: center;
      background: #0f172a;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 8px 10px;
    }
    code {
      font-family: Consolas, monospace;
      font-size: 13px;
      color: #e2e8f0;
      overflow-wrap: anywhere;
      flex: 1;
    }
    button {
      background: var(--accent);
      color: #0f172a;
      border: none;
      border-radius: 8px;
      padding: 6px 12px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
      flex-shrink: 0;
    }
    button:hover { opacity: 0.9; }
    .error-box {
      display: none;
      margin-top: 18px;
      padding: 14px 16px;
      border-radius: 10px;
      background: rgba(251, 191, 36, 0.12);
      border: 1px solid rgba(251, 191, 36, 0.4);
      color: var(--warn);
      font-size: 14px;
      line-height: 1.5;
    }
    .error-box.visible { display: block; }
  </style>
</head>
<body>
  <div class="card">
    <div class="status-row">
      <div class="spinner" id="spinner"></div>
      <span id="statusText">Đang đồng bộ phiên YouTube từ Microsoft Edge...</span>
    </div>
    <p class="sub" id="subText">Nếu đã cài Edge Bridge Extension, tab này sẽ tự động đóng sau tích tắc.</p>

    <div class="error-box" id="errorBox"></div>

    <div class="guide" id="guide">
      <span class="badge">Cài đặt 1 lần duy nhất (~10 giây, không cần đăng nhập lại)</span>
      <h2>Nạp Edge Bridge Extension để lấy trực tiếp session YouTube hiện tại:</h2>
      <ol>
        <li>
          Mở một tab mới trên Edge và truy cập trang tiện ích mở rộng:
          <div class="copy-box">
            <code>edge://extensions</code>
            <button type="button" onclick="copyText('edge://extensions', this)">Copy</button>
          </div>
        </li>
        <li>Bật công tắc <strong>Developer mode</strong> (Chế độ nhà phát triển).</li>
        <li>
          Bấm <strong>Load unpacked</strong> (Tải tiện ích đã giải nén) và chọn thư mục (hoặc kéo thả thẳng thư mục vào trang <code>edge://extensions</code>):
          <div class="copy-box">
            <code>${escapedExtPath}</code>
            <button type="button" onclick="copyText(EXT_DIR_VALUE, this)">Copy đường dẫn</button>
          </div>
        </li>
      </ol>
      <p class="sub">Ngay khi nạp xong Extension, tab này sẽ tự động đồng bộ và đóng lại.</p>
      <div style="margin-top: 14px;">
        <button type="button" onclick="manualSync()">Đồng bộ ngay</button>
      </div>
    </div>
  </div>

  <script>
    const EXT_DIR_VALUE = ${jsExtPath};
    let hasError = false;
    let isSynced = false;

    function copyText(text, btn) {
      navigator.clipboard.writeText(text).then(() => {
        const old = btn.textContent;
        btn.textContent = 'Đã copy!';
        setTimeout(() => { btn.textContent = old; }, 1500);
      });
    }

    function manualSync() {
      location.replace('/yt-edge-sync?t=' + Date.now());
    }

    function showSyncError(message) {
      hasError = true;
      document.getElementById('guide').classList.remove('visible');
      const box = document.getElementById('errorBox');
      box.innerHTML = '';
      const msg = document.createElement('div');
      msg.textContent = message;
      const btnWrap = document.createElement('div');
      btnWrap.style.marginTop = '10px';
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.textContent = 'Đồng bộ ngay';
      retryBtn.onclick = manualSync;
      btnWrap.appendChild(retryBtn);
      box.appendChild(msg);
      box.appendChild(btnWrap);
      box.classList.add('visible');
      document.getElementById('statusText').textContent = 'Chờ đăng nhập YouTube trên Edge...';
      document.getElementById('subText').textContent =
        'Hãy mở youtube.com trên Edge để đăng nhập tài khoản của bạn, sau đó bấm "Đồng bộ ngay".';
    }

    setTimeout(() => {
      if (!hasError && !isSynced) {
        document.getElementById('guide').classList.add('visible');
      }
    }, 600);

    setInterval(async () => {
      if (isSynced) return;
      try {
        const res = await fetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.synced) {
          isSynced = true;
          document.getElementById('guide').classList.remove('visible');
          document.getElementById('errorBox').classList.remove('visible');
          document.getElementById('spinner').style.display = 'none';
          document.getElementById('statusText').textContent = 'Đã đồng bộ phiên YouTube thành công!';
          document.getElementById('subText').textContent = 'Bạn có thể đóng tab này và quay lại cửa sổ tải nhạc.';
        } else if (data && data.error) {
          showSyncError(data.error);
        }
      } catch {}
    }, 1200);
  </script>
</body>
</html>`;
}

function syncFromEdgeExtension(timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let lastSyncError = '';
    let timer = null;

    const finishServer = () => {
      clearTimeout(timer);
      setTimeout(() => {
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        server.close();
      }, 200);
    };

    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const reqPath = (req.url || '/').split('?')[0];

      if (req.method === 'GET' && reqPath === '/yt-edge-sync') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderSyncPageHtml(EXT_DIR));
        return;
      }

      if (req.method === 'GET' && reqPath === '/api/status') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ synced: settled, error: lastSyncError }));
        return;
      }

      if (req.method === 'POST' && reqPath === '/api/cookies') {
        const chunks = [];
        let totalSize = 0;
        const maxBytes = 5 * 1024 * 1024;

        req.on('data', chunk => {
          totalSize += chunk.length;
          if (totalSize <= maxBytes) {
            chunks.push(chunk);
          }
        });

        req.on('end', () => {
          if (totalSize > maxBytes) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Payload quá lớn.' }));
            return;
          }

          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const cookies = Array.isArray(payload.cookies) ? payload.cookies : [];

            if (!hasValidYouTubeLoginCookies(cookies)) {
              lastSyncError =
                'Microsoft Edge hiện chưa đăng nhập YouTube. Vui lòng mở youtube.com trên Edge, đăng nhập tài khoản của bạn rồi bấm "Đồng bộ ngay".';
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: lastSyncError }));
              return;
            }

            lastSyncError = '';
            writeNetscapeCookies(cookies, COOKIE_FILE);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true }));

            if (!settled) {
              settled = true;
              finishServer();
              resolve(true);
            }
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err.message || 'JSON không hợp lệ.' }));
          }
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    });

    server.on('error', err => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const syncUrl = `http://127.0.0.1:${port}/yt-edge-sync`;

      console.log('-------------------------------------------------------------------');
      console.log('Đang kết nối với trình duyệt Microsoft Edge để lấy phiên YouTube...');
      console.log('(Nếu lần đầu chưa cài Extension, hãy làm theo hướng dẫn trên tab Edge vừa mở)');
      console.log('-------------------------------------------------------------------');

      openUrlInEdge(syncUrl);

      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          server.close();
          reject(new Error('Hết thời gian chờ đồng bộ phiên YouTube từ Microsoft Edge.'));
        }
      }, timeoutMs);
    });
  });
}

async function cmdAuth(playlistUrl) {
  if (!playlistUrl) {
    console.error('[!] Thiếu URL playlist để xác thực.');
    process.exit(1);
  }

  ensureAuthDirs();

  if (fs.existsSync(COOKIE_FILE)) {
    process.stdout.write('Đang kiểm tra phiên YouTube đã lưu... ');
    if (testPlaylistWithYtDlp(playlistUrl, true)) {
      console.log('OK!');
      console.log('[✓] Đã xác thực phiên YouTube tự động!');
      process.exit(0);
    }
    console.log('Cần đồng bộ lại từ Edge.');
  }

  await syncFromEdgeExtension();

  process.stdout.write('Đang kiểm tra quyền truy cập playlist với phiên từ Edge... ');
  if (testPlaylistWithYtDlp(playlistUrl, true)) {
    console.log('OK!');
    console.log('[✓] Đồng bộ phiên YouTube từ Edge thành công!');
    process.exit(0);
  }

  console.log('Thất bại.');
  console.error('[!] Đã lấy được phiên YouTube từ Edge nhưng tài khoản này không xem được playlist:');
  console.error(`    ${playlistUrl}`);
  console.error('    Vui lòng kiểm tra xem Edge đã đăng nhập đúng tài khoản sở hữu playlist chưa.');
  process.exit(1);
}

async function cmdSync() {
  ensureAuthDirs();
  await syncFromEdgeExtension();
  console.log('[✓] Đã đồng bộ phiên YouTube mới nhất từ Microsoft Edge!');
  process.exit(0);
}

function loadExistingLibraryIndex(extraDirs = []) {
  const defaultSaveDir = path.join(process.env.USERPROFILE || os.homedir(), 'Downloads', 'music');
  const dirsToScan = Array.from(new Set([DRIVE_MUSIC_DIR, defaultSaveDir, ...extraDirs]));
  const existingFilenames = new Set();

  for (const dir of dirsToScan) {
    if (!dir || !fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir);
      for (const name of entries) {
        if (name.toLowerCase().endsWith('.mp3') && !name.startsWith('__temp_')) {
          existingFilenames.add(name.toLowerCase());
        }
      }
    } catch {}
  }

  const downloadedIds = new Set();
  if (fs.existsSync(DOWNLOADED_IDS_FILE)) {
    try {
      const lines = fs.readFileSync(DOWNLOADED_IDS_FILE, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (!line.trim()) continue;
        const tabIdx = line.indexOf('\t');
        if (tabIdx <= 0) continue;
        const id = line.slice(0, tabIdx).trim();
        const filename = line.slice(tabIdx + 1).trim();
        if (id && filename && existingFilenames.has(filename.toLowerCase())) {
          downloadedIds.add(id);
        }
      }
    } catch {}
  }

  return { existingFilenames, downloadedIds };
}

function saveDownloadedVideoId(videoId, filename) {
  if (!videoId || !filename) return;
  try {
    ensureAuthDirs();
    const record = `${videoId}\t${filename}`;
    if (fs.existsSync(DOWNLOADED_IDS_FILE)) {
      const current = fs.readFileSync(DOWNLOADED_IDS_FILE, 'utf8');
      if (current.split(/\r?\n/).includes(record)) return;
    }
    fs.appendFileSync(DOWNLOADED_IDS_FILE, record + '\n', 'utf8');
  } catch {}
}

function extractPlaylistItems(playlistUrl, num, useCookies) {
  const args = ['--no-update'];
  if (useCookies) {
    if (!fs.existsSync(COOKIE_FILE)) {
      return { items: [], stderr: '' };
    }
    args.push('--cookies', COOKIE_FILE);
  }
  args.push(
    '--flat-playlist',
    '--ignore-errors',
    '--playlist-items',
    `1:${num}`,
    '--print',
    '%(id)s|||%(uploader)s|||%(title)s',
    playlistUrl
  );

  const res = spawnSync('yt-dlp', args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  });

  const rawLines = (res.stdout || '').split(/\r?\n/);
  const items = [];
  const seen = new Set();

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('|||');
    const id = (parts[0] || '').trim();
    const uploader = (parts[1] || '').trim();
    const title = parts.slice(2).join('|||').trim();

    if (/^[A-Za-z0-9_-]{6,}$/.test(id) && !seen.has(id)) {
      seen.add(id);
      items.push({
        id,
        uploader: uploader === 'NA' ? '' : uploader,
        title: title === 'NA' ? '' : title,
        url: `https://www.youtube.com/watch?v=${id}`
      });
    }
  }

  return { items, stderr: res.stderr || '' };
}

function extractPlaylistIdFromInput(input) {
  if (!input) return 'LL';
  const m = String(input).match(/[?&]list=([A-Za-z0-9_-]+)/i);
  if (m) return m[1];
  if (/^(LL|PL|OLAK|UU|FL|RD)[A-Za-z0-9_-]*$/i.test(String(input).trim())) {
    return String(input).trim();
  }
  return null;
}

const YT_UNAVAILABLE_TITLE_RE =
  /^\[(Deleted video|Private video|Unavailable video|Video đã bị xóa|Video riêng tư|Video không khả dụng)\]$/iu;

function extractYouTubePlaylistMeta(root, targetBrowseId) {
  const rawNodes = [];
  let continuationToken = null;
  let showUnavailableParams = null;

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const el of node) walk(el);
      return;
    }
    if (node.lockupViewModel) {
      rawNodes.push({ kind: 'lockup', data: node.lockupViewModel });
      return;
    }
    if (node.playlistVideoRenderer) {
      rawNodes.push({ kind: 'renderer', data: node.playlistVideoRenderer });
      return;
    }
    if (node.continuationItemViewModel) {
      const tok =
        node.continuationItemViewModel?.continuationCommand?.innertubeCommand?.continuationCommand
          ?.token || node.continuationItemViewModel?.continuationCommand?.token;
      if (tok && !continuationToken) continuationToken = tok;
      return;
    }
    if (node.continuationItemRenderer) {
      const tok =
        node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token ||
        node.continuationItemRenderer?.button?.buttonRenderer?.command?.continuationCommand?.token;
      if (tok && !continuationToken) continuationToken = tok;
      return;
    }
    if (
      node.browseEndpoint &&
      node.browseEndpoint.browseId === targetBrowseId &&
      node.browseEndpoint.params &&
      !showUnavailableParams
    ) {
      showUnavailableParams = node.browseEndpoint.params;
    }
    for (const k of Object.keys(node)) {
      walk(node[k]);
    }
  }

  walk(root);
  return { rawNodes, continuationToken, showUnavailableParams };
}

function parseYouTubeRawItem(entry) {
  if (entry.kind === 'lockup') {
    const vm = entry.data;
    const id = vm.contentId || '';
    const title = (vm.metadata?.lockupMetadataViewModel?.title?.content || '').trim();
    const rows =
      vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const uploader = (
      rows[0]?.metadataParts?.map(p => p?.text?.content || '').join(' ') || ''
    ).trim();
    const hasWatch = Boolean(
      vm.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint
    );
    const isUnavailable = YT_UNAVAILABLE_TITLE_RE.test(title) || (!hasWatch && !uploader);

    return { id, title, uploader, isUnavailable };
  }

  const v = entry.data;
  const id = v.videoId || '';
  const title = (v.title?.runs?.map(r => r.text).join('') || v.title?.simpleText || '').trim();
  const uploader = (
    v.shortBylineText?.runs?.map(r => r.text).join('') ||
    v.shortBylineText?.simpleText ||
    ''
  ).trim();
  const isUnavailable =
    v.isPlayable === false ||
    YT_UNAVAILABLE_TITLE_RE.test(title) ||
    (!v.shortBylineText && !v.lengthText && !v.lengthSeconds);

  return { id, title, uploader, isUnavailable };
}

function loadYouTubeCookiesForFetch() {
  if (!fs.existsSync(COOKIE_FILE)) return null;
  const lines = fs
    .readFileSync(COOKIE_FILE, 'utf8')
    .split(/\r?\n/)
    .filter(l => l && !l.startsWith('#'));

  const pairs = [];
  const keyMap = {};
  for (const l of lines) {
    const p = l.split('\t');
    if (p.length < 7) continue;
    const domain = (p[0] || '').toLowerCase();
    const name = p[5];
    const val = p[6];
    if (domain === 'youtube.com' || domain === '.youtube.com' || domain.endsWith('.youtube.com')) {
      pairs.push(`${name}=${val}`);
      keyMap[name] = val;
    }
  }
  if (pairs.length === 0) return null;
  return { cookieHeader: pairs.join('; '), keyMap };
}

async function createYouTubeInnerTubeSession(playlistId = 'LL') {
  const cookieInfo = loadYouTubeCookiesForFetch();
  if (!cookieInfo) return null;

  const { cookieHeader, keyMap } = cookieInfo;
  const sapisid = keyMap['SAPISID'] || keyMap['__Secure-3PAPISID'] || keyMap['__Secure-1PAPISID'];
  if (!sapisid) return null;

  const res = await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`, {
    headers: {
      Cookie: cookieHeader,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    }
  });
  if (!res.ok) return null;

  const html = await res.text();
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
  const clientVersion =
    (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20261125.00.00';
  const delegatedSessionId = (html.match(/"DELEGATED_SESSION_ID":"([^"]+)"/) || [])[1] || '';

  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!apiKey || !m) return null;

  const initialData = JSON.parse(m[1]);
  if (initialData?.responseContext?.mainAppWebResponseContext?.loggedOut !== false) {
    return null;
  }

  const ytCfgData = initialData?.responseContext?.webResponseContextExtensionData?.ytConfigData || {};
  const sessionIndex = String(ytCfgData.sessionIndex ?? 0);
  const visitorData = ytCfgData.visitorData || '';

  function makeAuthHeader() {
    const ts = Math.floor(Date.now() / 1000);
    const origin = 'https://www.youtube.com';
    const parts = [];
    const baseSid = keyMap['SAPISID'] || keyMap['__Secure-3PAPISID'];
    if (baseSid) {
      const h = crypto.createHash('sha1').update(`${ts} ${baseSid} ${origin}`).digest('hex');
      parts.push(`SAPISIDHASH ${ts}_${h}`);
    }
    if (keyMap['__Secure-1PAPISID']) {
      const h1 = crypto
        .createHash('sha1')
        .update(`${ts} ${keyMap['__Secure-1PAPISID']} ${origin}`)
        .digest('hex');
      parts.push(`SAPISID1PHASH ${ts}_${h1}`);
    }
    if (keyMap['__Secure-3PAPISID']) {
      const h3 = crypto
        .createHash('sha1')
        .update(`${ts} ${keyMap['__Secure-3PAPISID']} ${origin}`)
        .digest('hex');
      parts.push(`SAPISID3PHASH ${ts}_${h3}`);
    }
    return parts.join(' ');
  }

  let lastConsistencyTokenJar = null;

  async function callYtApi(endpoint, body, overrideClientVersion = null) {
    const activeVersion = overrideClientVersion || clientVersion;
    const headers = {
      Cookie: cookieHeader,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Content-Type': 'application/json',
      'X-Origin': 'https://www.youtube.com',
      'X-Goog-AuthUser': sessionIndex,
      'X-Youtube-Client-Name': '1',
      'X-Youtube-Client-Version': activeVersion,
      Authorization: makeAuthHeader()
    };
    if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;
    if (delegatedSessionId) headers['X-Goog-PageId'] = delegatedSessionId;

    const context = {
      client: {
        clientName: 'WEB',
        clientVersion: activeVersion,
        hl: 'vi',
        gl: 'VN',
        visitorData
      }
    };
    if (lastConsistencyTokenJar) {
      context.request = { consistencyTokenJars: [lastConsistencyTokenJar] };
    }

    const apiRes = await fetch(
      `https://www.youtube.com/youtubei/v1/${endpoint}?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ context, ...body })
      }
    );
    if (!apiRes.ok) {
      throw new Error(`${endpoint} HTTP ${apiRes.status}`);
    }
    const json = await apiRes.json();
    if (json?.responseContext?.consistencyTokenJar) {
      lastConsistencyTokenJar = json.responseContext.consistencyTokenJar;
    }
    return json;
  }

  return { initialData, callYtApi };
}

async function fetchPlaylistViaInnerTube(playlistId, maxItems) {
  let session = await createYouTubeInnerTubeSession(playlistId);
  if (!session) {
    await syncFromEdgeExtension();
    session = await createYouTubeInnerTubeSession(playlistId);
  }
  if (!session) return { items: [], isEmptyPlaylist: false, channelName: '' };

  const browseId = playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;
  const collected = [];
  const seen = new Set();

  let meta = extractYouTubePlaylistMeta(session.initialData, browseId);
  const addNodes = nodes => {
    for (const raw of nodes) {
      const parsed = parseYouTubeRawItem(raw);
      if (!parsed.id || seen.has(parsed.id)) continue;
      seen.add(parsed.id);
      collected.push(parsed);
      if (collected.length >= maxItems) break;
    }
  };

  addNodes(meta.rawNodes);

  let continuation = meta.continuationToken;
  for (let page = 0; page < 200 && collected.length < maxItems && continuation; page++) {
    const resp = await session.callYtApi('browse', { continuation });
    meta = extractYouTubePlaylistMeta(resp, browseId);
    addNodes(meta.rawNodes);
    continuation = meta.continuationToken;
  }

  const playable = [];
  for (const item of collected) {
    if (!item.isUnavailable) {
      playable.push({
        id: item.id,
        uploader: item.uploader,
        title: item.title,
        url: `https://www.youtube.com/watch?v=${item.id}`
      });
    }
  }

  let isEmptyPlaylist = false;
  let channelName = '';
  if (playable.length === 0) {
    const rawStr = JSON.stringify(session.initialData);
    if (
      /Chưa có video nào trong danh sách phát này|No videos in this playlist yet|Không có video|"text":"0 video"|"text":"No videos"/i.test(
        rawStr
      )
    ) {
      isEmptyPlaylist = true;
    }
    const chMatch = rawStr.match(/"canonicalBaseUrl":"(\/@[^"]+)"/);
    if (chMatch) channelName = chMatch[1].replace(/^\//, '');
  }

  return { items: playable, isEmptyPlaylist, channelName };
}

async function cmdPrepare(playlistUrl, numStr, outputFile, allowDupe = false) {
  const num = parseInt(numStr, 10);
  if (!playlistUrl || !Number.isInteger(num) || num <= 0 || !outputFile) {
    console.error('[!] Tham số không hợp lệ.');
    process.exit(1);
  }

  ensureAuthDirs();

  const isLikedVideos = /[?&]list=LL(?:&|$)/i.test(playlistUrl);
  const playlistId = extractPlaylistIdFromInput(playlistUrl);
  let result = { items: [], stderr: '' };
  let emptyPlaylistMeta = null;

  if (!isLikedVideos) {
    result = extractPlaylistItems(playlistUrl, num, false);
  }

  if (result.items.length === 0 && playlistId) {
    const ytRes = await fetchPlaylistViaInnerTube(playlistId, num);
    result.items = ytRes.items;
    if (ytRes.items.length === 0 && ytRes.isEmptyPlaylist) {
      emptyPlaylistMeta = ytRes;
    }
  }

  if (result.items.length === 0 && !playlistId) {
    if (fs.existsSync(COOKIE_FILE)) {
      result = extractPlaylistItems(playlistUrl, num, true);
    }
    if (result.items.length === 0) {
      await syncFromEdgeExtension();
      result = extractPlaylistItems(playlistUrl, num, true);
    }
  }

  if (result.items.length === 0 && emptyPlaylistMeta) {
    const label = playlistId === 'LL' ? 'Liked Videos' : playlistId;
    const chNote = emptyPlaylistMeta.channelName ? ` (kênh ${emptyPlaylistMeta.channelName})` : '';
    console.log(`[!] Danh sách "${label}"${chNote} trên YouTube hiện đang trống (0 bài hát).`);
    console.log('    Hãy bấm Like bài hát trên YouTube trước hoặc dán link bài hát/playlist khác!');
    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    fs.writeFileSync(outputFile, '', 'utf8');
    process.exit(2);
  }

  if (result.items.length === 0) {
    console.error('[!] Không lấy được danh sách bài hát từ liên kết này.');
    if (result.stderr && result.stderr.trim()) {
      console.error(result.stderr.trim());
    }
    process.exit(1);
  }

  const libraryIndex = allowDupe
    ? { existingFilenames: new Set(), downloadedIds: new Set() }
    : loadExistingLibraryIndex();
  const urlsToDownload = [];
  let skippedDupes = 0;

  for (const item of result.items) {
    if (libraryIndex.downloadedIds.has(item.id)) {
      console.log(`   [⏭ Bỏ qua - Đã có trong kho] (${item.id}) ${item.title || item.url}`);
      skippedDupes++;
      continue;
    }

    if (item.title) {
      const resolved = parseYouTubeTrack(item.title, item.uploader);
      const expectedName = `[${resolved.prefix}] ${resolved.title}.mp3`;
      if (libraryIndex.existingFilenames.has(expectedName.toLowerCase())) {
        console.log(`   [⏭ Bỏ qua - Đã có trong kho] ${expectedName}`);
        skippedDupes++;
        continue;
      }
    }

    urlsToDownload.push(item.url);
  }

  fs.mkdirSync(path.dirname(outputFile), { recursive: true });

  if (urlsToDownload.length === 0) {
    fs.writeFileSync(outputFile, '', 'utf8');
    console.log(`[✓] Toàn bộ ${result.items.length} bài hát đều đã có sẵn trong kho nhạc!`);
    process.exit(2);
  }

  fs.writeFileSync(outputFile, urlsToDownload.join('\n') + '\n', 'utf8');
  console.log(
    `[✓] Cần tải ${urlsToDownload.length}/${result.items.length} bài mới (đã bỏ qua ${skippedDupes} bài trùng).`
  );
  process.exit(0);
}

function cmdMoveToDrive(sourceDir) {
  const srcDir = sourceDir || path.join(process.env.USERPROFILE || os.homedir(), 'Downloads', 'music');
  if (!fs.existsSync(DRIVE_MUSIC_DIR)) {
    console.error(`[!] Không tìm thấy thư mục Google Drive Music tại: ${DRIVE_MUSIC_DIR}`);
    process.exit(1);
  }
  if (!fs.existsSync(srcDir)) {
    console.log('[!] Không có thư mục nguồn để chuyển.');
    process.exit(0);
  }

  const files = fs
    .readdirSync(srcDir)
    .filter(f => f.toLowerCase().endsWith('.mp3') && !f.startsWith('__temp_'));

  if (files.length === 0) {
    console.log('[!] Không có file MP3 mới nào để chuyển.');
    process.exit(0);
  }

  const driveSet = new Set(fs.readdirSync(DRIVE_MUSIC_DIR).map(f => f.toLowerCase()));
  let movedCount = 0;
  let dupeCount = 0;

  for (const f of files) {
    const srcPath = path.join(srcDir, f);
    const dstPath = path.join(DRIVE_MUSIC_DIR, f);

    if (driveSet.has(f.toLowerCase())) {
      try {
        fs.unlinkSync(srcPath);
      } catch {}
      console.log(`   [⏭ Đã có sẵn trên Drive] "${f}" (đã dọn bản trùng ở Downloads\\music)`);
      dupeCount++;
      continue;
    }

    try {
      fs.copyFileSync(srcPath, dstPath);
      fs.unlinkSync(srcPath);
      driveSet.add(f.toLowerCase());
      console.log(`   [✓ Đã chuyển sang Drive] "${f}"`);
      movedCount++;
    } catch (err) {
      console.error(`   [!] Lỗi khi chuyển file "${f}": ${err.message}`);
    }
  }

  console.log(`[✓] Hoàn tất đồng bộ Drive: ${movedCount} bài mới đã chuyển | ${dupeCount} bài trùng đã dọn.`);
  process.exit(0);
}

if (require.main === module) {
  const mode = (process.argv[2] || '').trim();
  if (mode === '--auth' || mode === 'auth') {
    cmdAuth(process.argv[3]).catch(err => {
      console.error('[!] Lỗi:', err.message || err);
      process.exit(1);
    });
  } else if (mode === '--prepare' || mode === 'prepare' || mode === '--extract' || mode === 'extract') {
    const allowDupe = process.argv.includes('--allow-dupe');
    cmdPrepare(process.argv[3], process.argv[4], process.argv[5], allowDupe).catch(err => {
      console.error('[!] Lỗi:', err.message || err);
      process.exit(1);
    });
  } else if (mode === '--sync' || mode === 'sync' || mode === 'login') {
    cmdSync().catch(err => {
      console.error('[!] Lỗi:', err.message || err);
      process.exit(1);
    });
  } else if (mode === '--move-to-drive' || mode === 'move-to-drive') {
    cmdMoveToDrive(process.argv[3] ? process.argv[3].replace(/^"|"$/g, '') : null);
  } else {
    const rawArg = mode ? mode.replace(/^"|"$/g, '') : null;
    const targetDir = rawArg || path.join(process.env.USERPROFILE || '', 'Downloads', 'music');
    processFolder(targetDir).catch(err => {
      console.error(err);
      process.exit(1);
    });
  }
}

module.exports = {
  parseYouTubeTrack,
  analyzeFile,
  cleanTrackTitle,
  resolvePrimaryArtist,
  hasValidYouTubeLoginCookies,
  writeNetscapeCookies,
  loadExistingLibraryIndex
};
