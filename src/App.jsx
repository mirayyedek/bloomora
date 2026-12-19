import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Sprout,
  Map as MapIcon,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Plus,
  Minus,
  Check,
  X,
  Wind,
  Heart,
  Brain,
  Target,
  Calendar,
  ArrowLeft,
  Maximize2,
  Download,
  Bookmark,
  Leaf,
  CloudFog,
  Move,
  Undo2,
  ChevronDown,
  ChevronUp,
  Flower2,
} from 'lucide-react';

// ============================================================================
// SABİTLER VE DUYGU VERİLERİ (BLOOMORA v1.0 MVP)
// ============================================================================

const STORAGE_KEY_ENTRIES = 'bloomora_entries_v2';
const STORAGE_KEY_GOAL = 'bloomora_goal_v2';
const STORAGE_KEY_LAYOUTS = 'bloomora_zen_layouts_v1';
const STORAGE_KEY_BOUQUETS = 'bloomora_bouquets_v1';

const GARDEN_COLS = 5;
const GARDEN_ROWS = 4;
const DRAG_LIFT_OFFSET_Y = 60;

const DEFAULT_DAY_GRID_SLOTS = [
  { col: 1, row: 0 }, // Pzt
  { col: 3, row: 0 }, // Sal
  { col: 0, row: 1 }, // Çar
  { col: 2, row: 1 }, // Per
  { col: 4, row: 1 }, // Cum
  { col: 1, row: 2 }, // Cmt
  { col: 3, row: 2 }, // Paz
];

const ZEN_DECOR_ITEMS = [
  { id: 'tas', label: 'Zen taşı', defaultCell: { col: 4, row: 3 } },
  { id: 'fener', label: 'Fener', defaultCell: { col: 0, row: 2 } },
  { id: 'golet', label: 'Gölet', defaultCell: { col: 1, row: 3 } },
];

function isValidGridCell(cell) {
  return (
    cell &&
    typeof cell.col === 'number' &&
    typeof cell.row === 'number' &&
    Number.isInteger(cell.col) &&
    Number.isInteger(cell.row) &&
    cell.col >= 0 &&
    cell.col < GARDEN_COLS &&
    cell.row >= 0 &&
    cell.row < GARDEN_ROWS
  );
}

function cellKey(col, row) {
  return `${col},${row}`;
}

function gridCellToPercent(col, row) {
  return {
    x: 13 + col * 18.5,
    y: 49 + row * 13.5,
  };
}

function percentToGridCell(xPct, yPct) {
  const col = Math.max(0, Math.min(GARDEN_COLS - 1, Math.round((xPct - 13) / 18.5)));
  const row = Math.max(0, Math.min(GARDEN_ROWS - 1, Math.round((yPct - 49) / 13.5)));
  return { col, row };
}

function getRowDepthScale(row) {
  const scales = [0.64, 0.72, 0.80, 0.88];
  return scales[Math.max(0, Math.min(scales.length - 1, row))];
}

function findNearestEmptyCell(preferred, occupiedSet) {
  if (preferred && isValidGridCell(preferred) && !occupiedSet.has(cellKey(preferred.col, preferred.row))) {
    return { col: preferred.col, row: preferred.row };
  }
  const baseCol = preferred ? preferred.col : 2;
  const baseRow = preferred ? preferred.row : 1;
  let best = null;
  let bestDist = Infinity;
  for (let r = 0; r < GARDEN_ROWS; r++) {
    for (let c = 0; c < GARDEN_COLS; c++) {
      if (occupiedSet.has(cellKey(c, r))) continue;
      const dist = Math.hypot(c - baseCol, r - baseRow);
      if (dist < bestDist) {
        bestDist = dist;
        best = { col: c, row: r };
      }
    }
  }
  return best || { col: 0, row: 0 };
}

function migrateGardenLayouts(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const migrated = {};
  Object.entries(raw).forEach(([weekKey, layout]) => {
    if (!layout || typeof layout !== 'object') return;
    const occupied = new Set();
    const nextFlowers = {};
    const nextDecor = {};

    Object.entries(layout.flowers || {}).forEach(([dateKey, pos]) => {
      let target = null;
      if (isValidGridCell(pos)) {
        target = { col: pos.col, row: pos.row };
      } else if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        target = percentToGridCell(pos.x, pos.y);
      }
      if (target) {
        const free = findNearestEmptyCell(target, occupied);
        occupied.add(cellKey(free.col, free.row));
        nextFlowers[dateKey] = free;
      }
    });

    Object.entries(layout.decor || {}).forEach(([decorId, pos]) => {
      let target = null;
      if (isValidGridCell(pos)) {
        target = { col: pos.col, row: pos.row };
      } else if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        target = percentToGridCell(pos.x, pos.y);
      } else {
        const def = ZEN_DECOR_ITEMS.find((d) => d.id === decorId);
        if (def) target = def.defaultCell;
      }
      if (target) {
        const free = findNearestEmptyCell(target, occupied);
        occupied.add(cellKey(free.col, free.row));
        nextDecor[decorId] = free;
      }
    });

    migrated[weekKey] = { flowers: nextFlowers, decor: nextDecor };
  });
  return migrated;
}

function resolveWeekGridPlacement(weekEntries, weekLayout) {
  const occupied = new Set();
  const occupiedMap = {};
  const flowerCells = {};
  const decorCells = {};
  const savedFlowers = weekLayout?.flowers || {};
  const savedDecor = weekLayout?.decor || {};

  // 1. Önce kayıtlı (col, row) dekorları yerleştir
  Object.entries(savedDecor).forEach(([decorId, pos]) => {
    if (!isValidGridCell(pos)) return;
    const free = findNearestEmptyCell(pos, occupied);
    const k = cellKey(free.col, free.row);
    occupied.add(k);
    occupiedMap[k] = { kind: 'decor', id: decorId };
    decorCells[decorId] = free;
  });

  // 2. Kayıtlı (col, row) çiçekleri yerleştir
  weekEntries.forEach((item) => {
    const saved = savedFlowers[item.date];
    if (isValidGridCell(saved)) {
      const free = findNearestEmptyCell(saved, occupied);
      const k = cellKey(free.col, free.row);
      occupied.add(k);
      occupiedMap[k] = { kind: 'flower', id: item.date };
      flowerCells[item.date] = free;
    }
  });

  // 3. Kayıtlı konumu olmayan çiçekleri haftanın gününe göre ilk boş kareye yerleştir
  weekEntries.forEach((item) => {
    if (flowerCells[item.date]) return;
    const dayIdx =
      typeof item.dayIdx === 'number'
        ? item.dayIdx
        : getWeekdayIndex(parseDateKey(item.date));
    const preferred = DEFAULT_DAY_GRID_SLOTS[dayIdx] || { col: 2, row: 1 };
    const free = findNearestEmptyCell(preferred, occupied);
    const k = cellKey(free.col, free.row);
    occupied.add(k);
    occupiedMap[k] = { kind: 'flower', id: item.date };
    flowerCells[item.date] = free;
  });

  return { flowerCells, decorCells, occupiedMap };
}

const RIBBON_OPTIONS = [
  { id: 'adacayi', label: 'Adaçayı', color: '#6E8E7B', dark: '#4B6B58' },
  { id: 'gul', label: 'Gül Kurusu', color: '#D98FA5', dark: '#B56980' },
  { id: 'bal', label: 'Bal Köpüğü', color: '#E4B56C', dark: '#BD8D42' },
  { id: 'keten', label: 'Keten', color: '#C5B69C', dark: '#9B8C73' },
];

const EMOTIONS = [
  {
    id: 'sakin',
    label: 'Sakin',
    adjective: 'sakin',
    pastTense: 'sakindin',
    flowerName: 'Nilüfer',
    color: '#BFE3D8',
    deepColor: '#6EA896',
    softBg: '#EDF7F4',
    softenTitle: 'Dinginliğini nazikçe koruyalım',
    exercises: [
      {
        type: 'Nefes',
        duration: '2 dk',
        title: 'Yumuşak Dalga Nefesi',
        desc: 'Burnundan yavaşça nefes al, dudaklarını aralamadan sakin bir rüzgar gibi ver. Göğsünün genişlemesini izle.',
      },
      {
        type: 'Beden',
        duration: '3 dk',
        title: 'Omuzları Hafifçe Canlandır',
        desc: 'Omuzlarını kulaklarına doğru yumuşakça kaldır, iki saniye tut ve serbest bırak. Bedenine küçük bir hareket daveti ver.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Küçük Bir Merak Sorusu',
        desc: 'Şu an etrafında daha önce fark etmediğin tek bir renk veya doku bul. Sessizce ona odaklan.',
      },
    ],
  },
  {
    id: 'enerjik',
    label: 'Enerjik',
    adjective: 'enerjik',
    pastTense: 'enerjiktin',
    flowerName: 'Peru zambağı',
    color: '#F5B25D',
    deepColor: '#C9832B',
    softBg: '#FDF3E4',
    softenTitle: 'Yüksek enerjini dengeleyelim',
    exercises: [
      {
        type: 'Nefes',
        duration: '2 dk',
        title: 'Uzun Veriş Nefesi',
        desc: '4 saniyede nefes al, 6 saniyede yavaşça ver. Uzun nefes verişi ritmini yumuşakça yere yaklaştırır.',
      },
      {
        type: 'Beden',
        duration: '3 dk',
        title: 'Ayak Tabanlarını Hisset',
        desc: 'Oturduğun yerde ayak tabanlarını zemine bastır. Bedeninin ağırlığını yere bırak.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Tek Bir Adım Seç',
        desc: 'Aklındaki fikirleri bir kenara not et ve bugün için sadece en keyifli tek bir küçük adımı seç.',
      },
    ],
  },
  {
    id: 'yorgun',
    label: 'Yorgun',
    adjective: 'yorgun',
    pastTense: 'yorgundun',
    flowerName: 'Ortanca',
    color: '#A9B8E0',
    deepColor: '#697BB0',
    softBg: '#EFF2FA',
    softenTitle: 'Yorgunluğunu biraz yumuşatalım',
    exercises: [
      {
        type: 'Nefes',
        duration: '2 dk',
        title: 'Tazeleyici İki Kısa Nefes',
        desc: 'Burnundan peş peşe iki yumuşak nefes çek, ardından ağızdan uzun ve rahat bir şekilde bırak.',
      },
      {
        type: 'Beden',
        duration: '3 dk',
        title: 'Boyun ve Bilek Gevşetme',
        desc: 'Başını sağa sola çok yavaşça yatır, el bileklerini küçük dairelerle çevir. Ekranı kısa bir an bırak.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Bugünlük Yeterli Cümlesi',
        desc: 'Bugün elinden geleni yaptığını kendine hatırlat. Yapamadıkların yarına kalabilir, şimdi sadece dinlenme alanı aç.',
      },
    ],
  },
  {
    id: 'huzunlu',
    label: 'Hüzünlü',
    adjective: 'hüzünlü',
    pastTense: 'hüzünlüydün',
    flowerName: 'Zambak',
    color: '#C9D3DA',
    deepColor: '#7A8E9C',
    softBg: '#F1F4F6',
    softenTitle: 'Bu hüzünle nazikçe nefes alalım',
    exercises: [
      {
        type: 'Nefes',
        duration: '3 dk',
        title: 'Sıcak Avuç Nefesi',
        desc: 'Bir elini göğsüne, diğerini karnına koy. Her nefeste ellerinin altındaki sıcaklığı ve ritmi hisset.',
      },
      {
        type: 'Beden',
        duration: '3 dk',
        title: 'Pencere Kenarında Esneme',
        desc: 'Ayağa kalk, kollarını gökyüzüne doğru nazikçe uzat ve pencereden dışarıdaki ışığa bir dakika bak.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Kendine Dostça Bir Cümle',
        desc: 'Çok sevdiğin bir arkadaşın bugün böyle hissetse ona ne söylerdin? Aynı nazik cümleyi kendine fısılda.',
      },
    ],
  },
  {
    id: 'heyecanli',
    label: 'Heyecanlı',
    adjective: 'heyecanlı',
    pastTense: 'heyecanlıydın',
    flowerName: 'Şakayık',
    color: '#F29BB5',
    deepColor: '#C46281',
    softBg: '#FDF0F4',
    softenTitle: 'Heyecanını biraz sakinleştirelim',
    exercises: [
      {
        type: 'Nefes',
        duration: '2 dk',
        title: 'Dört Köşe Nefesi',
        desc: '4 saniye al, 4 saniye tut, 4 saniye ver, 4 saniye bekle. Zihnine dingin bir tempo kazandır.',
      },
      {
        type: 'Beden',
        duration: '2 dk',
        title: 'Ellerini Yavaşça Aç Kapa',
        desc: 'Avuçlarını sıkıp 3 saniye tut, sonra parmaklarını tamamen açarak gerginliğin akıp gitmesini izle.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Şu Anın Üç Detayı',
        desc: 'Etrafında gördüğün 3 nesneyi, duyduğun 2 sesi ve dokunduğun 1 yüzeyi sessizce adlandır.',
      },
    ],
  },
  {
    id: 'kizgin',
    label: 'Kızgın',
    adjective: 'kızgın',
    pastTense: 'kızgındın',
    flowerName: 'Gelincik',
    color: '#E5604D',
    deepColor: '#B53E2E',
    softBg: '#FCEEEB',
    softenTitle: 'Bu öfkeyi biraz yumuşatalım',
    exercises: [
      {
        type: 'Nefes',
        duration: '2 dk',
        title: 'Serinletici Üfleme Nefesi',
        desc: 'Burnundan derin nefes al, bir mumu söndürmeden titretir gibi dudaklarından ince ve uzun şekilde üfle.',
      },
      {
        type: 'Beden',
        duration: '3 dk',
        title: 'Çene ve Elleri Serbest Bırak',
        desc: 'Dişlerini hafifçe arala, dilini damağından indir ve ellerini birkaç kez silkeleyerek biriken yükü bırak.',
      },
      {
        type: 'Zihin',
        duration: '2 dk',
        title: 'Bir Adım Geri Çekil',
        desc: 'Bu anı bir hafta sonrasından izlediğini hayal et. Şu an tepki vermek zorunda değilsin; sadece gözlemle.',
      },
    ],
  },
];

// 7. Nötr / Belirsiz Seçenek: Sisli (Çiğ Damlası)
const FOGGY_EMOTION = {
  id: 'sisli',
  label: 'Sisli / Emin değilim',
  shortLabel: 'Sisli',
  adjective: 'sisli',
  pastTense: 'sisliydin',
  flowerName: 'Çiğ damlası',
  color: '#D5DDD9',
  deepColor: '#7C8E86',
  softBg: '#EFF3F1',
  softenTitle: 'Bir şey seçmeden sadece nefes alalım',
  exercises: [
    {
      type: 'Nefes',
      duration: '2 dk',
      title: 'Kendi Ritminde Nefes',
      desc: 'Nefesini değiştirmeye çalışmadan sadece girişini ve çıkışını izle. Adlandırmak zorunda değilsin.',
    },
    {
      type: 'Beden',
      duration: '2 dk',
      title: 'Yüz Kaslarını Gevşet',
      desc: 'Kaşlarının arasını yumuşat, omuzlarını aşağı bırak ve avuç içlerini yukarı çevir.',
    },
    {
      type: 'Zihin',
      duration: '2 dk',
      title: 'Sise Alan Aç',
      desc: 'Her gün net bir duygu taşımak zorunda değil. Bugün sadece burada olman yeterli.',
    },
  ],
};

const ALL_EMOTIONS = [...EMOTIONS, FOGGY_EMOTION];
const EMOTION_MAP = Object.fromEntries(ALL_EMOTIONS.map((e) => [e.id, e]));

const MONTHS_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const DAYS_SHORT_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const DAYS_FULL_TR = [
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
  'Pazar',
];

const STOPWORDS_TR = new Set([
  've',
  'bir',
  'bu',
  'da',
  'de',
  'çok',
  'cok',
  'ama',
  'ile',
  'için',
  'icin',
  'gibi',
  'daha',
  'biraz',
  'bugün',
  'bugun',
  'gün',
  'gun',
  'iyi',
  'güzel',
  'guzel',
  'kadar',
  'sonra',
  'önce',
  'once',
  'bana',
  'beni',
  'benim',
  'olan',
  'olarak',
  'vardı',
  'vardi',
  'oldu',
  'oldukça',
  'fakat',
  'çünkü',
  'cunku',
  'her',
  'hiç',
  'hic',
  'şey',
  'sey',
  'zaman',
  'geçti',
  'gecti',
  'hissettim',
  'geldi',
  'kaldı',
  'kaldi',
  'yine',
  'şimdi',
  'simdi',
  'böyle',
  'boyle',
  'şu',
  'su',
  'en',
  'mi',
  'mı',
  'mu',
  'mü',
]);

// ============================================================================
// TARİH YARDIMCILARI (Hafta Pazartesi Başlar, Pazar Biter)
// ============================================================================

function toDateKey(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function getWeekdayIndex(date) {
  return (date.getDay() + 6) % 7;
}

function getMondayOfWeek(date) {
  return addDays(date, -getWeekdayIndex(date));
}

function formatWeekRange(mondayDate) {
  const sundayDate = addDays(mondayDate, 6);
  const m1 = MONTHS_TR[mondayDate.getMonth()];
  const m2 = MONTHS_TR[sundayDate.getMonth()];
  if (mondayDate.getMonth() === sundayDate.getMonth()) {
    return `${mondayDate.getDate()}-${sundayDate.getDate()} ${m1}`;
  }
  return `${mondayDate.getDate()} ${m1} - ${sundayDate.getDate()} ${m2}`;
}

function formatFullDateTR(date) {
  const dayName = DAYS_FULL_TR[getWeekdayIndex(date)];
  return `${date.getDate()} ${MONTHS_TR[date.getMonth()]}, ${dayName}`;
}

function getWeekDays(mondayDate) {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayDate, i));
}

function getMonthWeeks(year, month) {
  const firstOfMonth = new Date(year, month, 1);
  const lastOfMonth = new Date(year, month + 1, 0);
  const startMonday = getMondayOfWeek(firstOfMonth);
  const weeks = [];
  let cursor = startMonday;
  while (cursor <= lastOfMonth) {
    weeks.push(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate()));
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

// ============================================================================
// 3 AYLIK ÖRNEK VERİ ÜRETİCİ
// ============================================================================

function generateSampleData() {
  const today = new Date();
  const todayClean = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const currentMonday = getMondayOfWeek(todayClean);
  const emptyWeekMondayKey = toDateKey(addDays(currentMonday, -35));

  const notesByEmotion = {
    sakin: [
      'Sabah kahve ve pencereden esen rüzgar çok iyi geldi.',
      'Akşam kısa bir yürüyüş yaptım, zihnim duruldu.',
      'Sessiz bir kitap molası verdim, kahve kokusu huzur verdi.',
      'Yağmur sesini dinleyerek çay içtim, acelem yoktu.',
    ],
    enerjik: [
      'Sabah yürüyüşü beni çok canlandırdı, işleri keyifle bitirdim.',
      'Yeni fikirler not aldım, kahve eşliğinde üretken bir sabahtı.',
      'Müzik açıp evi topladım, enerjim yerindeydi.',
    ],
    yorgun: [
      'Uzun toplantı sonrası gözlerim yoruldu, erken dinlenmek istiyorum.',
      'Arka arkaya gelen toplantı temposu biraz ağır geldi.',
      'Yoğun toplantı günüydü ama akşam sıcak duş rahatlattı.',
    ],
    huzunlu: [
      'Eski fotoğraflara baktım, içimde yumuşak bir özlem vardı.',
      'Hava kapalıydı, biraz içime döndüm ve müzik dinledim.',
    ],
    heyecanli: [
      'Yeni bir proje fikri için ilk taslağı çizdim, çok keyifliydi!',
      'Beklediğim güzel haber geldi, kutlamak için kahve aldık.',
    ],
    kizgin: [
      'Trafikte uzun beklemek gerdi, ama akşam yürüyüşü yumuşattı.',
      'Toplantı sırasında iletişim karışıklığı oldu, derin nefes aldım.',
    ],
    sisli: [
      'Ne iyi ne kötü, sadece sessiz ve akışında bir gündü.',
    ],
  };

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const entries = {};

  for (let offset = 92; offset >= 1; offset--) {
    const d = addDays(todayClean, -offset);
    const weekMonKey = toDateKey(getMondayOfWeek(d));
    if (weekMonKey === emptyWeekMondayKey) continue;

    const weekday = getWeekdayIndex(d);
    if (rand() < 0.24) continue;

    let emotionId;
    const r = rand();
    if (weekday === 2 && r < 0.56) {
      emotionId = 'yorgun';
    } else if ((weekday === 5 || weekday === 6) && r < 0.48) {
      emotionId = 'sakin';
    } else if (weekday === 4 && r < 0.4) {
      emotionId = 'heyecanli';
    } else if (r < 0.08) {
      emotionId = 'sisli';
    } else {
      const pool = ['sakin', 'sakin', 'enerjik', 'yorgun', 'heyecanli', 'huzunlu', 'kizgin'];
      emotionId = pool[Math.floor(rand() * pool.length)];
    }

    const notePool = notesByEmotion[emotionId];
    const note = rand() < 0.8 ? notePool[Math.floor(rand() * notePool.length)] : '';
    const key = toDateKey(d);
    entries[key] = {
      date: key,
      emotionId,
      secondaryEmotionId: rand() < 0.14 && emotionId !== 'sisli' ? 'sakin' : null,
      note,
      composted: false,
      herbarium: offset === 12 || offset === 29,
      createdAt: d.getTime(),
    };
  }

  // Mevcut haftada (bugünden önce) birkaç çiçek olsun
  const currentWeekDays = getWeekDays(currentMonday);
  const sampleThisWeek = ['sakin', 'enerjik', 'heyecanli', 'yorgun'];
  let idx = 0;
  for (const d of currentWeekDays) {
    if (d >= todayClean) break;
    const k = toDateKey(d);
    if (!entries[k] && idx < 3) {
      const emo = sampleThisWeek[idx % sampleThisWeek.length];
      entries[k] = {
        date: k,
        emotionId: emo,
        secondaryEmotionId: null,
        note: notesByEmotion[emo][0],
        composted: false,
        herbarium: false,
        createdAt: d.getTime(),
      };
    }
    idx++;
  }

  return entries;
}

// ============================================================================
// KATMANLI, YUMUŞAK YAPRAKLI AKIŞKAN SVG ÇİÇEKLER (+ ÇİĞ DAMLASI)
// ============================================================================

function FlowerSVG({ emotionId, size = 56, withStem = false, className = '', uid = '' }) {
  const idPrefix = `${emotionId}-${uid || Math.floor(size)}`;

  const renderHead = () => {
    switch (emotionId) {
      case 'sisli':
        return (
          <g>
            <defs>
              <radialGradient id={`g-${idPrefix}`} cx="40%" cy="35%" r="60%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="55%" stopColor="#DCE6E2" />
                <stop offset="100%" stopColor="#A9BEB6" />
              </radialGradient>
            </defs>
            {/* Yumuşak yosun yaprakçıkları ve çiğ damlası */}
            <path
              d="M50 78 C24 76, 16 58, 28 46 C36 52, 44 62, 50 78 Z"
              fill="#B9CFC5"
              opacity="0.85"
            />
            <path
              d="M50 78 C76 76, 84 58, 72 46 C64 52, 56 62, 50 78 Z"
              fill="#A5BEB3"
              opacity="0.85"
            />
            <path
              d="M50 18 C65 36, 72 50, 72 60 C72 73, 62 82, 50 82 C38 82, 28 73, 28 60 C28 50, 35 36, 50 18 Z"
              fill={`url(#g-${idPrefix})`}
              stroke="#97AEA5"
              strokeWidth="0.9"
            />
            <ellipse cx="42" cy="52" rx="4.5" ry="9" fill="#FFFFFF" opacity="0.7" transform="rotate(-14 42 52)" />
          </g>
        );

      case 'sakin':
        return (
          <g>
            <defs>
              <radialGradient id={`g-${idPrefix}`} cx="50%" cy="55%" r="55%">
                <stop offset="0%" stopColor="#EFF9F6" />
                <stop offset="65%" stopColor="#BFE3D8" />
                <stop offset="100%" stopColor="#8CC4B3" />
              </radialGradient>
            </defs>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
              <path
                key={`b-${angle}`}
                d="M50 50 C42 36, 44 16, 50 10 C56 16, 58 36, 50 50 Z"
                fill="#9AD1C0"
                fillOpacity="0.72"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((angle) => (
              <path
                key={`m-${angle}`}
                d="M50 50 C41 37, 43 20, 50 14 C57 20, 59 37, 50 50 Z"
                fill={`url(#g-${idPrefix})`}
                stroke="#84B8A8"
                strokeWidth="0.6"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[0, 60, 120, 180, 240, 300].map((angle) => (
              <path
                key={`i-${angle}`}
                d="M50 50 C44 41, 45 28, 50 24 C55 28, 56 41, 50 50 Z"
                fill="#E3F5EF"
                fillOpacity="0.9"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            <circle cx="50" cy="50" r="8.5" fill="#F2D98B" />
            <circle cx="50" cy="50" r="5" fill="#E6BE5E" />
          </g>
        );

      case 'enerjik':
        return (
          <g>
            <defs>
              <linearGradient id={`g-${idPrefix}`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FFE0A6" />
                <stop offset="55%" stopColor="#F5B25D" />
                <stop offset="100%" stopColor="#DF8A32" />
              </linearGradient>
            </defs>
            {[0, 120, 240].map((angle) => (
              <g key={`o-${angle}`} transform={`rotate(${angle} 50 50)`}>
                <path
                  d="M50 50 C38 40, 33 20, 50 8 C67 20, 62 40, 50 50 Z"
                  fill={`url(#g-${idPrefix})`}
                  stroke="#D98932"
                  strokeWidth="0.6"
                />
                <path
                  d="M50 47 C47 37, 46 25, 50 16"
                  stroke="#FFF2D6"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  fill="none"
                  opacity="0.7"
                />
              </g>
            ))}
            {[60, 180, 300].map((angle) => (
              <g key={`i-${angle}`} transform={`rotate(${angle} 50 50)`}>
                <path
                  d="M50 50 C42 38, 40 20, 50 11 C60 20, 58 38, 50 50 Z"
                  fill="#FAD08E"
                  stroke="#DF9138"
                  strokeWidth="0.6"
                />
                <path d="M48 33 L49 27 M52 31 L51 25 M50 23 L50 19" stroke="#C2592B" strokeWidth="1.2" strokeLinecap="round" />
              </g>
            ))}
            {[-25, 0, 25, 155, 205].map((angle) => (
              <g key={`s-${angle}`} transform={`rotate(${angle} 50 50)`}>
                <path d="M50 50 Q52 40 50 34" stroke="#B86B22" strokeWidth="1.1" fill="none" />
                <ellipse cx="50" cy="33.5" rx="2.1" ry="1.3" fill="#8C4814" />
              </g>
            ))}
            <circle cx="50" cy="50" r="4.5" fill="#FDE7B2" />
          </g>
        );

      case 'yorgun':
        return (
          <g>
            <defs>
              <radialGradient id={`g-${idPrefix}`} cx="45%" cy="40%" r="60%">
                <stop offset="0%" stopColor="#DCE4F8" />
                <stop offset="70%" stopColor="#A9B8E0" />
                <stop offset="100%" stopColor="#8597C8" />
              </radialGradient>
            </defs>
            <circle cx="50" cy="50" r="34" fill="#98A9D6" fillOpacity="0.28" />
            {[
              { x: 50, y: 26, s: 0.88, r: 12, c: '#B7C5EA' },
              { x: 70, y: 38, s: 0.84, r: 35, c: '#9FAFD9' },
              { x: 30, y: 39, s: 0.85, r: -20, c: '#C4D0F0' },
              { x: 67, y: 63, s: 0.82, r: 18, c: '#A9B8E0' },
              { x: 34, y: 64, s: 0.84, r: -15, c: '#9BAAD6' },
              { x: 51, y: 71, s: 0.8, r: 42, c: '#BCC9EC' },
              { x: 50, y: 49, s: 0.96, r: 5, c: `url(#g-${idPrefix})` },
            ].map((floret, idx) => (
              <g
                key={idx}
                transform={`translate(${floret.x}, ${floret.y}) rotate(${floret.r}) scale(${floret.s})`}
              >
                {[0, 90, 180, 270].map((a) => (
                  <path
                    key={a}
                    d="M0 0 C-7 -4, -10 -14, 0 -17 C10 -14, 7 -4, 0 0 Z"
                    fill={floret.c}
                    stroke="#7E90C0"
                    strokeWidth="0.65"
                    transform={`rotate(${a})`}
                  />
                ))}
                <circle cx="0" cy="0" r="3" fill="#EEF2FC" />
                <circle cx="0" cy="0" r="1.4" fill="#7C8DBB" />
              </g>
            ))}
          </g>
        );

      case 'huzunlu':
        return (
          <g>
            <defs>
              <linearGradient id={`g-${idPrefix}`} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#F4F7F9" />
                <stop offset="60%" stopColor="#C9D3DA" />
                <stop offset="100%" stopColor="#9DB0BD" />
              </linearGradient>
            </defs>
            {[30, 150, 270].map((angle) => (
              <path
                key={`b-${angle}`}
                d="M50 50 C40 38, 39 18, 50 7 C61 18, 60 38, 50 50 Z"
                fill="#B3C2CC"
                stroke="#91A4B2"
                strokeWidth="0.6"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[90, 210, 330].map((angle) => (
              <g key={`f-${angle}`} transform={`rotate(${angle} 50 50)`}>
                <path
                  d="M50 50 C39 39, 37 19, 50 9 C63 19, 61 39, 50 50 Z"
                  fill={`url(#g-${idPrefix})`}
                  stroke="#8FA2B0"
                  strokeWidth="0.65"
                />
                <path
                  d="M50 48 C49 36, 49 24, 50 15"
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity="0.75"
                  fill="none"
                />
              </g>
            ))}
            {[0, 72, 144, 216, 288].map((a) => (
              <g key={a} transform={`rotate(${a} 50 50)`}>
                <path d="M50 50 Q51 42 50 37" stroke="#7E92A0" strokeWidth="1" fill="none" />
                <ellipse cx="50" cy="36.5" rx="2" ry="1.2" fill="#D5BE8A" />
              </g>
            ))}
            <circle cx="50" cy="50" r="4" fill="#EEF3F6" />
          </g>
        );

      case 'heyecanli':
        return (
          <g>
            <defs>
              <radialGradient id={`g-${idPrefix}`} cx="50%" cy="45%" r="55%">
                <stop offset="0%" stopColor="#FFE1EB" />
                <stop offset="60%" stopColor="#F29BB5" />
                <stop offset="100%" stopColor="#D97292" />
              </radialGradient>
            </defs>
            {[0, 51, 102, 154, 205, 257, 308].map((angle) => (
              <path
                key={`o-${angle}`}
                d="M50 50 C34 40, 30 16, 44 12 C48 11, 52 14, 56 12 C70 16, 66 40, 50 50 Z"
                fill={`url(#g-${idPrefix})`}
                stroke="#CE6E8C"
                strokeWidth="0.55"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[25, 85, 145, 205, 265, 325].map((angle) => (
              <path
                key={`m-${angle}`}
                d="M50 50 C38 42, 36 22, 50 18 C64 22, 62 42, 50 50 Z"
                fill="#F7B7CA"
                fillOpacity="0.92"
                stroke="#DC809C"
                strokeWidth="0.5"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[0, 72, 144, 216, 288].map((angle) => (
              <path
                key={`i-${angle}`}
                d="M50 50 C42 44, 41 30, 50 28 C59 30, 58 44, 50 50 Z"
                fill="#FFE4EC"
                fillOpacity="0.95"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            <circle cx="50" cy="50" r="7" fill="#F6CE72" />
            <circle cx="50" cy="50" r="3.8" fill="#E6A943" />
          </g>
        );

      case 'kizgin':
      default:
        return (
          <g>
            <defs>
              <radialGradient id={`g-${idPrefix}`} cx="50%" cy="55%" r="55%">
                <stop offset="0%" stopColor="#F58F7F" />
                <stop offset="55%" stopColor="#E5604D" />
                <stop offset="100%" stopColor="#BE3E2D" />
              </radialGradient>
            </defs>
            {[0, 90, 180, 270].map((angle) => (
              <path
                key={`o-${angle}`}
                d="M50 50 C31 44, 22 22, 38 11 C45 7, 55 7, 62 11 C78 22, 69 44, 50 50 Z"
                fill={`url(#g-${idPrefix})`}
                fillOpacity="0.9"
                stroke="#B53B2B"
                strokeWidth="0.6"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            {[45, 135, 225, 315].map((angle) => (
              <path
                key={`i-${angle}`}
                d="M50 50 C38 44, 34 28, 50 22 C66 28, 62 44, 50 50 Z"
                fill="#EE7462"
                fillOpacity="0.72"
                transform={`rotate(${angle} 50 50)`}
              />
            ))}
            <circle cx="50" cy="50" r="10.5" fill="#2F3B33" />
            <circle cx="50" cy="50" r="6" fill="#46594C" />
            {[0, 36, 72, 108, 144, 180, 216, 252, 288, 324].map((a) => (
              <circle
                key={a}
                cx={50 + Math.cos((a * Math.PI) / 180) * 11.8}
                cy={50 + Math.sin((a * Math.PI) / 180) * 11.8}
                r="1.35"
                fill="#F7DEC0"
              />
            ))}
          </g>
        );
    }
  };

  if (withStem && emotionId !== 'sisli') {
    return (
      <svg
        width={size}
        height={size * 1.38}
        viewBox="0 0 100 138"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M50 54 Q46 96 50 134"
          stroke="#4F735C"
          strokeWidth="3.8"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M48 106 C34 102, 26 92, 24 84 C34 86, 44 94, 48 106 Z"
          fill="#6E947B"
        />
        <path
          d="M49 96 C63 90, 72 80, 75 73 C64 76, 54 84, 49 96 Z"
          fill="#5B8068"
        />
        {renderHead()}
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      {renderHead()}
    </svg>
  );
}

function MiniFlowerSVG({ emotionId, size = 19 }) {
  const emo = EMOTION_MAP[emotionId] || FOGGY_EMOTION;
  if (emotionId === 'sisli') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 3 C16.5 8.5, 18.5 12.5, 18.5 15.2 C18.5 18.8, 15.6 21.5, 12 21.5 C8.4 21.5, 5.5 18.8, 5.5 15.2 C5.5 12.5, 7.5 8.5, 12 3 Z"
          fill={emo.color}
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="6.2" r="4.2" fill={emo.color} />
      <circle cx="17" cy="9.5" r="4.2" fill={emo.color} />
      <circle cx="15.2" cy="15.6" r="4.2" fill={emo.color} />
      <circle cx="8.8" cy="15.6" r="4.2" fill={emo.color} />
      <circle cx="7" cy="9.5" r="4.2" fill={emo.color} />
      <circle
        cx="12"
        cy="11.8"
        r="3"
        fill={emotionId === 'kizgin' ? '#2F3B33' : '#F4DF9B'}
      />
    </svg>
  );
}

function ZenDecorSVG({ type, size = 44, animate = true }) {
  if (type === 'tas') {
    return (
      <svg width={size} height={size * 0.82} viewBox="0 0 64 52" aria-hidden="true">
        <ellipse cx="32" cy="44" rx="22" ry="6" fill="#2F4F3E" opacity="0.16" />
        <ellipse cx="32" cy="38" rx="21" ry="8" fill="#A9A396" />
        <ellipse cx="32" cy="28" rx="14.5" ry="7.5" fill="#BDB7AA" />
        <ellipse cx="33" cy="18" rx="8" ry="4.5" fill="#9A9488" />
      </svg>
    );
  }
  if (type === 'fener') {
    return (
      <svg width={size * 0.92} height={size * 1.15} viewBox="0 0 64 80" aria-hidden="true">
        <ellipse cx="32" cy="72" rx="14" ry="5" fill="#2F4F3E" opacity="0.18" />
        <circle
          cx="32"
          cy="34"
          r="26"
          fill="#FBE6B4"
          opacity="0.45"
          className={animate ? 'garden-lantern-glow' : ''}
        />
        <rect x="29.5" y="48" width="5" height="22" rx="2.5" fill="#7D877E" />
        <rect
          x="21"
          y="22"
          width="22"
          height="26"
          rx="5"
          fill="#FFF2CE"
          stroke="#7A847B"
          strokeWidth="2"
        />
        <circle
          cx="32"
          cy="35"
          r="5"
          fill="#F5C05C"
          opacity="0.85"
          className={animate ? 'garden-lantern-glow' : ''}
        />
        <path d="M18 22 Q32 7 46 22 Z" fill="#6F7A70" />
      </svg>
    );
  }
  // golet
  return (
    <svg width={size * 1.55} height={size * 0.78} viewBox="0 0 128 64" aria-hidden="true">
      <ellipse cx="64" cy="36" rx="58" ry="22" fill="#C9DDC0" />
      <ellipse cx="64" cy="37" rx="50" ry="17.5" fill="#B7D6D8" />
      <ellipse cx="61" cy="35" rx="37" ry="11.5" fill="#CBE4E4" />
      <g className={animate ? 'garden-pond-ripple' : ''}>
        <path
          d="M34 39 q9 -4 18 0 M78 43 q8 -3 16 0"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
          opacity="0.82"
        />
      </g>
      <ellipse cx="42" cy="38" rx="9" ry="3.5" fill="#8DBBA5" />
    </svg>
  );
}

function GardenFlowerPlantSVG({ emotionId, uid = '', secondaryEmotionId = null }) {
  const isLotus = emotionId === 'sakin';
  return (
    <div
      className="relative flex flex-col items-center pointer-events-none select-none"
      style={{ filter: 'saturate(0.78)' }}
    >
      {isLotus ? (
        <div className="relative flex flex-col items-center">
          <div className="relative z-10 -mb-3">
            <FlowerSVG emotionId={emotionId} size={56} uid={`gp-${uid}`} />
          </div>
          <svg width="64" height="22" viewBox="0 0 64 22" aria-hidden="true">
            <ellipse cx="32" cy="14" rx="24" ry="6" fill="#2F4F3E" opacity="0.16" />
            <ellipse cx="32" cy="11" rx="25" ry="6.5" fill="#7FB89F" />
          </svg>
        </div>
      ) : (
        <div className="relative flex flex-col items-center">
          <div className="relative z-10 -mb-2.5">
            <FlowerSVG emotionId={emotionId} size={52} uid={`gp-${uid}`} />
          </div>
          <svg width="56" height="50" viewBox="0 0 56 50" aria-hidden="true" className="-mt-1">
            <ellipse cx="28" cy="44" rx="15" ry="4.2" fill="#2F4F3E" opacity="0.16" />
            <path
              d="M28 43 C32 28 24 16 28 2"
              stroke="#5E8F6B"
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
            />
            <ellipse
              cx="19"
              cy="28"
              rx="10"
              ry="3.4"
              fill="#78A884"
              transform="rotate(30 19 28)"
            />
            <ellipse
              cx="37"
              cy="28"
              rx="10"
              ry="3.4"
              fill="#5B8F69"
              transform="rotate(-30 37 28)"
            />
          </svg>
        </div>
      )}
      {secondaryEmotionId && (
        <div className="absolute -right-2 top-3 z-20 bg-white/70 rounded-full p-0.5 shadow-sm">
          <FlowerSVG emotionId={secondaryEmotionId} size={18} uid={`gp-bud-${uid}`} />
        </div>
      )}
    </div>
  );
}

function MiniWeekParcelPreview({ flowers, layout, compact = false }) {
  const { flowerCells, decorCells } = resolveWeekGridPlacement(flowers, layout);
  const decorIds = Object.keys(decorCells);
  const isEmpty = flowers.length === 0 && decorIds.length === 0;

  if (isEmpty) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center opacity-70">
        <div className={`${compact ? 'w-8' : 'w-12'} h-1 rounded-full bg-[#8F7F65] mb-1.5`} />
        {!compact && <div className="w-8 h-1 rounded-full bg-[#8F7F65]/70" />}
      </div>
    );
  }

  const items = [];
  decorIds.forEach((id) => {
    const cell = decorCells[id];
    items.push({ kind: 'decor', id, col: cell.col, row: cell.row });
  });
  flowers.forEach((f) => {
    const cell = flowerCells[f.date];
    if (cell) {
      items.push({ kind: 'flower', id: f.date, emotionId: f.emotionId, col: cell.col, row: cell.row });
    }
  });
  items.sort((a, b) => a.row - b.row || a.col - b.col);

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div
        className="absolute inset-x-0 top-0 h-[36%] opacity-70 pointer-events-none"
        style={{ background: 'linear-gradient(180deg, #F1EBDD 0%, #D6E4D1 100%)' }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-[68%] rounded-t-[40%] pointer-events-none"
        style={{ background: 'linear-gradient(180deg, #B5D0AC 0%, #8FB693 100%)' }}
      />
      {items.map((it) => {
        const leftPct = 12 + it.col * 19;
        const topPct = 34 + it.row * 19;
        const scale = 0.78 + it.row * 0.08;
        return (
          <div
            key={`${it.kind}-${it.id}`}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              transform: `translate(-50%, -50%) scale(${scale})`,
              zIndex: 2 + it.row * 5 + it.col,
            }}
            className="absolute pointer-events-none"
          >
            {it.kind === 'decor' ? (
              <ZenDecorSVG type={it.id} size={compact ? 14 : 22} animate={false} />
            ) : compact ? (
              <MiniFlowerSVG emotionId={it.emotionId} size={15} />
            ) : (
              <FlowerSVG emotionId={it.emotionId} size={22} uid={`mini-${it.id}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// ANA UYGULAMA (BLOOMORA v1.0 MVP + ZEN BAHÇESİ & HAFTALIK BUKET)
// ============================================================================

export default function App() {
  const [entries, setEntries] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ENTRIES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Bellek içi devam et
    }
    const sample = generateSampleData();
    try {
      localStorage.setItem(STORAGE_KEY_ENTRIES, JSON.stringify(sample));
    } catch {
      // Sessizce geç
    }
    return sample;
  });

  const [nextMonthGoal, setNextMonthGoal] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_GOAL);
      if (saved) return JSON.parse(saved);
    } catch {
      // Bellek içi devam et
    }
    return null;
  });

  const [gardenLayouts, setGardenLayouts] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LAYOUTS);
      if (saved) return migrateGardenLayouts(JSON.parse(saved));
    } catch {
      // Bellek içi devam et
    }
    return {};
  });

  const [savedBouquets, setSavedBouquets] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_BOUQUETS);
      if (saved) return JSON.parse(saved);
    } catch {
      // Bellek içi devam et
    }
    return {};
  });

  const [isEditMode, setIsEditMode] = useState(false);
  const [activeDrag, setActiveDrag] = useState(null);
  const [lastMoveUndo, setLastMoveUndo] = useState(null);
  const [justSettledKey, setJustSettledKey] = useState(null);
  const [decorDrawerOpen, setDecorDrawerOpen] = useState(true);
  const gardenBoxRef = useRef(null);
  const mainScrollRef = useRef(null);
  const pendingPressRef = useRef(null);
  const activeDragRef = useRef(null);
  const settleTimerRef = useRef(null);

  const [showBouquetModal, setShowBouquetModal] = useState(false);
  const [bouquetRibbon, setBouquetRibbon] = useState('adacayi');
  const [bouquetTitle, setBouquetTitle] = useState('');

  // 3 temiz sekme: bahce | harita | oneri (Komşular v1.0'dan çıkarıldı)
  const [activeTab, setActiveTab] = useState('bahce');
  const [subScreen, setSubScreen] = useState(null); // null | 'select' | 'soften'
  const [softenReturnTo, setSoftenReturnTo] = useState('bahce'); // 'bahce' | 'select'

  // iPhone safe-area için viewport-fit=cover ekle
  useEffect(() => {
    try {
      let meta = document.querySelector('meta[name="viewport"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
        document.head.appendChild(meta);
      } else if (!meta.content.includes('viewport-fit=cover')) {
        meta.content = `${meta.content}, viewport-fit=cover`;
      }
    } catch {
      // Sessizce geç
    }
  }, []);
  const [gardenZoomMode, setGardenZoomMode] = useState('hafta');
  const [zoomAnimKey, setZoomAnimKey] = useState(0);
  const [zoomDirection, setZoomDirection] = useState('out');

  const [today, setToday] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const todayKey = useMemo(() => toDateKey(today), [today]);
  const currentMonday = useMemo(() => getMondayOfWeek(today), [today]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const fresh = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (toDateKey(fresh) !== toDateKey(today)) {
        setToday(fresh);
        setSelectedMonday(getMondayOfWeek(fresh));
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [today]);

  const [selectedMonday, setSelectedMonday] = useState(() => getMondayOfWeek(new Date()));
  const [selectedMonthDate, setSelectedMonthDate] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [mapMonthDate, setMapMonthDate] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [adviceMonthDate, setAdviceMonthDate] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );

  // Duygu Seç ekranı durumu (ikinci tomurcuk + kompost notu)
  const [pickedEmotion, setPickedEmotion] = useState(null);
  const [pickedSecondary, setPickedSecondary] = useState(null);
  const [addingSecondBud, setAddingSecondBud] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [isCompostMode, setIsCompostMode] = useState(false);

  // Etkileşim & Modal durumları
  const [justPlantedDate, setJustPlantedDate] = useState(null);
  const [inspectedEntry, setInspectedEntry] = useState(null);
  const [inspectedMapDay, setInspectedMapDay] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalDraftText, setGoalDraftText] = useState('');
  const [goalDraftEmotion, setGoalDraftEmotion] = useState('sakin');
  const [allMapScale, setAllMapScale] = useState(1);

  // "Bu anı yumuşat" nefes döngüsü
  const [breathPhase, setBreathPhase] = useState('in');
  const [doneExercises, setDoneExercises] = useState({});

  const toastTimerRef = useRef(null);
  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2800);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ENTRIES, JSON.stringify(entries));
    } catch {
      // Bellek içi saklama aktif
    }
  }, [entries]);

  useEffect(() => {
    try {
      if (nextMonthGoal) {
        localStorage.setItem(STORAGE_KEY_GOAL, JSON.stringify(nextMonthGoal));
      } else {
        localStorage.removeItem(STORAGE_KEY_GOAL);
      }
    } catch {
      // Sessizce geç
    }
  }, [nextMonthGoal]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_LAYOUTS, JSON.stringify(gardenLayouts));
    } catch {
      // Sessizce geç
    }
  }, [gardenLayouts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOUQUETS, JSON.stringify(savedBouquets));
    } catch {
      // Sessizce geç
    }
  }, [savedBouquets]);

  useEffect(() => {
    if (subScreen !== 'soften') return;
    setBreathPhase('in');
    const interval = setInterval(() => {
      setBreathPhase((prev) => (prev === 'in' ? 'out' : 'in'));
    }, 4000);
    return () => clearInterval(interval);
  }, [subScreen]);

  const switchGardenMode = (nextMode) => {
    if (nextMode === gardenZoomMode) return;
    const order = { hafta: 0, ay: 1, tumu: 2 };
    setZoomDirection(order[nextMode] > order[gardenZoomMode] ? 'out' : 'in');
    setGardenZoomMode(nextMode);
    setZoomAnimKey((k) => k + 1);
    setInspectedEntry(null);
  };

  const openWeekFromParcel = (mondayDate) => {
    setSelectedMonday(mondayDate);
    setZoomDirection('in');
    setGardenZoomMode('hafta');
    setZoomAnimKey((k) => k + 1);
    setInspectedEntry(null);
  };

  const openSelectEmotion = () => {
    const existing = entries[todayKey];
    setPickedEmotion(existing ? existing.emotionId : null);
    setPickedSecondary(existing ? existing.secondaryEmotionId || null : null);
    setAddingSecondBud(false);
    setNoteInput(existing ? existing.note || '' : '');
    setIsCompostMode(false);
    setSubScreen('select');
  };

  const handlePlantSeed = () => {
    if (!pickedEmotion) {
      showToast('Önce bir çiçek ya da "Sisli" seçeneğini seç.');
      return;
    }
    const existing = entries[todayKey];
    const finalNote = isCompostMode ? '' : noteInput.trim();
    const newEntry = {
      date: todayKey,
      emotionId: pickedEmotion,
      secondaryEmotionId: pickedSecondary && pickedSecondary !== pickedEmotion ? pickedSecondary : null,
      note: finalNote,
      composted: isCompostMode && noteInput.trim().length > 0,
      herbarium: existing ? !!existing.herbarium : false,
      createdAt: Date.now(),
    };
    const nextEntriesMap = { ...entries, [todayKey]: newEntry };
    const curWeekKey = toDateKey(currentMonday);
    const curWeekDays = getWeekDays(currentMonday);
    const curWeekEntries = curWeekDays
      .map((d, idx) => {
        const k = toDateKey(d);
        return nextEntriesMap[k] ? { ...nextEntriesMap[k], dayIdx: idx } : null;
      })
      .filter(Boolean);

    setEntries(nextEntriesMap);
    setGardenLayouts((prev) => {
      const existingLayout = prev[curWeekKey] || { flowers: {}, decor: {} };
      if (isValidGridCell(existingLayout.flowers?.[todayKey])) {
        return prev;
      }
      const otherEntries = curWeekEntries.filter((it) => it.date !== todayKey);
      const { occupiedMap } = resolveWeekGridPlacement(otherEntries, existingLayout);
      const occupiedSet = new Set(Object.keys(occupiedMap));
      const todayDayIdx = getWeekdayIndex(today);
      const preferred = DEFAULT_DAY_GRID_SLOTS[todayDayIdx] || { col: 2, row: 1 };
      const freeCell = findNearestEmptyCell(preferred, occupiedSet);
      return {
        ...prev,
        [curWeekKey]: {
          ...existingLayout,
          flowers: { ...(existingLayout.flowers || {}), [todayKey]: freeCell },
        },
      };
    });
    setSelectedMonday(currentMonday);
    setGardenZoomMode('hafta');
    setSubScreen(null);
    setActiveTab('bahce');
    setJustPlantedDate(todayKey);
    if (isCompostMode && noteInput.trim().length > 0) {
      showToast('Notun toprağa karıştı; çiçeğin bahçene eklendi.');
    } else {
      showToast(`${EMOTION_MAP[pickedEmotion].flowerName} bahçene eklendi.`);
    }
    setTimeout(() => setJustPlantedDate(null), 1800);
  };

  const handleOpenSoftenMoment = (origin = 'bahce') => {
    setSoftenReturnTo(origin);
    setDoneExercises({});
    setSubScreen('soften');
  };

  const toggleHerbarium = (dateKey) => {
    const target = entries[dateKey];
    if (!target) return;
    const nextVal = !target.herbarium;
    const updated = { ...target, herbarium: nextVal };

    setEntries((prev) => ({ ...prev, [dateKey]: updated }));
    if (inspectedEntry?.date === dateKey) {
      setInspectedEntry((cur) => (cur ? { ...cur, herbarium: nextVal } : null));
    }
    showToast(
      nextVal
        ? 'Bu anı Herbaryum defterine kurutulup saklandı.'
        : 'Anı Herbaryum’dan çıkarıldı.'
    );
  };

  const selectedWeekKey = useMemo(() => toDateKey(selectedMonday), [selectedMonday]);
  const currentWeekLayout = gardenLayouts[selectedWeekKey] || { flowers: {}, decor: {} };

  const cloneWeekLayout = (layout) => ({
    flowers: { ...(layout?.flowers || {}) },
    decor: { ...(layout?.decor || {}) },
  });

  const triggerSettleBounce = useCallback((key) => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    setJustSettledKey(key);
    settleTimerRef.current = setTimeout(() => setJustSettledKey(null), 460);
  }, []);

  const commitGridPlacement = useCallback(
    (drag, targetCell) => {
      if (!drag || !isValidGridCell(targetCell)) return;
      const wKey = selectedWeekKey;
      const weekDaysList = getWeekDays(selectedMonday);
      const weekEnts = weekDaysList
        .map((d, idx) => {
          const dk = toDateKey(d);
          return entries[dk] ? { ...entries[dk], dayIdx: idx } : null;
        })
        .filter(Boolean);

      const prevWeekLayout = cloneWeekLayout(gardenLayouts[wKey]);
      const { flowerCells, decorCells, occupiedMap } = resolveWeekGridPlacement(
        weekEnts,
        prevWeekLayout
      );
      const targetK = cellKey(targetCell.col, targetCell.row);
      const occupant = occupiedMap[targetK];
      const isSameItem = occupant && occupant.kind === drag.kind && occupant.id === drag.id;
      if (isSameItem) return;

      const nextFlowers = { ...flowerCells };
      const nextDecor = { ...decorCells };
      const origin =
        drag.originCell ||
        (drag.kind === 'flower' ? flowerCells[drag.id] : decorCells[drag.id]) ||
        null;

      if (occupant && !isSameItem) {
        if (origin && isValidGridCell(origin)) {
          if (occupant.kind === 'flower') nextFlowers[occupant.id] = { ...origin };
          else nextDecor[occupant.id] = { ...origin };
        } else {
          const occSet = new Set(Object.keys(occupiedMap));
          occSet.add(targetK);
          const fallback = findNearestEmptyCell(targetCell, occSet);
          if (occupant.kind === 'flower') nextFlowers[occupant.id] = fallback;
          else nextDecor[occupant.id] = fallback;
        }
      }

      if (drag.kind === 'flower') {
        nextFlowers[drag.id] = { col: targetCell.col, row: targetCell.row };
      } else {
        nextDecor[drag.id] = { col: targetCell.col, row: targetCell.row };
      }

      setLastMoveUndo({ weekKey: wKey, prevLayout: prevWeekLayout });
      setGardenLayouts((prev) => ({
        ...prev,
        [wKey]: { flowers: nextFlowers, decor: nextDecor },
      }));
      triggerSettleBounce(`${drag.kind}:${drag.id}`);
    },
    [entries, gardenLayouts, selectedMonday, selectedWeekKey, triggerSettleBounce]
  );

  const handleToggleZenDecor = useCallback(
    (decorItem) => {
      const wKey = selectedWeekKey;
      const weekDaysList = getWeekDays(selectedMonday);
      const weekEnts = weekDaysList
        .map((d, idx) => {
          const dk = toDateKey(d);
          return entries[dk] ? { ...entries[dk], dayIdx: idx } : null;
        })
        .filter(Boolean);

      const prevWeekLayout = cloneWeekLayout(gardenLayouts[wKey]);
      const { flowerCells, decorCells, occupiedMap } = resolveWeekGridPlacement(
        weekEnts,
        prevWeekLayout
      );
      const nextDecor = { ...decorCells };
      let placed = false;

      if (nextDecor[decorItem.id]) {
        delete nextDecor[decorItem.id];
      } else {
        const occupiedSet = new Set(Object.keys(occupiedMap));
        nextDecor[decorItem.id] = findNearestEmptyCell(decorItem.defaultCell, occupiedSet);
        placed = true;
      }

      setLastMoveUndo({ weekKey: wKey, prevLayout: prevWeekLayout });
      setGardenLayouts((prev) => ({
        ...prev,
        [wKey]: { flowers: flowerCells, decor: nextDecor },
      }));
      if (placed) triggerSettleBounce(`decor:${decorItem.id}`);
    },
    [entries, gardenLayouts, selectedMonday, selectedWeekKey, triggerSettleBounce]
  );

  const handleUndoLastMove = useCallback(() => {
    if (!lastMoveUndo || lastMoveUndo.weekKey !== selectedWeekKey) return;
    const snap = lastMoveUndo;
    setGardenLayouts((prev) => ({
      ...prev,
      [snap.weekKey]: cloneWeekLayout(snap.prevLayout),
    }));
    setLastMoveUndo(null);
    showToast('Son taşıma geri alındı.');
  }, [lastMoveUndo, selectedWeekKey, showToast]);

  const computeDragPosition = useCallback((clientX, clientY) => {
    const box = gardenBoxRef.current;
    if (!box) return null;
    const rect = box.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    const liftedY = relY - DRAG_LIFT_OFFSET_Y;
    const xPct = (relX / rect.width) * 100;
    const yPct = (liftedY / rect.height) * 100;
    const insideGarden =
      relX >= -24 &&
      relX <= rect.width + 24 &&
      liftedY >= rect.height * 0.28 &&
      liftedY <= rect.height + 28;
    const targetCell = insideGarden ? percentToGridCell(xPct, yPct) : null;
    return { pointerX: relX, pointerY: relY, targetCell };
  }, []);

  const clearPendingPress = useCallback(() => {
    if (pendingPressRef.current?.timer) {
      clearTimeout(pendingPressRef.current.timer);
    }
    pendingPressRef.current = null;
  }, []);

  const toggleEditMode = useCallback(() => {
    const next = !isEditMode;
    setIsEditMode(next);
    if (next) {
      setInspectedEntry(null);
      setDecorDrawerOpen(true);
      if (mainScrollRef.current && gardenBoxRef.current) {
        const mainEl = mainScrollRef.current;
        const boxTop = gardenBoxRef.current.offsetTop;
        mainEl.scrollTo({ top: Math.max(0, boxTop - 16), behavior: 'smooth' });
      }
    } else {
      clearPendingPress();
      activeDragRef.current = null;
      setActiveDrag(null);
    }
  }, [isEditMode, clearPendingPress]);

  // Sekme veya alt ekran değişince düzenleme modundan çık
  useEffect(() => {
    if (activeTab !== 'bahce' || subScreen || gardenZoomMode !== 'hafta') {
      setIsEditMode(false);
      clearPendingPress();
      activeDragRef.current = null;
      setActiveDrag(null);
    }
  }, [activeTab, subScreen, gardenZoomMode, clearPendingPress]);

  const startGardenItemPress = (e, itemInfo) => {
    if (e.button !== undefined && e.button !== 0) return;
    clearPendingPress();

    // Düzenleme modu kapalıysa kısa dokunma çiçeğin notunu açsın, sayfa normal kaysın
    if (!isEditMode) {
      if (itemInfo.kind === 'flower' && itemInfo.entryItem) {
        setInspectedEntry((cur) =>
          cur?.date === itemInfo.entryItem.date ? null : itemInfo.entryItem
        );
      }
      return;
    }

    // Düzenleme modunda ekran kilitli: basılı tutulan cisim doğrudan havalanır ve kayar
    e.preventDefault();
    e.stopPropagation();
    const pos = computeDragPosition(e.clientX, e.clientY);
    if (!pos) return;
    const dragObj = {
      kind: itemInfo.kind,
      id: itemInfo.id,
      source: 'garden',
      originCell: itemInfo.originCell,
      emotionId: itemInfo.emotionId || null,
      secondaryEmotionId: itemInfo.secondaryEmotionId || null,
      pointerX: pos.pointerX,
      pointerY: pos.pointerY,
      targetCell: pos.targetCell || itemInfo.originCell,
    };
    activeDragRef.current = dragObj;
    setActiveDrag(dragObj);
    setInspectedEntry(null);
  };

  const startDrawerDecorPress = (e, decorItem) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (!isEditMode) return;
    e.preventDefault();
    e.stopPropagation();
    clearPendingPress();
    pendingPressRef.current = {
      kind: 'decor',
      id: decorItem.id,
      decorItem,
      source: 'drawer',
      originCell: currentWeekLayout.decor?.[decorItem.id] || null,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
      timer: null,
    };
  };

  useEffect(() => {
    const onWindowPointerMove = (e) => {
      if (activeDragRef.current) {
        if (e.cancelable) e.preventDefault();
        const pos = computeDragPosition(e.clientX, e.clientY);
        if (!pos) return;
        const updated = {
          ...activeDragRef.current,
          pointerX: pos.pointerX,
          pointerY: pos.pointerY,
          targetCell: pos.targetCell,
        };
        activeDragRef.current = updated;
        setActiveDrag(updated);
        return;
      }

      const pending = pendingPressRef.current;
      if (!pending) return;
      if (e.cancelable) e.preventDefault();
      pending.lastX = e.clientX;
      pending.lastY = e.clientY;
      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);

      if (pending.source === 'drawer' && dist > 5) {
        const pos = computeDragPosition(e.clientX, e.clientY);
        if (!pos) return;
        const dragObj = {
          kind: 'decor',
          id: pending.id,
          source: 'drawer',
          originCell: pending.originCell,
          pointerX: pos.pointerX,
          pointerY: pos.pointerY,
          targetCell: pos.targetCell,
        };
        pendingPressRef.current = null;
        activeDragRef.current = dragObj;
        setActiveDrag(dragObj);
        setInspectedEntry(null);
      }
    };

    const onWindowPointerEnd = () => {
      if (activeDragRef.current) {
        const drag = activeDragRef.current;
        activeDragRef.current = null;
        setActiveDrag(null);
        if (drag.targetCell) {
          commitGridPlacement(drag, drag.targetCell);
        }
        return;
      }

      const pending = pendingPressRef.current;
      if (pending) {
        clearPendingPress();
        if (!pending.moved && pending.source === 'drawer' && pending.decorItem) {
          handleToggleZenDecor(pending.decorItem);
        }
      }
    };

    const onWindowTouchMove = (e) => {
      if (isEditMode && e.cancelable) {
        e.preventDefault();
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
    };
  }, [isEditMode, clearPendingPress, commitGridPlacement, computeDragPosition, handleToggleZenDecor]);

  const handleOpenBouquet = () => {
    const existing = savedBouquets[selectedWeekKey];
    setBouquetRibbon(existing?.ribbon || 'adacayi');
    setBouquetTitle(existing?.title || `${formatWeekRange(selectedMonday)} Buketim`);
    setShowBouquetModal(true);
  };

  const handleSaveBouquet = () => {
    setSavedBouquets((prev) => ({
      ...prev,
      [selectedWeekKey]: {
        ribbon: bouquetRibbon,
        title: bouquetTitle.trim() || `${formatWeekRange(selectedMonday)} Buketim`,
      },
    }));
    setShowBouquetModal(false);
    showToast('Haftalık buketin bağlanıp saklandı.');
  };

  const shareOrDownloadCanvas = async (canvas, filename, shareTitle, fallbackToast) => {
    const triggerDownload = () => {
      const link = document.createElement('a');
      link.download = filename;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast(fallbackToast);
    };

    try {
      if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], title: shareTitle });
              return;
            } catch (err) {
              if (err && err.name === 'AbortError') return;
            }
          }
        }
      }
    } catch {
      // Paylaşım desteklenmiyorsa indirmeye düş
    }
    triggerDownload();
  };

  const handleDownloadBouquet = () => {
    try {
      const canvas = document.createElement('canvas');
      const W = 760;
      const H = 960;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      const ribbonObj = RIBBON_OPTIONS.find((r) => r.id === bouquetRibbon) || RIBBON_OPTIONS[0];

      ctx.fillStyle = '#F4F1E8';
      ctx.fillRect(0, 0, W, H);

      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      };

      ctx.fillStyle = '#FFFFFF';
      roundRect(44, 44, W - 88, H - 88, 36);
      ctx.fill();

      // Başlık
      ctx.fillStyle = '#2F4F3E';
      ctx.font = '800 34px Nunito, sans-serif';
      const titleText = bouquetTitle.trim() || `${formatWeekRange(selectedMonday)} Buketim`;
      const tw = ctx.measureText(titleText).width;
      ctx.fillText(titleText, (W - tw) / 2, 128);

      ctx.fillStyle = '#6B7D72';
      ctx.font = '600 21px Nunito, sans-serif';
      const subText = `Bloomora • ${formatWeekRange(selectedMonday)} • ${selectedWeekEntries.length} çiçek`;
      const sw = ctx.measureText(subText).width;
      ctx.fillText(subText, (W - sw) / 2, 166);

      // Keten sarma kâğıdı (koni)
      ctx.fillStyle = '#EFE9DC';
      ctx.beginPath();
      ctx.moveTo(215, 420);
      ctx.lineTo(545, 420);
      ctx.lineTo(422, 745);
      ctx.lineTo(338, 745);
      ctx.closePath();
      ctx.fill();

      // Saplar ve çiçek başları (yelpaze dizilimi)
      const count = selectedWeekEntries.length;
      selectedWeekEntries.forEach((entry, i) => {
        const emo = EMOTION_MAP[entry.emotionId];
        const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
        const fx = 380 + spread * 135;
        const fy = 365 + Math.abs(spread) * 55 + (i % 2 === 0 ? -16 : 14);

        // Sap
        ctx.strokeStyle = '#5B7F67';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(fx, fy + 20);
        ctx.quadraticCurveTo(380 + spread * 35, 530, 380, 665);
        ctx.stroke();

        // Katmanlı pastel çiçek yaprakları
        for (let p = 0; p < 6; p++) {
          const ang = (p * Math.PI) / 3;
          ctx.fillStyle = emo.color;
          ctx.beginPath();
          ctx.ellipse(
            fx + Math.cos(ang) * 22,
            fy + Math.sin(ang) * 22,
            24,
            16,
            ang,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.fillStyle = '#F7E3A8';
        ctx.beginPath();
        ctx.arc(fx, fy, 12, 0, Math.PI * 2);
        ctx.fill();
      });

      // Kurdele ve fiyonk
      ctx.fillStyle = ribbonObj.color;
      roundRect(318, 608, 124, 34, 14);
      ctx.fill();

      ctx.fillStyle = ribbonObj.dark;
      ctx.beginPath();
      ctx.ellipse(346, 625, 28, 16, -0.35, 0, Math.PI * 2);
      ctx.ellipse(414, 625, 28, 16, 0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = ribbonObj.color;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(366, 636);
      ctx.quadraticCurveTo(345, 695, 325, 735);
      ctx.moveTo(394, 636);
      ctx.quadraticCurveTo(415, 695, 435, 735);
      ctx.stroke();

      // Alt not
      ctx.fillStyle = '#5E7065';
      ctx.font = '700 20px Nunito, sans-serif';
      const foot = 'Her duygu bir çiçektir.';
      const fw = ctx.measureText(foot).width;
      ctx.fillText(foot, (W - fw) / 2, 855);

      shareOrDownloadCanvas(
        canvas,
        `bloomora-buket-${selectedWeekKey}.png`,
        titleText,
        'Haftalık buket görseli indirildi.'
      );
    } catch {
      showToast('Buket görseli hazırlanırken bir sorun oluştu.');
    }
  };

  const handleResetToSample = () => {
    const fresh = generateSampleData();
    setEntries(fresh);
    setNextMonthGoal(null);
    setGardenLayouts({});
    setSavedBouquets({});
    setIsEditMode(false);
    setLastMoveUndo(null);
    setSelectedMonday(currentMonday);
    setGardenZoomMode('hafta');
    setInspectedEntry(null);
    setShowResetModal(false);
    showToast('3 aylık örnek bahçe verisi yeniden yüklendi.');
  };

  const handleClearAll = () => {
    setEntries({});
    setNextMonthGoal(null);
    setGardenLayouts({});
    setSavedBouquets({});
    setIsEditMode(false);
    setLastMoveUndo(null);
    setSelectedMonday(currentMonday);
    setGardenZoomMode('hafta');
    setInspectedEntry(null);
    setShowResetModal(false);
    showToast('Tüm bahçe kayıtları temizlendi.');
  };

  // ============================================================================
  // HESAPLANAN VERİLER
  // ============================================================================

  const selectedWeekDays = useMemo(() => getWeekDays(selectedMonday), [selectedMonday]);
  const selectedWeekEntries = useMemo(() => {
    return selectedWeekDays
      .map((d, dayIdx) => {
        const key = toDateKey(d);
        const item = entries[key];
        return item ? { ...item, dateObj: d, dayIdx } : null;
      })
      .filter(Boolean);
  }, [selectedWeekDays, entries]);

  const earliestMonday = useMemo(() => {
    const keys = Object.keys(entries).sort();
    if (keys.length === 0) return currentMonday;
    const firstMon = getMondayOfWeek(parseDateKey(keys[0]));
    return firstMon < currentMonday ? firstMon : currentMonday;
  }, [entries, currentMonday]);

  const isCurrentWeek = toDateKey(selectedMonday) === toDateKey(currentMonday);
  const isCompletedWeek = selectedMonday < currentMonday;

  const gardenHeadline = useMemo(() => {
    if (isCurrentWeek && entries[todayKey]) {
      const emo = EMOTION_MAP[entries[todayKey].emotionId];
      return `Bahçen bugün ${emo.adjective} görünüyor`;
    }
    if (selectedWeekEntries.length > 0) {
      const counts = {};
      selectedWeekEntries.forEach((e) => {
        counts[e.emotionId] = (counts[e.emotionId] || 0) + 1;
      });
      const topId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
      return isCurrentWeek
        ? `Bahçen bu hafta ${EMOTION_MAP[topId].adjective} görünüyor`
        : `Bu hafta daha çok ${EMOTION_MAP[topId].pastTense}`;
    }
    return isCurrentWeek
      ? 'Bahçen bugün yeni tohumunu bekliyor'
      : 'Toprak bu hafta dinlenmiş';
  }, [isCurrentWeek, entries, todayKey, selectedWeekEntries]);

  const herbariumEntries = useMemo(() => {
    return Object.values(entries)
      .filter((e) => e.herbarium)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [entries]);

  const allStats = useMemo(() => {
    const allList = Object.values(entries);
    if (allList.length === 0) {
      return { totalWeeks: 0, totalFlowers: 0, topEmotion: null, monthsData: [] };
    }

    const sortedKeys = allList.map((e) => e.date).sort();
    const earliestDate = parseDateKey(sortedKeys[0]);
    const startMonday = getMondayOfWeek(earliestDate);
    const monthsMap = new Map();
    const uniqueWeekKeys = new Set();

    let cursorMon = new Date(startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate());
    while (cursorMon <= currentMonday) {
      const wKey = toDateKey(cursorMon);
      uniqueWeekKeys.add(wKey);
      const days = getWeekDays(cursorMon);
      const weekFlowers = days.map((d) => entries[toDateKey(d)]).filter(Boolean);
      const mYear = cursorMon.getFullYear();
      const mMonth = cursorMon.getMonth();
      const mKey = `${mYear}-${String(mMonth).padStart(2, '0')}`;

      if (!monthsMap.has(mKey)) {
        monthsMap.set(mKey, {
          year: mYear,
          month: mMonth,
          label: `${MONTHS_TR[mMonth]} ${mYear}`,
          weeks: [],
        });
      }
      monthsMap.get(mKey).weeks.push({
        monday: new Date(cursorMon.getFullYear(), cursorMon.getMonth(), cursorMon.getDate()),
        weekKey: wKey,
        label: formatWeekRange(cursorMon),
        flowers: weekFlowers,
      });

      cursorMon = addDays(cursorMon, 7);
    }

    const monthsData = Array.from(monthsMap.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([, group]) => group);

    const emoCounts = {};
    allList.forEach((e) => {
      emoCounts[e.emotionId] = (emoCounts[e.emotionId] || 0) + 1;
    });
    const topEmoId = Object.entries(emoCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

    return {
      totalWeeks: uniqueWeekKeys.size,
      totalFlowers: allList.length,
      topEmotion: topEmoId ? EMOTION_MAP[topEmoId] : null,
      monthsData,
    };
  }, [entries, currentMonday]);

  const mapMonthInfo = useMemo(() => {
    const y = mapMonthDate.getFullYear();
    const m = mapMonthDate.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const firstWeekday = getWeekdayIndex(new Date(y, m, 1));

    const cells = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ empty: true, key: `pad-${i}` });
    }

    const counts = {};
    let totalCount = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(y, m, day);
      const key = toDateKey(d);
      const entry = entries[key] || null;
      if (entry) {
        counts[entry.emotionId] = (counts[entry.emotionId] || 0) + 1;
        totalCount++;
      }
      cells.push({ empty: false, day, date: d, key, entry });
    }

    const topId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const summarySentence = topId
      ? `Bu ay en çok ${EMOTION_MAP[topId].pastTense}.`
      : 'Bu ay henüz bahçene tohum ekilmedi.';

    return {
      year: y,
      month: m,
      label: `${MONTHS_TR[m]} ${y}`,
      cells,
      counts,
      totalCount,
      topEmotion: topId ? EMOTION_MAP[topId] : null,
      summarySentence,
    };
  }, [mapMonthDate, entries]);

  const handleShareMap = () => {
    try {
      const canvas = document.createElement('canvas');
      const W = 780;
      const H = 1020;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#F4F1E8';
      ctx.fillRect(0, 0, W, H);

      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
      };

      ctx.fillStyle = '#FFFFFF';
      roundRect(44, 44, W - 88, H - 88, 36);
      ctx.fill();

      ctx.fillStyle = '#2F4F3E';
      ctx.font = '800 36px Nunito, sans-serif';
      ctx.fillText('Bloomora', 84, 118);

      ctx.fillStyle = '#5E7065';
      ctx.font = '600 23px Nunito, sans-serif';
      ctx.fillText(`${mapMonthInfo.label} • Duygu Haritası`, 84, 156);

      const startX = 88;
      const startY = 222;
      const cellSize = 74;
      const gap = 14;

      ctx.font = '700 18px Nunito, sans-serif';
      ctx.fillStyle = '#6B7C72';
      DAYS_SHORT_TR.forEach((dayLabel, i) => {
        ctx.fillText(dayLabel, startX + i * (cellSize + gap) + 18, startY - 18);
      });

      mapMonthInfo.cells.forEach((cell, idx) => {
        if (cell.empty) return;
        const col = idx % 7;
        const row = Math.floor(idx / 7);
        const cx = startX + col * (cellSize + gap);
        const cy = startY + row * (cellSize + gap);

        ctx.fillStyle = cell.entry
          ? cell.entry.emotionId === 'kizgin'
            ? '#D4503E'
            : EMOTION_MAP[cell.entry.emotionId].color
          : '#E6E2D8';
        roundRect(cx, cy, cellSize, cellSize, 18);
        ctx.fill();

        ctx.fillStyle = cell.entry
          ? cell.entry.emotionId === 'kizgin'
            ? '#FFFFFF'
            : '#2F4F3E'
          : '#6E6B63';
        ctx.font = '700 22px Nunito, sans-serif';
        const txt = String(cell.day);
        const tw = ctx.measureText(txt).width;
        ctx.fillText(txt, cx + (cellSize - tw) / 2, cy + 45);
      });

      ctx.fillStyle = '#2F4F3E';
      ctx.font = '700 26px Nunito, sans-serif';
      ctx.fillText(mapMonthInfo.summarySentence, 84, 782);

      ALL_EMOTIONS.forEach((emo, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const lx = 84 + col * 210;
        const ly = 838 + row * 40;

        ctx.fillStyle = emo.color;
        ctx.beginPath();
        ctx.arc(lx + 10, ly - 7, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#4A5D52';
        ctx.font = '600 19px Nunito, sans-serif';
        const name = emo.shortLabel || emo.label;
        ctx.fillText(`${name} (${mapMonthInfo.counts[emo.id] || 0})`, lx + 28, ly);
      });

      shareOrDownloadCanvas(
        canvas,
        `bloomora-harita-${mapMonthInfo.year}-${String(mapMonthInfo.month + 1).padStart(2, '0')}.png`,
        `Bloomora • ${mapMonthInfo.label} Duygu Haritası`,
        'Duygu haritası görsel olarak indirildi.'
      );
    } catch {
      showToast('Görsel hazırlanırken bir sorun oluştu.');
    }
  };

  const adviceInfo = useMemo(() => {
    const y = adviceMonthDate.getFullYear();
    const m = adviceMonthDate.getMonth();
    const monthEntries = Object.values(entries).filter((e) => {
      const d = parseDateKey(e.date);
      return d.getFullYear() === y && d.getMonth() === m;
    });

    const allEntries = Object.values(entries);
    const sourceEntries = monthEntries.length > 0 ? monthEntries : allEntries;

    const counts = {};
    monthEntries.forEach((e) => {
      counts[e.emotionId] = (counts[e.emotionId] || 0) + 1;
    });

    const topMonthId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const flowerOfMonth = topMonthId
      ? { emotion: EMOTION_MAP[topMonthId], count: counts[topMonthId] }
      : null;

    const suggestions = [];

    const heavyEmotions = ['yorgun', 'kizgin', 'huzunlu'];
    const dayHeavyCounts = {};
    sourceEntries.forEach((e) => {
      if (heavyEmotions.includes(e.emotionId)) {
        const wDay = getWeekdayIndex(parseDateKey(e.date));
        const key = `${wDay}-${e.emotionId}`;
        dayHeavyCounts[key] = (dayHeavyCounts[key] || 0) + 1;
      }
    });
    const topHeavy = Object.entries(dayHeavyCounts).sort((a, b) => b[1] - a[1])[0];
    if (topHeavy && topHeavy[1] >= 2) {
      const [wDayStr, emoId] = topHeavy[0].split('-');
      const dayName = DAYS_FULL_TR[Number(wDayStr)];
      const emo = EMOTION_MAP[emoId];
      suggestions.push({
        tag: 'Haftalık Ritim',
        title: `${dayName} günlerine küçük bir mola ekle`,
        text: `${emo.label} hissettiğin günler sık sık ${dayName} gününe denk gelmiş. O günün ortasına 10 dakikalık sessiz bir nefes aralığı ayırmak iyi hissettirebilir.`,
      });
    } else {
      suggestions.push({
        tag: 'Haftalık Ritim',
        title: 'Haftanın ortasında küçük bir durak',
        text: 'Duyguların hafta boyunca dengeli dağılıyor. Haftanın ortasına sadece kendin için ayırdığın kısa bir çay ya da pencere molası eklemek bu dengeyi besler.',
      });
    }

    const wordFreq = {};
    sourceEntries.forEach((e) => {
      if (!e.note) return;
      const tokens = e.note
        .toLowerCase()
        .replace(/[.,!?;:"'()\-–—]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !STOPWORDS_TR.has(w));
      tokens.forEach((w) => {
        wordFreq[w] = (wordFreq[w] || 0) + 1;
      });
    });
    const topWordEntry = Object.entries(wordFreq).sort((a, b) => b[1] - a[1])[0];
    if (topWordEntry && topWordEntry[1] >= 2) {
      const [word, freq] = topWordEntry;
      suggestions.push({
        tag: 'Geçmişten Yankı',
        title: `Notlarında "${word}" sık geçiyor`,
        text: `Son kayıtlarında "${word}" kelimesi ${freq} kez yer almış. Bu tema günlerinin havasını belirgin biçimde etkiliyor; onun etrafında sana iyi gelen küçük bir rutin kurmayı deneyebilirsin.`,
      });
    } else {
      suggestions.push({
        tag: 'Geçmişten Yankı',
        title: 'Tek cümlelik küçük izler bırak',
        text: 'Tohum ekerken o gün sana eşlik eden tek bir detayı (bir koku, mekan ya da anı) not etmek, ay sonunda bahçeni daha net okumanı sağlar.',
      });
    }

    if (topMonthId === 'sakin') {
      suggestions.push({
        tag: 'Bahçe Dengesi',
        title: 'Bu dingin alanı korumaya devam et',
        text: 'Bu ay bahçende nilüferler öne çıktı. Sana bu sakinliği veren küçük alışkanlıkları fark edip önümüzdeki aya da taşıyabilirsin.',
      });
    } else if (topMonthId === 'enerjik' || topMonthId === 'heyecanli') {
      suggestions.push({
        tag: 'Bahçe Dengesi',
        title: 'Canlı günlerin yanına yumuşak akşamlar',
        text: 'Yüksek enerjili ve heyecanlı günlerin oldukça bol. Akşamları ekranı biraz erken kapatıp ritmi yavaşlatmak bu canlılığı sürdürülebilir kılar.',
      });
    } else if (topMonthId === 'yorgun' || topMonthId === 'huzunlu' || topMonthId === 'kizgin') {
      suggestions.push({
        tag: 'Bahçe Dengesi',
        title: 'Her çiçeğin bahçede yeri var',
        text: 'Bu ay daha yoğun ve derin duygulara alan açtın. Zorlayıcı günlerde "Bu anı yumuşat" ekranındaki 2 dakikalık nefes aralığını sakin bir sığınak olarak kullanabilirsin.',
      });
    } else {
      suggestions.push({
        tag: 'Bahçe Dengesi',
        title: 'Acelen yok, kendi ritminde ek',
        text: 'Her gün kayıt tutmak zorunda değilsin. Aklına geldiği günlerde tek bir tohum ya da çiğ damlası bırakmak bile zamanla kendi bahçeni oluşturur.',
      });
    }

    let heavyLast14Count = 0;
    for (let offset = 0; offset < 14; offset++) {
      const d = addDays(today, -offset);
      const item = entries[toDateKey(d)];
      if (item && heavyEmotions.includes(item.emotionId)) {
        heavyLast14Count += 1;
      }
    }

    return {
      label: `${MONTHS_TR[m]} ${y}`,
      monthCount: monthEntries.length,
      flowerOfMonth,
      suggestions,
      showGentleSupport: heavyLast14Count >= 8,
    };
  }, [adviceMonthDate, entries, today]);

  // Haftalık 5x4 bahçe yerleşimi DEFAULT_DAY_GRID_SLOTS üzerinden hesaplanır.

  // ============================================================================
  // ALT EKRAN: DUYGU SEÇ (+ SİSLİ ÇİĞ DAMLASI + İKİNCİ TOMURCUK + KOMPOST NOTU)
  // ============================================================================

  const renderSelectEmotionScreen = () => {
    return (
      <div className="flex flex-col h-full bg-[#F4F1E8] animate-fadeIn">
        <div className="flex items-center justify-between px-5 pt-5 pb-2">
          <button
            type="button"
            onClick={() => setSubScreen(null)}
            className="min-w-[44px] min-h-[44px] rounded-full bg-white/85 flex items-center justify-center text-[#2F4F3E] shadow-sm active:scale-95 transition"
            aria-label="Bahçeye dön"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <p className="text-xs font-semibold tracking-wide text-[#5E7065] uppercase">
              {formatFullDateTR(today)}
            </p>
            <h1 className="text-lg font-extrabold text-[#2F4F3E]">
              {addingSecondBud ? 'Eşlik eden ikinci duygu' : 'Şu an içinde hangi hava var?'}
            </h1>
          </div>
          <div className="w-[44px]" />
        </div>

        <p className="px-6 text-center text-xs text-[#5E7065] mb-3">
          {addingSecondBud
            ? 'Bir gün tek bir duyguya sığmaz; yanına ikinci bir küçük tomurcuk seçebilirsin.'
            : 'Hiçbir duygu kötü değil; her biri bahçende ayrı bir çiçek açar.'}
        </p>

        <div className="flex-1 overflow-y-auto px-5 pb-6 space-y-3.5">
          {/* 6 Temel Duygu Kartı */}
          <div className="grid grid-cols-2 gap-3">
            {EMOTIONS.map((emo) => {
              const isSelected = addingSecondBud
                ? pickedSecondary === emo.id
                : pickedEmotion === emo.id;
              const isDisabledAsSame = addingSecondBud && pickedEmotion === emo.id;
              return (
                <button
                  key={emo.id}
                  type="button"
                  disabled={isDisabledAsSame}
                  onClick={() => {
                    if (addingSecondBud) {
                      setPickedSecondary(isSelected ? null : emo.id);
                      setAddingSecondBud(false);
                    } else {
                      setPickedEmotion(emo.id);
                    }
                  }}
                  className={`min-h-[108px] p-3 rounded-3xl flex flex-col items-center justify-center gap-1 transition-all active:scale-[0.98] ${
                    isDisabledAsSame
                      ? 'bg-white/40 border-2 border-transparent opacity-50 cursor-not-allowed'
                      : isSelected
                      ? 'bg-white border-2 border-[#2F4F3E] shadow-md ring-2 ring-[#2F4F3E]/10'
                      : 'bg-white/80 border-2 border-transparent shadow-sm hover:bg-white'
                  }`}
                >
                  <div
                    className="w-[52px] h-[52px] p-1 rounded-2xl flex items-center justify-center"
                    style={{ backgroundColor: emo.softBg }}
                  >
                    <FlowerSVG emotionId={emo.id} size={44} uid={`card-${emo.id}`} />
                  </div>
                  <span className="text-sm font-extrabold text-[#2F4F3E] leading-tight">
                    {emo.label}
                  </span>
                  <span className="text-xs font-semibold text-[#5E7065]">
                    {emo.flowerName}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 7. Nötr / Belirsiz Seçenek: Sisli / Emin değilim */}
          {!addingSecondBud && (
            <button
              type="button"
              onClick={() => {
                setPickedEmotion('sisli');
                setPickedSecondary(null);
              }}
              className={`w-full min-h-[56px] px-4 py-2.5 rounded-2xl flex items-center justify-between transition border-2 ${
                pickedEmotion === 'sisli'
                  ? 'bg-white border-[#2F4F3E] shadow-sm'
                  : 'bg-white/75 border-transparent shadow-sm'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EFF3F1] flex items-center justify-center">
                  <FlowerSVG emotionId="sisli" size={32} uid="card-sisli" />
                </div>
                <div className="text-left">
                  <p className="text-xs font-extrabold text-[#2F4F3E]">
                    Sisli / Emin değilim
                  </p>
                  <p className="text-xs font-semibold text-[#5E7065]">
                    Seçmek istemediğin günlerde sakin bir çiğ damlası
                  </p>
                </div>
              </div>
              <CloudFog className="w-4 h-4 text-[#6B7E74] shrink-0" />
            </button>
          )}

          {/* İkinci tomurcuk (Günlük Buket) opsiyonu */}
          {pickedEmotion && pickedEmotion !== 'sisli' && (
            <div className="flex items-center justify-between bg-white/70 rounded-2xl px-3.5 py-2 border border-[#E6E1D5]">
              {pickedSecondary ? (
                <div className="flex items-center gap-2">
                  <FlowerSVG emotionId={pickedSecondary} size={24} uid="sec-preview" />
                  <span className="text-xs font-bold text-[#2F4F3E]">
                    + {EMOTION_MAP[pickedSecondary].label} tomurcuğu
                  </span>
                </div>
              ) : (
                <span className="text-xs font-semibold text-[#5E7065]">
                  Bugün birden fazla duygu mu taşıdın?
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  pickedSecondary
                    ? setPickedSecondary(null)
                    : setAddingSecondBud((v) => !v)
                }
                className="min-h-[44px] px-3 rounded-xl text-xs font-extrabold text-[#2F4F3E] hover:bg-white transition"
              >
                {pickedSecondary
                  ? 'Kaldır'
                  : addingSecondBud
                  ? 'Vazgeç'
                  : '+ 2. tomurcuk'}
              </button>
            </div>
          )}

          {/* HER ZAMAN Görünen Not Alanı + Kompost Modu */}
          <div className="bg-white/85 rounded-3xl p-4 shadow-sm border border-[#E6E1D5] space-y-2.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="daily-note"
                className="text-xs font-bold text-[#2F4F3E]"
              >
                Küçük bir not bırak
              </label>
              <button
                type="button"
                onClick={() => setIsCompostMode((v) => !v)}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition border ${
                  isCompostMode
                    ? 'bg-[#EAF2ED] border-[#2F4F3E] text-[#2F4F3E]'
                    : 'bg-[#F4F1E8] border-transparent text-[#5E7065]'
                }`}
              >
                <Leaf className="w-3.5 h-3.5" />
                {isCompostMode ? 'Toprağa gömülecek' : 'Toprağa göm (saklama)'}
              </button>
            </div>

            <textarea
              id="daily-note"
              rows={3}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder={
                isCompostMode
                  ? 'İçinden geçenleri iz bırakmadan dök; ekince toprağa karışıp silinecek...'
                  : 'Bugünden aklında kalan küçük bir an, koku ya da cümle...'
              }
              className="w-full rounded-2xl bg-[#F4F1E8]/70 px-3.5 py-2.5 text-sm text-[#2F4F3E] placeholder:text-[#66756C] focus:outline-none focus:ring-2 focus:ring-[#2F4F3E]/30 resize-none"
            />
          </div>

          {/* Aksiyon Butonları */}
          <div className="space-y-2.5 pt-1 pb-2">
            <button
              type="button"
              onClick={handlePlantSeed}
              className="w-full min-h-[50px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] font-bold text-sm shadow-md active:scale-[0.99] transition flex items-center justify-center gap-2"
            >
              <Sprout className="w-4 h-4" />
              {entries[todayKey] ? 'Bugünün tohumunu güncelle' : 'Tohumu ek'}
            </button>

            <button
              type="button"
              onClick={() => handleOpenSoftenMoment('select')}
              className="w-full min-h-[48px] rounded-2xl font-bold text-sm border-2 bg-white border-[#2F4F3E]/30 text-[#2F4F3E] transition active:scale-[0.99] flex items-center justify-center gap-2"
            >
              <Wind className="w-4 h-4" />
              Bu anı yumuşat (2 dk nefes)
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ============================================================================
  // ALT EKRAN: BU ANI YUMUŞAT (Yargılamayan Regülasyon Ekranı)
  // ============================================================================

  const renderSoftenMomentScreen = () => {
    const emo = EMOTION_MAP[pickedEmotion] || FOGGY_EMOTION;
    const iconForType = (type) => {
      if (type === 'Nefes') return <Wind className="w-4 h-4" />;
      if (type === 'Beden') return <Heart className="w-4 h-4" />;
      return <Brain className="w-4 h-4" />;
    };

    return (
      <div className="flex flex-col h-full bg-[#F4F1E8] animate-fadeIn">
        <div className="flex items-center justify-between px-5 pt-5 pb-2">
          <button
            type="button"
            onClick={() => setSubScreen(softenReturnTo === 'select' ? 'select' : null)}
            className="min-w-[44px] min-h-[44px] rounded-full bg-white/85 flex items-center justify-center text-[#2F4F3E] shadow-sm active:scale-95 transition"
            aria-label="Geri"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span
            className="px-3 py-1 rounded-full text-xs font-bold text-[#2F4F3E]"
            style={{ backgroundColor: emo.softBg }}
          >
            {emo.shortLabel || emo.label} • {emo.flowerName}
          </span>
          <div className="w-[44px]" />
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-6 space-y-5">
          <div className="text-center pt-1">
            <h1 className="text-xl font-extrabold text-[#2F4F3E]">{emo.softenTitle}</h1>
            <p className="text-sm text-[#5E7065] mt-1">Birini seç, acelen yok.</p>
          </div>

          <div className="flex flex-col items-center justify-center py-3">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <div
                className="absolute inset-0 rounded-full transition-transform duration-[4000ms] ease-in-out"
                style={{
                  backgroundColor: emo.color,
                  opacity: 0.24,
                  transform: breathPhase === 'in' ? 'scale(1.12)' : 'scale(0.76)',
                }}
              />
              <div
                className="absolute inset-5 rounded-full transition-transform duration-[4000ms] ease-in-out"
                style={{
                  backgroundColor: emo.color,
                  opacity: 0.44,
                  transform: breathPhase === 'in' ? 'scale(1.1)' : 'scale(0.8)',
                }}
              />
              <div
                className="relative w-24 h-24 rounded-full flex items-center justify-center shadow-sm transition-transform duration-[4000ms] ease-in-out"
                style={{
                  backgroundColor: emo.id === 'kizgin' ? '#D4503E' : emo.color,
                  transform: breathPhase === 'in' ? 'scale(1.08)' : 'scale(0.86)',
                }}
              >
                <span
                  className={`text-sm font-extrabold tracking-wide ${
                    emo.id === 'kizgin' ? 'text-white' : 'text-[#2F4F3E]'
                  }`}
                >
                  {breathPhase === 'in' ? 'Nefes al' : 'Nefes ver'}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {emo.exercises.map((ex, idx) => {
              const isDone = !!doneExercises[idx];
              return (
                <button
                  key={ex.type}
                  type="button"
                  onClick={() =>
                    setDoneExercises((prev) => ({ ...prev, [idx]: !prev[idx] }))
                  }
                  className={`w-full text-left p-4 rounded-3xl transition-all active:scale-[0.99] border-2 ${
                    isDone
                      ? 'bg-white border-[#2F4F3E] shadow-sm'
                      : 'bg-white/85 border-transparent shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold text-[#2F4F3E]"
                        style={{ backgroundColor: emo.softBg }}
                      >
                        {iconForType(ex.type)}
                        {ex.type}
                      </span>
                      <span className="text-xs font-semibold text-[#5E7065]">
                        {ex.duration}
                      </span>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center border transition ${
                        isDone
                          ? 'bg-[#2F4F3E] border-[#2F4F3E] text-white'
                          : 'border-[#CFC9BA] text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-[#2F4F3E]">{ex.title}</h3>
                  <p className="text-xs text-[#54655B] leading-relaxed mt-1">{ex.desc}</p>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setSubScreen(null);
              setActiveTab('bahce');
            }}
            className="w-full min-h-[50px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] font-bold text-sm shadow-md active:scale-[0.99] transition"
          >
            Bitirdim, bahçeme dön
          </button>
        </div>
      </div>
    );
  };

  // ============================================================================
  // SEKME 1: BAHÇEM (Hafta / Ay / Tümü)
  // ============================================================================

  const renderWeekGardenView = () => {
    const canGoPrevWeek = selectedMonday > earliestMonday;
    const canGoNextWeek = selectedMonday < currentMonday;
    const { flowerCells, decorCells } = resolveWeekGridPlacement(
      selectedWeekEntries,
      currentWeekLayout
    );
    const placedDecorIds = Object.keys(decorCells);
    const canUndoHere = !!(lastMoveUndo && lastMoveUndo.weekKey === selectedWeekKey);

    // Derinlik sıralaması için tüm çiçek ve dekorları satır sırasına göre birleştir
    const gardenRenderItems = [];
    placedDecorIds.forEach((decorId) => {
      const cell = decorCells[decorId];
      if (!cell) return;
      gardenRenderItems.push({
        kind: 'decor',
        id: decorId,
        col: cell.col,
        row: cell.row,
      });
    });
    selectedWeekEntries.forEach((item) => {
      const cell = flowerCells[item.date];
      if (!cell) return;
      gardenRenderItems.push({
        kind: 'flower',
        id: item.date,
        col: cell.col,
        row: cell.row,
        entry: item,
      });
    });
    gardenRenderItems.sort((a, b) => a.row - b.row || a.col - b.col);

    const grassBlades = [
      { x: 24, y: 248, dx: 2.2 },
      { x: 68, y: 276, dx: -2.0 },
      { x: 118, y: 212, dx: 1.6 },
      { x: 146, y: 298, dx: -1.4 },
      { x: 192, y: 234, dx: 1.8 },
      { x: 236, y: 288, dx: -2.2 },
      { x: 278, y: 218, dx: 1.4 },
      { x: 318, y: 266, dx: -1.6 },
      { x: 344, y: 316, dx: 1.9 },
      { x: 46, y: 322, dx: -1.8 },
      { x: 174, y: 336, dx: 1.2 },
      { x: 296, y: 332, dx: -1.3 },
    ];

    const isDragging = !!activeDrag;
    const dragTargetPct = activeDrag?.targetCell
      ? gridCellToPercent(activeDrag.targetCell.col, activeDrag.targetCell.row)
      : null;

    return (
      <div className="space-y-3.5">
        {/* Sade Hafta Geçiş Çubuğu (Düzenleme modunda kilitli) */}
        <div
          className={`flex items-center justify-between bg-white/80 rounded-2xl px-2 py-1.5 shadow-sm border border-[#E7E2D6] transition-opacity ${
            isEditMode ? 'opacity-45 pointer-events-none select-none' : ''
          }`}
        >
          <button
            type="button"
            disabled={!canGoPrevWeek}
            onClick={() => {
              if (canGoPrevWeek) {
                setSelectedMonday((prev) => addDays(prev, -7));
                setInspectedEntry(null);
              }
            }}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition ${
              canGoPrevWeek
                ? 'text-[#24362C] hover:bg-[#F4F1E8] active:scale-95'
                : 'text-[#C6C2B7] cursor-not-allowed'
            }`}
            aria-label="Önceki hafta"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="text-center">
            <div className="flex items-center justify-center gap-1.5">
              <span className="text-sm font-extrabold text-[#24362C]">
                {formatWeekRange(selectedMonday)}
              </span>
              {isCompletedWeek && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#E6ECE8] text-[#2F4F3E]">
                  Arşiv
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-[#5E7065]">
              {isCurrentWeek
                ? formatFullDateTR(today)
                : `${selectedMonday.getFullYear()} Haftalık Bahçesi`}
            </p>
          </div>

          <button
            type="button"
            disabled={!canGoNextWeek}
            onClick={() => {
              if (canGoNextWeek) {
                setSelectedMonday((prev) => addDays(prev, 7));
                setInspectedEntry(null);
              }
            }}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition ${
              canGoNextWeek
                ? 'text-[#24362C] hover:bg-[#F4F1E8] active:scale-95'
                : 'text-[#C6C2B7] cursor-not-allowed'
            }`}
            aria-label="Sonraki hafta"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {isCompletedWeek && selectedWeekEntries.length > 0 && (
          <div className="rounded-2xl bg-[#E8F1EC] border border-[#CFE0D6] px-4 py-2.5 flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/90 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#2F4F3E]" />
            </div>
            <p className="text-xs font-bold text-[#2F4F3E] leading-snug">
              Bu hafta bahçen {selectedWeekEntries.length} çiçek açtı.
            </p>
          </div>
        )}

        {/* Yeni Pastel İllüstrasyonlu 5x4 Haftalık Bahçe Sahnesi */}
        <div
          ref={gardenBoxRef}
          className={`relative w-full h-[368px] rounded-[28px] overflow-hidden shadow-sm border-2 transition-colors ${
            isEditMode
              ? 'border-[#2F4F3E] touch-none select-none shadow-md'
              : 'border-[#DCE3D5]'
          }`}
          style={{ background: '#E3EBDB' }}
        >
          {/* 3 Katmanlı Pastel Gökyüzü, Güneş, Tepeler ve Çimen Zemin */}
          <svg
            viewBox="0 0 360 368"
            className="absolute inset-0 w-full h-full pointer-events-none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="wkSky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#F1EBDD" />
                <stop offset="0.5" stopColor="#E3EBDB" />
                <stop offset="1" stopColor="#D6E4D1" />
              </linearGradient>
              <linearGradient id="wkMeadow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#B5D0AC" />
                <stop offset="1" stopColor="#8FB693" />
              </linearGradient>
              <radialGradient id="wkSun" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stopColor="#FFF3D2" stopOpacity="0.82" />
                <stop offset="1" stopColor="#FFF3D2" stopOpacity="0" />
              </radialGradient>
              <filter id="wkHillBlur">
                <feGaussianBlur stdDeviation="1.4" />
              </filter>
            </defs>

            <rect width="360" height="368" fill="url(#wkSky)" />
            <circle cx="82" cy="86" r="155" fill="url(#wkSun)" />
            <path
              d="M0 124 C56 102 122 108 186 120 C252 132 308 106 360 114 L360 220 L0 220 Z"
              fill="#D5E2CE"
              filter="url(#wkHillBlur)"
            />
            <path
              d="M0 144 C76 124 148 134 222 146 C286 156 324 136 360 134 L360 240 L0 240 Z"
              fill="#C4D9BC"
              filter="url(#wkHillBlur)"
            />
            <path
              d="M0 164 C92 150 184 160 276 152 C314 149 342 154 360 158 L360 368 L0 368 Z"
              fill="url(#wkMeadow)"
            />

            {/* Dağınık İnce Çimen Tutamları */}
            {grassBlades.map((g, i) => (
              <path
                key={i}
                d={`M${g.x} ${g.y} q${g.dx} -6 ${g.dx * 1.8} -12`}
                stroke="#9FC19A"
                strokeWidth="1.5"
                fill="none"
                strokeLinecap="round"
                opacity="0.72"
              />
            ))}
          </svg>

          {/* Ara Sıra Geçen Pastel Kelebek */}
          <div className="garden-butterfly absolute top-[34%] left-0 pointer-events-none z-30">
            <svg width="20" height="16" viewBox="0 0 24 20" aria-hidden="true">
              <ellipse cx="8" cy="8" rx="6" ry="4.5" fill="#FFF2CE" opacity="0.9" transform="rotate(-24 8 8)" />
              <ellipse cx="16" cy="8" rx="6" ry="4.5" fill="#F9CFE0" opacity="0.9" transform="rotate(24 16 8)" />
              <ellipse cx="9" cy="13" rx="4" ry="3" fill="#FFF2CE" opacity="0.82" transform="rotate(20 9 13)" />
              <ellipse cx="15" cy="13" rx="4" ry="3" fill="#F9CFE0" opacity="0.82" transform="rotate(-20 15 13)" />
              <line x1="12" y1="6" x2="12" y2="15" stroke="#5A6C61" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
          </div>

          {/* Üst Eylem Çubuğu: Düzenle / Bitti & Buket Bağla */}
          <div className="absolute top-2.5 inset-x-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
            <button
              type="button"
              onClick={toggleEditMode}
              className={`pointer-events-auto min-h-[44px] px-3.5 rounded-2xl text-xs font-extrabold flex items-center gap-1.5 shadow-sm border transition active:scale-95 ${
                isEditMode
                  ? 'bg-[#2F4F3E] text-[#F4F1E8] border-[#2F4F3E]'
                  : 'bg-[#F4F1E8]/92 text-[#2F4F3E] border-white/80'
              }`}
            >
              {isEditMode ? <Check className="w-3.5 h-3.5" /> : <Move className="w-3.5 h-3.5" />}
              {isEditMode ? 'Bitti' : 'Düzenle'}
            </button>

            {selectedWeekEntries.length > 0 && !isEditMode && (
              <button
                type="button"
                onClick={handleOpenBouquet}
                className="pointer-events-auto min-h-[44px] px-3 rounded-2xl bg-[#F4F1E8]/92 border border-white/80 text-xs font-extrabold text-[#2F4F3E] flex items-center gap-1.5 shadow-sm active:scale-95 transition"
              >
                <Flower2 className="w-3.5 h-3.5" />
                Buket bağla
              </button>
            )}
          </div>

          {/* Üst Başlık Katmanı (Normal & Düzenleme Anı) */}
          <div
            className="absolute top-[58px] left-4 right-4 z-20 pointer-events-none"
            style={{ textShadow: '0 1px 8px rgba(255,255,255,0.65)' }}
          >
            {isEditMode ? (
              <>
                <p className="text-xs font-bold text-[#24362C]/80">Düzenliyorsun</p>
                <h2 className="text-lg font-extrabold text-[#24362C] leading-tight mt-0.5">
                  {activeDrag
                    ? activeDrag.kind === 'decor'
                      ? 'Dekoru nereye koyalım?'
                      : 'Çiçeği nereye koyalım?'
                    : 'Tut ve istediğin kareye kaydır'}
                </h2>
                <p className="text-xs font-semibold text-[#24362C]/85 mt-0.5">
                  {activeDrag ? 'Bıraktığın yer parlar.' : 'Ekran kilitli — yalnızca seçtiğin öğe hareket eder.'}
                </p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-extrabold text-[#24362C] leading-snug">
                  {gardenHeadline}
                </h2>
                <p className="text-xs font-semibold text-[#24362C]/80 mt-0.5">
                  {selectedWeekEntries.length === 0
                    ? isCurrentWeek
                      ? 'İlk tohumun için toprak hazır.'
                      : 'Toprak bu hafta dinlenmiş.'
                    : 'Kendi hızında büyüyor.'}
                </p>
              </>
            )}
          </div>

          {/* 5x4 Kare Izgara Referansları (Sürüklerken Belirginleşir) */}
          {Array.from({ length: GARDEN_ROWS }).map((_, r) =>
            Array.from({ length: GARDEN_COLS }).map((__, c) => {
              const pct = gridCellToPercent(c, r);
              const isTarget =
                activeDrag?.targetCell &&
                activeDrag.targetCell.col === c &&
                activeDrag.targetCell.row === r;
              return (
                <div
                  key={`tile-${c}-${r}`}
                  style={{
                    left: `${pct.x}%`,
                    top: `${pct.y}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className={`absolute pointer-events-none rounded-full transition-opacity duration-200 ${
                    isEditMode
                      ? isTarget
                        ? 'opacity-0'
                        : 'w-11 h-4 bg-white/25 border border-[#2F4F3E]/20 opacity-95'
                      : 'w-8 h-2.5 bg-[#2F4F3E]/[0.05] opacity-70'
                  }`}
                />
              );
            })
          )}

          {/* Hedef Kare Göstergesi (Havalanan Öğenin Tam Altındaki Kare) */}
          {isDragging && dragTargetPct && activeDrag.targetCell && (
            <div
              style={{
                left: `${dragTargetPct.x}%`,
                top: `${dragTargetPct.y}%`,
                transform: 'translate(-50%, -50%)',
                zIndex: 8,
              }}
              className="absolute pointer-events-none flex flex-col items-center justify-center"
            >
              <svg width="86" height="32" viewBox="0 0 86 32" aria-hidden="true">
                <ellipse cx="43" cy="16" rx="38" ry="12" fill="#FFFFFF" opacity="0.5" />
                <ellipse
                  cx="43"
                  cy="16"
                  rx="38"
                  ry="12"
                  fill="none"
                  stroke="#2F4F3E"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  opacity="0.6"
                />
                <ellipse cx="43" cy="17" rx="22" ry="6.5" fill="#2F4F3E" opacity="0.2" />
              </svg>
              {/* Soluk Hedef Önizlemesi */}
              <div
                style={{
                  transform: `translateY(-54%) scale(${getRowDepthScale(activeDrag.targetCell.row)})`,
                }}
                className="absolute bottom-2 opacity-35 pointer-events-none"
              >
                {activeDrag.kind === 'flower' ? (
                  <GardenFlowerPlantSVG
                    emotionId={activeDrag.emotionId}
                    uid={`ghost-${activeDrag.id}`}
                  />
                ) : (
                  <ZenDecorSVG type={activeDrag.id} size={46} animate={false} />
                )}
              </div>
            </div>
          )}

          {/* Derinlik Sıralı Çiçekler ve Dekorlar */}
          {gardenRenderItems.map((obj) => {
            const pct = gridCellToPercent(obj.col, obj.row);
            const depthScale = getRowDepthScale(obj.row);
            const isBeingDragged =
              activeDrag?.kind === obj.kind && activeDrag?.id === obj.id;
            const isSettling = justSettledKey === `${obj.kind}:${obj.id}`;
            const zIndex = 10 + obj.row * 10 + obj.col;

            if (obj.kind === 'decor') {
              return (
                <div
                  key={`decor-${obj.id}`}
                  role="button"
                  tabIndex={0}
                  onPointerDown={(e) =>
                    startGardenItemPress(e, {
                      kind: 'decor',
                      id: obj.id,
                      originCell: { col: obj.col, row: obj.row },
                    })
                  }
                  style={{
                    left: `${pct.x}%`,
                    top: `${pct.y}%`,
                    zIndex,
                    transform: `translate(-50%, -68%) scale(${depthScale * 1.15})`,
                    opacity: isBeingDragged ? 0.18 : 1,
                  }}
                  className="absolute min-w-[44px] min-h-[44px] flex items-end justify-center cursor-grab active:cursor-grabbing select-none focus:outline-none"
                  aria-label={`${ZEN_DECOR_ITEMS.find((d) => d.id === obj.id)?.label || 'Dekor'} — taşımak için basılı tut`}
                >
                  <div className={isSettling ? 'animate-settleBounce' : ''}>
                    <ZenDecorSVG type={obj.id} size={48} animate />
                  </div>
                </div>
              );
            }

            const item = obj.entry;
            const isNew = justPlantedDate === item.date;
            const isSelected = inspectedEntry?.date === item.date;
            const swayDelay = `${((obj.col * 0.7 + obj.row * 0.45) % 2.8).toFixed(2)}s`;
            const swayDuration = `${(4.2 + ((obj.col + obj.row) % 3) * 0.65).toFixed(2)}s`;

            return (
              <div
                key={`flower-${item.date}`}
                role="button"
                tabIndex={0}
                onPointerDown={(e) =>
                  startGardenItemPress(e, {
                    kind: 'flower',
                    id: item.date,
                    originCell: { col: obj.col, row: obj.row },
                    emotionId: item.emotionId,
                    secondaryEmotionId: item.secondaryEmotionId,
                    entryItem: item,
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setInspectedEntry(isSelected ? null : item);
                  }
                }}
                style={{
                  left: `${pct.x}%`,
                  top: `${pct.y}%`,
                  zIndex,
                  transform: `translate(-50%, -82%) scale(${depthScale})`,
                  opacity: isBeingDragged ? 0.18 : 1,
                }}
                className="absolute min-w-[44px] min-h-[44px] flex items-end justify-center cursor-pointer select-none focus:outline-none"
                aria-label={`${DAYS_FULL_TR[item.dayIdx]} - ${EMOTION_MAP[item.emotionId].label} — not için dokun, taşımak için basılı tut`}
              >
                <div
                  className={`relative flex flex-col items-center rounded-full ${
                    isSelected ? 'ring-2 ring-[#2F4F3E]/55 bg-white/30 px-1' : ''
                  } ${isSettling ? 'animate-settleBounce' : ''}`}
                >
                  {/* 3 Aşamalı Tohum -> Filiz -> Çiçek Açma Animasyonu */}
                  {isNew && (
                    <div className="pointer-events-none absolute bottom-1 flex flex-col items-center">
                      <svg
                        width="32"
                        height="36"
                        viewBox="0 0 32 36"
                        aria-hidden="true"
                        className="animate-seedDrop"
                      >
                        <ellipse cx="16" cy="30" rx="5.5" ry="3.8" fill="#8B6B4F" />
                        <ellipse cx="14.5" cy="29" rx="2" ry="1.2" fill="#A9896B" />
                      </svg>
                      <svg
                        width="38"
                        height="44"
                        viewBox="0 0 38 44"
                        aria-hidden="true"
                        className="animate-sproutGrow absolute bottom-0"
                      >
                        <path
                          d="M19 40 Q19 26 19 14"
                          stroke="#5E8F6B"
                          strokeWidth="3"
                          strokeLinecap="round"
                          fill="none"
                        />
                        <ellipse
                          cx="12"
                          cy="20"
                          rx="7"
                          ry="3.2"
                          fill="#78A884"
                          transform="rotate(-28 12 20)"
                        />
                        <ellipse
                          cx="26"
                          cy="18"
                          rx="7"
                          ry="3.2"
                          fill="#5B8F69"
                          transform="rotate(28 26 18)"
                        />
                      </svg>
                    </div>
                  )}

                  <div
                    className={isNew ? 'animate-bloomFromSprout' : 'garden-sway'}
                    style={
                      !isNew
                        ? {
                            animationDelay: swayDelay,
                            animationDuration: swayDuration,
                            transformOrigin: 'bottom center',
                          }
                        : { transformOrigin: 'bottom center' }
                    }
                  >
                    <GardenFlowerPlantSVG
                      emotionId={item.emotionId}
                      uid={item.date}
                      secondaryEmotionId={item.secondaryEmotionId}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {/* Havalanan Öğe (Parmağın Tam 60px Yukarısında Sabit Dikey Mesafeyle) */}
          {isDragging && (
            <div
              style={{
                left: `${activeDrag.pointerX}px`,
                top: `${activeDrag.pointerY - DRAG_LIFT_OFFSET_Y}px`,
                transform: 'translate(-50%, -82%) scale(1.08)',
                zIndex: 80,
                filter: 'drop-shadow(0 12px 14px rgba(47, 79, 62, 0.28))',
              }}
              className="absolute pointer-events-none"
            >
              {activeDrag.kind === 'flower' ? (
                <GardenFlowerPlantSVG
                  emotionId={activeDrag.emotionId}
                  uid={`lifted-${activeDrag.id}`}
                  secondaryEmotionId={activeDrag.secondaryEmotionId}
                />
              ) : (
                <ZenDecorSVG type={activeDrag.id} size={52} animate={false} />
              )}
            </div>
          )}
        </div>

        {/* Bahçeyi Kapatmayan Kompakt Dekor Alt Çekmecesi (Düzenleme modunda aktif) */}
        {isEditMode && (
        <div
          className="rounded-[22px] p-3 border border-[#2F4F3E]/25 shadow-sm transition-all touch-none select-none animate-fadeIn"
          style={{ background: 'rgba(244, 241, 232, 0.96)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDecorDrawerOpen((v) => !v)}
              className="min-h-[44px] px-1 flex items-center gap-1.5 text-sm font-extrabold text-[#24362C]"
              aria-expanded={decorDrawerOpen}
            >
              <span>Dekor</span>
              {decorDrawerOpen ? (
                <ChevronDown className="w-4 h-4 text-[#5E7065]" />
              ) : (
                <ChevronUp className="w-4 h-4 text-[#5E7065]" />
              )}
            </button>

            <button
              type="button"
              disabled={!canUndoHere}
              onClick={handleUndoLastMove}
              className={`min-h-[44px] px-3.5 rounded-[14px] text-xs font-extrabold flex items-center gap-1.5 transition ${
                canUndoHere
                  ? 'bg-[#FBF9F3] text-[#24362C] border border-[#DFD9C9] shadow-sm active:scale-95'
                  : 'bg-[#FBF9F3]/60 text-[#8D9A91] cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-3.5 h-3.5" />
              Geri al
            </button>
          </div>

          {decorDrawerOpen && (
            <div className="grid grid-cols-3 gap-2 mt-2">
              {ZEN_DECOR_ITEMS.map((decor) => {
                const isPlaced = !!decorCells[decor.id];
                return (
                  <div
                    key={decor.id}
                    role="button"
                    tabIndex={0}
                    onPointerDown={(e) => startDrawerDecorPress(e, decor)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleToggleZenDecor(decor);
                      }
                    }}
                    className={`min-h-[76px] rounded-[18px] bg-[#FBF9F3] py-2 px-1.5 flex flex-col items-center justify-center gap-1 cursor-grab active:cursor-grabbing select-none border-2 transition ${
                      isPlaced
                        ? 'border-[#2F4F3E]/55 shadow-sm'
                        : 'border-transparent hover:border-[#D9D2C2]'
                    }`}
                    aria-label={`${decor.label} — bahçeye sürükle ya da dokun`}
                  >
                    <ZenDecorSVG type={decor.id} size={34} animate={false} />
                    <span className="text-xs font-extrabold text-[#24362C] leading-none">
                      {decor.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* Seçili Çiçek Detayı + Herbaryum Kurutma */}
        {inspectedEntry && (
          <div className="bg-white rounded-2xl p-3.5 shadow-sm border border-[#E5E0D3] space-y-2.5 animate-fadeIn">
            <div className="flex items-start gap-3">
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: EMOTION_MAP[inspectedEntry.emotionId].softBg }}
              >
                <FlowerSVG emotionId={inspectedEntry.emotionId} size={36} uid="insp" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#2F4F3E]">
                    {EMOTION_MAP[inspectedEntry.emotionId].shortLabel ||
                      EMOTION_MAP[inspectedEntry.emotionId].label}{' '}
                    • {EMOTION_MAP[inspectedEntry.emotionId].flowerName}
                    {inspectedEntry.secondaryEmotionId
                      ? ` + ${EMOTION_MAP[inspectedEntry.secondaryEmotionId].label}`
                      : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => setInspectedEntry(null)}
                    className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full flex items-center justify-center text-[#5A6C61] hover:bg-[#F4F1E8]"
                    aria-label="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs font-semibold text-[#5E7065]">
                  {formatFullDateTR(parseDateKey(inspectedEntry.date))}
                </p>
                {inspectedEntry.note ? (
                  <p className="text-xs text-[#425248] mt-1 leading-relaxed">
                    “{inspectedEntry.note}”
                  </p>
                ) : inspectedEntry.composted ? (
                  <p className="text-xs italic text-[#5E7065] mt-1">
                    Not toprağa gömülerek bırakıldı.
                  </p>
                ) : (
                  <p className="text-xs italic text-[#6F7E74] mt-1">Not eklenmemiş.</p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => toggleHerbarium(inspectedEntry.date)}
              className={`w-full min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition border ${
                inspectedEntry.herbarium
                  ? 'bg-[#EAF2ED] border-[#2F4F3E] text-[#2F4F3E]'
                  : 'bg-[#F4F1E8] border-transparent text-[#2F4F3E]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" fill={inspectedEntry.herbarium ? 'currentColor' : 'none'} />
              {inspectedEntry.herbarium
                ? 'Herbaryum’da kurutulup saklandı'
                : 'Bu anıyı Herbaryum’a kurutup sakla'}
            </button>
          </div>
        )}

        {/* Günlük Sayacı */}
        <div
          className={`flex items-center justify-between bg-white/80 rounded-2xl px-4 py-3 border border-[#E7E2D6] transition-opacity ${
            isEditMode ? 'opacity-40 pointer-events-none select-none' : ''
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EAF2ED] flex items-center justify-center text-[#2F4F3E]">
              <Sprout className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-[#2F4F3E]">
                Bu hafta {selectedWeekEntries.length} / 7 çiçek
              </p>
              <p className="text-xs text-[#5E7065]">
                Herbaryum’da {herbariumEntries.length} saklı anı
              </p>
            </div>
          </div>
          {!isCurrentWeek && (
            <button
              type="button"
              onClick={() => {
                setSelectedMonday(currentMonday);
                setInspectedEntry(null);
              }}
              className="min-h-[44px] px-3 rounded-xl bg-[#F4F1E8] text-xs font-bold text-[#2F4F3E]"
            >
              Bu haftaya dön
            </button>
          )}
        </div>

        {/* Ana Eylem + Hızlı Nefes */}
        <div
          className={`flex gap-2 transition-opacity ${
            isEditMode ? 'opacity-40 pointer-events-none select-none' : ''
          }`}
        >
          <button
            type="button"
            onClick={openSelectEmotion}
            className="flex-1 min-h-[54px] rounded-[22px] bg-[#2F4F3E] text-[#F4F1E8] font-extrabold text-sm shadow-md active:scale-[0.99] transition flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {entries[todayKey] ? 'Bugünü güncelle' : 'Bugünün tohumunu ek'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPickedEmotion(entries[todayKey]?.emotionId || 'sisli');
              handleOpenSoftenMoment('bahce');
            }}
            className="min-w-[54px] min-h-[54px] rounded-[22px] bg-white border border-[#E2DDD0] text-[#2F4F3E] flex items-center justify-center shadow-sm active:scale-95 transition"
            aria-label="Bu anı yumuşat"
            title="Bu anı yumuşat"
          >
            <Wind className="w-5 h-5" />
          </button>
        </div>
      </div>
    );
  };

  const renderMonthAerialView = () => {
    const y = selectedMonthDate.getFullYear();
    const m = selectedMonthDate.getMonth();
    const weeks = getMonthWeeks(y, m).filter(
      (mon) => mon <= currentMonday && mon.getFullYear() === y && mon.getMonth() === m
    );
    const canGoNextMonth =
      y < today.getFullYear() || (y === today.getFullYear() && m < today.getMonth());

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-white/80 rounded-2xl px-2 py-1.5 shadow-sm border border-[#E7E2D6]">
          <button
            type="button"
            onClick={() => setSelectedMonthDate(new Date(y, m - 1, 1))}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#2F4F3E]"
            aria-label="Önceki ay"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <p className="text-sm font-extrabold text-[#2F4F3E]">
              {MONTHS_TR[m]} {y}
            </p>
            <p className="text-xs font-semibold text-[#5E7065]">
              Kuşbakışı haftalık parseller
            </p>
          </div>
          <button
            type="button"
            disabled={!canGoNextMonth}
            onClick={() => canGoNextMonth && setSelectedMonthDate(new Date(y, m + 1, 1))}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${
              canGoNextMonth ? 'text-[#2F4F3E]' : 'text-[#C6C2B7] cursor-not-allowed'
            }`}
            aria-label="Sonraki ay"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {weeks.map((mon) => {
            const wKey = toDateKey(mon);
            const days = getWeekDays(mon);
            const flowers = days.map((d) => entries[toDateKey(d)]).filter(Boolean);
            const isEmpty = flowers.length === 0;
            const isThisWeek = wKey === toDateKey(currentMonday);

            return (
              <button
                key={wKey}
                type="button"
                onClick={() => openWeekFromParcel(mon)}
                className={`rounded-3xl p-3 text-left transition active:scale-[0.98] border-2 ${
                  isThisWeek ? 'border-[#2F4F3E] shadow-sm' : 'border-[#E3DDD0] shadow-sm'
                } ${isEmpty ? 'bg-[#DDD3C0]' : 'bg-[#D8E5D3]'}`}
              >
                <div
                  className={`relative h-28 rounded-2xl overflow-hidden mb-2.5 ${
                    isEmpty && !Object.keys(gardenLayouts[wKey]?.decor || {}).length
                      ? 'bg-gradient-to-br from-[#CFC2AB] to-[#C2B39A]'
                      : 'bg-[#E3EBDB]'
                  }`}
                >
                  <MiniWeekParcelPreview
                    flowers={flowers}
                    layout={gardenLayouts[wKey]}
                    compact={false}
                  />
                </div>

                <p className="text-xs font-extrabold text-[#2F4F3E] truncate">
                  {formatWeekRange(mon)}
                </p>
                <p className="text-xs font-semibold text-[#54655B]">
                  {isEmpty ? 'Dinlenmiş toprak' : `${flowers.length} çiçek`}
                </p>
              </button>
            );
          })}
        </div>

        <p className="text-center text-xs text-[#5E7065]">
          Bir parsele dokunarak o haftanın bahçesine yakından bakabilirsin.
        </p>
      </div>
    );
  };

  const renderAllAerialView = () => (
    <div className="space-y-3.5">
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white/85 rounded-2xl p-3 text-center border border-[#E7E2D6]">
          <p className="text-lg font-extrabold text-[#2F4F3E]">{allStats.totalWeeks}</p>
          <p className="text-xs font-semibold text-[#5E7065]">Hafta</p>
        </div>
        <div className="bg-white/85 rounded-2xl p-3 text-center border border-[#E7E2D6]">
          <p className="text-lg font-extrabold text-[#2F4F3E]">{allStats.totalFlowers}</p>
          <p className="text-xs font-semibold text-[#5E7065]">Çiçek</p>
        </div>
        <div className="bg-white/85 rounded-2xl p-2.5 text-center border border-[#E7E2D6] flex flex-col items-center justify-center">
          {allStats.topEmotion ? (
            <>
              <FlowerSVG emotionId={allStats.topEmotion.id} size={24} uid="top-all" />
              <p className="text-xs font-extrabold text-[#2F4F3E] mt-0.5 truncate max-w-full">
                {allStats.topEmotion.flowerName}
              </p>
            </>
          ) : (
            <p className="text-xs font-bold text-[#6E7E74]">—</p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between bg-white/80 rounded-2xl px-3 py-1.5 border border-[#E7E2D6]">
        <span className="text-xs font-bold text-[#54655B]">
          Büyük Bahçe ({Math.round(allMapScale * 100)}%)
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAllMapScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#2F4F3E] hover:bg-[#F4F1E8]"
            aria-label="Uzaklaştır"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAllMapScale(1)}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#2F4F3E] hover:bg-[#F4F1E8]"
            aria-label="Varsayılan boyut"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setAllMapScale((s) => Math.min(1.5, Number((s + 0.15).toFixed(2))))}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#2F4F3E] hover:bg-[#F4F1E8]"
            aria-label="Yakınlaştır"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="h-[365px] rounded-3xl bg-[#E8E2D2] border border-[#DDD5C3] overflow-auto p-3 shadow-inner">
        <div style={{ width: allMapScale > 1 ? `${Math.round(allMapScale * 100)}%` : '100%' }}>
          <div
            style={{
              transform: `scale(${allMapScale})`,
              transformOrigin: 'top left',
              width: allMapScale > 1 ? `${Math.round(100 / allMapScale)}%` : '100%',
            }}
            className="space-y-4 transition-transform duration-300 ease-out pb-4"
          >
            {allStats.monthsData.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs font-semibold text-[#5E7065]">
                Henüz haritada bahçe yok.
              </div>
            ) : (
              allStats.monthsData.map((mGroup) => (
                <div
                  key={`${mGroup.year}-${mGroup.month}`}
                  className="bg-[#F4F1E8]/85 rounded-2xl p-3 border border-[#DFD8C8]"
                >
                  <p className="text-xs font-extrabold text-[#2F4F3E] mb-2">{mGroup.label}</p>
                  <div className="flex flex-wrap gap-2">
                    {mGroup.weeks.map((w) => {
                      const isEmpty = w.flowers.length === 0;
                      return (
                        <button
                          key={w.weekKey}
                          type="button"
                          onClick={() => openWeekFromParcel(w.monday)}
                          className={`w-[102px] min-h-[76px] rounded-xl p-1.5 text-left border transition active:scale-95 ${
                            isEmpty
                              ? 'bg-[#CBBFA8] border-[#B8AA90]'
                              : 'bg-[#D3E3CE] border-[#BDD3B7]'
                          }`}
                        >
                          <div className="relative h-14 rounded-lg overflow-hidden">
                            <MiniWeekParcelPreview
                              flowers={w.flowers}
                              layout={gardenLayouts[w.weekKey]}
                              compact
                            />
                          </div>
                          <p className="text-xs font-bold text-[#2F4F3E] truncate text-center mt-0.5">
                            {w.label}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );

  const renderBahceTab = () => (
    <div className="px-5 pt-4 pb-6 space-y-4">
      <div
        className={`flex items-center justify-between transition-opacity ${
          isEditMode ? 'opacity-45 pointer-events-none select-none' : ''
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-[#2F4F3E] flex items-center justify-center text-[#F4F1E8] shadow-sm">
            <Sprout className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-[#2F4F3E] leading-tight">Bloomora</h1>
            <p className="text-xs font-semibold text-[#5E7065]">Duygu Bahçesi</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowResetModal(true)}
          className="min-w-[44px] min-h-[44px] px-3 rounded-2xl bg-white/80 border border-[#E6E1D5] flex items-center gap-1.5 text-xs font-bold text-[#2F4F3E] shadow-sm active:scale-95 transition"
          aria-label="Veriyi sıfırla"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Sıfırla
        </button>
      </div>

      <div
        className={`grid grid-cols-3 gap-1.5 bg-[#E8E3D6] p-1 rounded-2xl transition-opacity ${
          isEditMode ? 'opacity-45 pointer-events-none select-none' : ''
        }`}
      >
        {[
          { id: 'hafta', label: 'Hafta' },
          { id: 'ay', label: 'Ay' },
          { id: 'tumu', label: 'Tümü' },
        ].map((mode) => {
          const active = gardenZoomMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => switchGardenMode(mode.id)}
              className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-all ${
                active ? 'bg-white text-[#2F4F3E] shadow-sm' : 'text-[#5E7065] hover:text-[#2F4F3E]'
              }`}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      <div
        key={zoomAnimKey}
        className={zoomDirection === 'out' ? 'animate-zoomOut' : 'animate-zoomIn'}
      >
        {gardenZoomMode === 'hafta' && renderWeekGardenView()}
        {gardenZoomMode === 'ay' && renderMonthAerialView()}
        {gardenZoomMode === 'tumu' && renderAllAerialView()}
      </div>
    </div>
  );

  // ============================================================================
  // SEKME 2: HARİTA
  // ============================================================================

  const renderHaritaTab = () => {
    const y = mapMonthDate.getFullYear();
    const m = mapMonthDate.getMonth();
    const canGoNext =
      y < today.getFullYear() || (y === today.getFullYear() && m < today.getMonth());

    return (
      <div className="px-4 pt-5 pb-6 space-y-4 animate-fadeIn">
        <div className="flex items-center justify-between px-1">
          <div>
            <h1 className="text-xl font-extrabold text-[#2F4F3E]">Duygu Haritası</h1>
            <p className="text-xs font-semibold text-[#5E7065]">Ayın her günü kendi renginde</p>
          </div>
          <Calendar className="w-5 h-5 text-[#2F4F3E]" />
        </div>

        <div className="flex items-center justify-between bg-white/80 rounded-2xl px-2 py-1.5 border border-[#E7E2D6]">
          <button
            type="button"
            onClick={() => {
              setMapMonthDate(new Date(y, m - 1, 1));
              setInspectedMapDay(null);
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#2F4F3E]"
            aria-label="Önceki ay"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-extrabold text-[#2F4F3E]">{mapMonthInfo.label}</span>
          <button
            type="button"
            disabled={!canGoNext}
            onClick={() => {
              if (canGoNext) {
                setMapMonthDate(new Date(y, m + 1, 1));
                setInspectedMapDay(null);
              }
            }}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${
              canGoNext ? 'text-[#2F4F3E]' : 'text-[#C6C2B7] cursor-not-allowed'
            }`}
            aria-label="Sonraki ay"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-white/90 rounded-3xl p-2.5 shadow-sm border border-[#E7E2D6]">
          <div className="grid grid-cols-7 gap-1 mb-1.5">
            {DAYS_SHORT_TR.map((d) => (
              <span key={d} className="text-center text-xs font-bold text-[#5E7065]">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {mapMonthInfo.cells.map((cell) => {
              if (cell.empty) return <div key={cell.key} className="min-h-[44px]" />;
              const emo = cell.entry ? EMOTION_MAP[cell.entry.emotionId] : null;
              const isSelected = inspectedMapDay?.key === cell.key;
              const textColor = emo
                ? emo.id === 'kizgin'
                  ? 'text-white'
                  : 'text-[#2F4F3E]'
                : 'text-[#6B6860]';
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setInspectedMapDay(isSelected ? null : cell)}
                  style={{
                    backgroundColor: emo
                      ? emo.id === 'kizgin'
                        ? '#D4503E'
                        : emo.color
                      : '#E2DFD7',
                  }}
                  className={`min-h-[44px] w-full rounded-xl flex items-center justify-center text-xs font-extrabold transition active:scale-95 ${textColor} ${
                    isSelected ? 'ring-2 ring-[#2F4F3E] scale-105' : ''
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>

        {inspectedMapDay && (
          <div className="bg-white rounded-2xl p-3.5 border border-[#E7E2D6] flex items-center gap-3 animate-fadeIn">
            {inspectedMapDay.entry ? (
              <>
                <FlowerSVG emotionId={inspectedMapDay.entry.emotionId} size={36} uid="map-day" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-extrabold text-[#2F4F3E]">
                    {formatFullDateTR(inspectedMapDay.date)} •{' '}
                    {EMOTION_MAP[inspectedMapDay.entry.emotionId].shortLabel ||
                      EMOTION_MAP[inspectedMapDay.entry.emotionId].label}
                  </p>
                  <p className="text-xs text-[#54655B] truncate mt-0.5">
                    {inspectedMapDay.entry.note ||
                      (inspectedMapDay.entry.composted
                        ? 'Not toprağa gömüldü.'
                        : 'Not bırakılmamış.')}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-xs font-semibold text-[#5E7065]">
                {formatFullDateTR(inspectedMapDay.date)} için kayıt bulunmuyor.
              </p>
            )}
          </div>
        )}

        <div className="bg-[#EAF2ED] rounded-2xl px-4 py-3.5 text-center border border-[#D4E3DA]">
          <p className="text-sm font-extrabold text-[#2F4F3E]">
            {mapMonthInfo.summarySentence}
          </p>
        </div>

        <div className="bg-white/80 rounded-2xl p-4 border border-[#E7E2D6]">
          <p className="text-xs font-bold text-[#5E7065] mb-2.5">Renk açıklaması</p>
          <div className="grid grid-cols-2 gap-2.5">
            {ALL_EMOTIONS.map((emo) => (
              <div key={emo.id} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: emo.color }}
                  />
                  <span className="font-bold text-[#2F4F3E]">
                    {emo.shortLabel || emo.label}
                  </span>
                </div>
                <span className="font-semibold text-[#5E7065]">
                  {mapMonthInfo.counts[emo.id] || 0} gün
                </span>
              </div>
            ))}
            <div className="flex items-center gap-2 text-xs col-span-2 pt-1.5 border-t border-[#EEEAE0]">
              <span className="w-3.5 h-3.5 rounded-full bg-[#E2DFD7] shrink-0" />
              <span className="font-semibold text-[#5E7065]">Kayıt olmayan günler</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleShareMap}
          className="w-full min-h-[50px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] font-bold text-sm shadow-md active:scale-[0.99] transition flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4" />
          Haritayı paylaş
        </button>
      </div>
    );
  };

  // ============================================================================
  // SEKME 3: ÖNERİ (+ HERBARYUM ANILARI)
  // ============================================================================

  const renderOneriTab = () => {
    const y = adviceMonthDate.getFullYear();
    const m = adviceMonthDate.getMonth();
    const canGoNext =
      y < today.getFullYear() || (y === today.getFullYear() && m < today.getMonth());

    return (
      <div className="px-5 pt-5 pb-6 space-y-4 animate-fadeIn">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-extrabold text-[#2F4F3E]">Bahçe Önerileri</h1>
            <p className="text-xs font-semibold text-[#5E7065]">
              Kayıtlarından nazik gözlemler
            </p>
          </div>
          <div className="flex items-center bg-white/80 rounded-xl border border-[#E7E2D6]">
            <button
              type="button"
              onClick={() => setAdviceMonthDate(new Date(y, m - 1, 1))}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#2F4F3E]"
              aria-label="Önceki ay"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold text-[#2F4F3E] px-1">
              {MONTHS_TR[m]}
            </span>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => canGoNext && setAdviceMonthDate(new Date(y, m + 1, 1))}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center ${
                canGoNext ? 'text-[#2F4F3E]' : 'text-[#C6C2B7]'
              }`}
              aria-label="Sonraki ay"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Ayın Çiçeği */}
        <div className="bg-white/90 rounded-3xl p-5 shadow-sm border border-[#E7E2D6] flex items-center gap-4">
          {adviceInfo.flowerOfMonth ? (
            <>
              <div
                className="w-20 h-20 rounded-3xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: adviceInfo.flowerOfMonth.emotion.softBg }}
              >
                <FlowerSVG
                  emotionId={adviceInfo.flowerOfMonth.emotion.id}
                  size={64}
                  uid="month-flower"
                />
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wide text-[#5E7065]">
                  Ayın Çiçeği • {adviceInfo.label}
                </span>
                <h2 className="text-lg font-extrabold text-[#2F4F3E] mt-0.5">
                  {adviceInfo.flowerOfMonth.emotion.flowerName}
                </h2>
                <p className="text-xs text-[#54655B] mt-0.5">
                  Bu ay en çok{' '}
                  <strong className="text-[#2F4F3E]">
                    {adviceInfo.flowerOfMonth.emotion.pastTense}
                  </strong>{' '}
                  ({adviceInfo.flowerOfMonth.count} gün).
                </p>
              </div>
            </>
          ) : (
            <div className="w-full text-center py-3">
              <p className="text-sm font-extrabold text-[#2F4F3E]">Ayın Çiçeği</p>
              <p className="text-xs text-[#5E7065] mt-1">
                {adviceInfo.label} için henüz çiçek açmadı.
              </p>
            </div>
          )}
        </div>

        {/* Kurala Dayalı 3 Kısa Öneri */}
        <div className="space-y-3">
          {adviceInfo.suggestions.map((s, idx) => (
            <div
              key={idx}
              className="bg-white/85 rounded-3xl p-4 shadow-sm border border-[#E7E2D6]"
            >
              <span className="inline-block text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#EEF3EF] text-[#2F4F3E] mb-1.5">
                {s.tag}
              </span>
              <h3 className="text-sm font-extrabold text-[#2F4F3E]">{s.title}</h3>
              <p className="text-xs text-[#54655B] leading-relaxed mt-1">{s.text}</p>
            </div>
          ))}
        </div>

        {/* Son 14 günde 8+ ağır gün varsa nazik destek cümlesi */}
        {adviceInfo.showGentleSupport && (
          <div className="bg-[#EFECE3] rounded-3xl p-4 border border-[#E2DDD0]">
            <p className="text-xs font-semibold text-[#2F4F3E] leading-relaxed">
              Son zamanlarda ağır günlerin çoğaldı. Güvendiğin biriyle konuşmak iyi gelebilir.
            </p>
          </div>
        )}

        {/* Herbaryum — Kurutulmuş Anı Kartları */}
        {herbariumEntries.length > 0 && (
          <div className="bg-white/85 rounded-3xl p-4 border border-[#E7E2D6] space-y-2.5">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#2F4F3E]" />
              <h3 className="text-xs font-extrabold text-[#2F4F3E] uppercase tracking-wide">
                Herbaryum ({herbariumEntries.length} saklı anı)
              </h3>
            </div>
            <div className="space-y-2">
              {herbariumEntries.slice(0, 3).map((item) => (
                <div
                  key={item.date}
                  className="flex items-center gap-3 bg-[#F4F1E8]/80 rounded-2xl p-2.5"
                >
                  <FlowerSVG emotionId={item.emotionId} size={32} uid={`herb-${item.date}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-extrabold text-[#2F4F3E]">
                      {formatFullDateTR(parseDateKey(item.date))}
                    </p>
                    <p className="text-xs text-[#54655B] truncate">
                      {item.note || EMOTION_MAP[item.emotionId].flowerName}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {nextMonthGoal && (
          <div className="bg-[#EAF2ED] rounded-3xl p-4 border border-[#CFE0D6] flex items-center gap-3">
            <FlowerSVG emotionId={nextMonthGoal.emotionId} size={40} uid="goal-saved" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-[#54655B] uppercase">
                Sonraki Ay Niyetin
              </p>
              <p className="text-xs font-extrabold text-[#2F4F3E] mt-0.5">
                “{nextMonthGoal.text}”
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setGoalDraftText(nextMonthGoal?.text || '');
            setGoalDraftEmotion(nextMonthGoal?.emotionId || 'sakin');
            setShowGoalModal(true);
          }}
          className="w-full min-h-[50px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] font-bold text-sm shadow-md active:scale-[0.99] transition flex items-center justify-center gap-2"
        >
          <Target className="w-4 h-4" />
          {nextMonthGoal ? 'Sonraki ay hedefini düzenle' : 'Sonraki ay için hedef belirle'}
        </button>
      </div>
    );
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <div className="min-h-screen w-full bg-[#E8E3D8] flex items-center justify-center sm:p-4">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap');
        .font-nunito { font-family: 'Nunito', system-ui, -apple-system, sans-serif; }
        .bloomora-shell {
          height: 100vh;
          height: 100dvh;
          padding-top: env(safe-area-inset-top);
        }
        @media (min-width: 640px) {
          .bloomora-shell {
            height: 844px;
            max-height: 94vh;
            padding-top: 0;
          }
        }
        @keyframes bloomPop {
          0% { opacity: 0; transform: translateY(18px) scale(0.25); }
          65% { opacity: 1; transform: translateY(-4px) scale(1.14); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-bloomPop {
          animation: bloomPop 0.72s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes zoomOutView {
          0% { opacity: 0; transform: scale(1.16); }
          100% { opacity: 1; transform: scale(1); }
        }
        .animate-zoomOut {
          animation: zoomOutView 0.46s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes zoomInView {
          0% { opacity: 0; transform: scale(0.86); }
          100% { opacity: 1; transform: scale(1); }
        }
        .animate-zoomIn {
          animation: zoomInView 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes fadeIn {
          0% { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn {
          animation: fadeIn 0.28s ease-out forwards;
        }
        @keyframes gardenSway {
          0%, 100% { transform: rotate(-1.8deg); }
          50% { transform: rotate(2deg); }
        }
        .garden-sway {
          animation: gardenSway 4.6s ease-in-out infinite;
        }
        @keyframes gardenButterflyPath {
          0% { transform: translate(-24px, 16px) scale(0.9); opacity: 0; }
          10% { opacity: 0.9; }
          35% { transform: translate(120px, -18px) scale(1); opacity: 0.95; }
          65% { transform: translate(250px, 10px) scale(0.92); opacity: 0.85; }
          90% { opacity: 0.7; }
          100% { transform: translate(390px, -12px) scale(0.85); opacity: 0; }
        }
        .garden-butterfly {
          animation: gardenButterflyPath 16s ease-in-out infinite;
        }
        @keyframes lanternGlow {
          0%, 100% { opacity: 0.36; transform: scale(0.97); }
          50% { opacity: 0.62; transform: scale(1.04); }
        }
        .garden-lantern-glow {
          transform-box: fill-box;
          transform-origin: center;
          animation: lanternGlow 3.6s ease-in-out infinite;
        }
        @keyframes pondRipple {
          0%, 100% { transform: translateX(0px); opacity: 0.68; }
          50% { transform: translateX(2.5px); opacity: 0.95; }
        }
        .garden-pond-ripple {
          animation: pondRipple 3.8s ease-in-out infinite;
        }
        @keyframes seedDrop {
          0% { opacity: 0; transform: translateY(-48px) scale(0.7); }
          20% { opacity: 1; transform: translateY(0px) scale(1.05); }
          34% { opacity: 1; transform: translateY(2px) scale(0.9); }
          44%, 100% { opacity: 0; transform: translateY(4px) scale(0.4); }
        }
        .animate-seedDrop {
          animation: seedDrop 1.7s ease-out forwards;
        }
        @keyframes sproutGrow {
          0%, 28% { opacity: 0; transform: scaleY(0.1) scaleX(0.6); transform-origin: bottom center; }
          48% { opacity: 1; transform: scaleY(1.08) scaleX(1.02); transform-origin: bottom center; }
          68% { opacity: 1; transform: scaleY(1) scaleX(1); transform-origin: bottom center; }
          82%, 100% { opacity: 0; transform: scaleY(1.1) scaleX(0.9); transform-origin: bottom center; }
        }
        .animate-sproutGrow {
          animation: sproutGrow 1.7s ease-out forwards;
        }
        @keyframes bloomFromSprout {
          0%, 58% { opacity: 0; transform: translateY(14px) scale(0.2); }
          82% { opacity: 1; transform: translateY(-5px) scale(1.12); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-bloomFromSprout {
          animation: bloomFromSprout 1.7s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes settleBounce {
          0% { transform: translateY(-10px) scale(1.08); }
          55% { transform: translateY(3px) scale(0.95); }
          80% { transform: translateY(-2px) scale(1.02); }
          100% { transform: translateY(0) scale(1); }
        }
        .animate-settleBounce {
          animation: settleBounce 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .garden-sway,
          .garden-butterfly,
          .garden-lantern-glow,
          .garden-pond-ripple,
          .animate-seedDrop,
          .animate-sproutGrow,
          .animate-bloomFromSprout,
          .animate-settleBounce {
            animation: none !important;
          }
          .garden-butterfly {
            display: none !important;
          }
          .animate-seedDrop,
          .animate-sproutGrow {
            display: none !important;
          }
        }
      `}</style>

      <div className="font-nunito bloomora-shell relative w-full max-w-[390px] bg-[#F4F1E8] sm:rounded-[40px] sm:shadow-2xl sm:border-[6px] sm:border-[#2F4F3E]/15 flex flex-col overflow-hidden">
        <main
          ref={mainScrollRef}
          className={`flex-1 ${
            isEditMode ? 'overflow-hidden touch-none select-none' : 'overflow-y-auto'
          }`}
        >
          {subScreen === 'select'
            ? renderSelectEmotionScreen()
            : subScreen === 'soften'
            ? renderSoftenMomentScreen()
            : activeTab === 'bahce'
            ? renderBahceTab()
            : activeTab === 'harita'
            ? renderHaritaTab()
            : renderOneriTab()}
        </main>

        {/* 3 Sekmeli Sade Alt Menü (Komşular v1.0'dan çıkarıldı) */}
        {!subScreen && (
          <nav
            aria-label="Ana menü"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
            className={`shrink-0 bg-white/95 backdrop-blur border-t border-[#E6E1D5] px-4 pt-2 flex items-center justify-around transition-opacity ${
              isEditMode ? 'opacity-45 pointer-events-none select-none' : ''
            }`}
          >
            {[
              { id: 'bahce', label: 'Bahçe', icon: Sprout },
              { id: 'harita', label: 'Harita', icon: MapIcon },
              { id: 'oneri', label: 'Öneri', icon: Sparkles },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-w-[88px] min-h-[48px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition ${
                    isActive
                      ? 'bg-[#EAF2ED] text-[#2F4F3E]'
                      : 'text-[#6A7B71] hover:text-[#2F4F3E]'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={isActive ? 2.4 : 2} />
                  <span className="text-xs font-bold">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {toastMsg && (
          <div className="absolute top-4 inset-x-4 z-50 bg-[#2F4F3E] text-[#F4F1E8] text-xs font-bold px-4 py-3 rounded-2xl shadow-lg text-center animate-fadeIn">
            {toastMsg}
          </div>
        )}

        {showResetModal && (
          <div className="absolute inset-0 z-40 bg-[#2F4F3E]/35 backdrop-blur-[2px] flex items-end justify-center p-4">
            <div className="w-full bg-[#F4F1E8] rounded-3xl p-5 shadow-xl border border-[#E5E0D3] space-y-3 animate-fadeIn">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#2F4F3E]">
                  Bahçe Verisini Sıfırla
                </h3>
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#2F4F3E]"
                  aria-label="Kapat"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-[#54655B]">
                Test için 3 aylık örnek veriyi yeniden yükleyebilir ya da tamamen boş bir bahçeyle başlayabilirsin.
              </p>
              <button
                type="button"
                onClick={handleResetToSample}
                className="w-full min-h-[46px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] text-sm font-bold"
              >
                3 aylık örnek veriyi yeniden yükle
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="w-full min-h-[46px] rounded-2xl bg-white border border-[#D9D3C5] text-[#2F4F3E] text-sm font-bold"
              >
                Tüm kayıtları sil (boş bahçe)
              </button>
            </div>
          </div>
        )}

        {showGoalModal && (
          <div className="absolute inset-0 z-40 bg-[#2F4F3E]/35 backdrop-blur-[2px] flex items-end justify-center p-4">
            <div className="w-full bg-[#F4F1E8] rounded-3xl p-5 shadow-xl border border-[#E5E0D3] space-y-3.5 animate-fadeIn">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#2F4F3E]">
                  Sonraki Ay İçin Niyetin
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#2F4F3E]"
                  aria-label="Kapat"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Haftada 3 akşam yürüyüşe çıkmak',
                  'Çarşamba öğlenleri 15 dk mola vermek',
                  'Yatmadan önce kısa bir nefes molası',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setGoalDraftText(preset)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white text-xs font-bold text-[#2F4F3E] border border-[#E2DDD0]"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <textarea
                rows={2}
                value={goalDraftText}
                onChange={(e) => setGoalDraftText(e.target.value)}
                placeholder="Kendine nazik bir hedef yaz..."
                className="w-full rounded-2xl bg-white px-3.5 py-2.5 text-sm text-[#2F4F3E] placeholder:text-[#66756C] border border-[#E2DDD0] focus:outline-none focus:ring-2 focus:ring-[#2F4F3E]/30 resize-none"
              />

              <div>
                <p className="text-xs font-bold text-[#5E7065] mb-2">
                  Sana eşlik edecek çiçek
                </p>
                <div className="grid grid-cols-6 gap-1.5">
                  {EMOTIONS.map((emo) => (
                    <button
                      key={emo.id}
                      type="button"
                      onClick={() => setGoalDraftEmotion(emo.id)}
                      className={`min-h-[44px] rounded-xl flex items-center justify-center border-2 transition ${
                        goalDraftEmotion === emo.id
                          ? 'bg-white border-[#2F4F3E]'
                          : 'bg-white/60 border-transparent'
                      }`}
                      aria-label={emo.flowerName}
                    >
                      <FlowerSVG emotionId={emo.id} size={28} uid={`g-${emo.id}`} />
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const trimmed = goalDraftText.trim();
                  if (!trimmed) {
                    showToast('Kısa bir hedef cümlesi yazabilirsin.');
                    return;
                  }
                  setNextMonthGoal({ text: trimmed, emotionId: goalDraftEmotion });
                  setShowGoalModal(false);
                  showToast('Sonraki ay hedefin kaydedildi.');
                }}
                className="w-full min-h-[48px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] text-sm font-bold"
              >
                Hedefi kaydet
              </button>
            </div>
          </div>
        )}
        {/* Haftalık Buket Bağlama Modalı */}
        {showBouquetModal && (
          <div className="absolute inset-0 z-40 bg-[#2F4F3E]/40 backdrop-blur-[2px] flex items-end justify-center p-3">
            <div className="w-full max-h-[90%] overflow-y-auto bg-[#F4F1E8] rounded-3xl p-5 shadow-2xl border border-[#E5E0D3] space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-[#2F4F3E]">
                    Haftalık Buketini Bağla
                  </h3>
                  <p className="text-xs font-semibold text-[#5E7065]">
                    {formatWeekRange(selectedMonday)} • {selectedWeekEntries.length} çiçek
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBouquetModal(false)}
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#2F4F3E]"
                  aria-label="Kapat"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Canlı Buket Önizlemesi */}
              {(() => {
                const ribbonObj =
                  RIBBON_OPTIONS.find((r) => r.id === bouquetRibbon) || RIBBON_OPTIONS[0];
                const count = selectedWeekEntries.length;
                return (
                  <div className="relative h-[240px] rounded-3xl bg-white border border-[#E6E1D5] flex items-center justify-center overflow-hidden shadow-inner">
                    {/* Keten sarma konisi */}
                    <svg
                      viewBox="0 0 260 240"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <polygon
                        points="76,108 184,108 144,218 116,218"
                        fill="#EFE9DC"
                        stroke="#E0D8C8"
                        strokeWidth="1.5"
                      />
                      {selectedWeekEntries.map((entry, i) => {
                        const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
                        const fx = 130 + spread * 54;
                        const fy = 86 + Math.abs(spread) * 18;
                        return (
                          <path
                            key={entry.date}
                            d={`M${fx} ${fy + 10} Q${130 + spread * 14} 150 130 186`}
                            stroke="#5B7F67"
                            strokeWidth="3"
                            strokeLinecap="round"
                            fill="none"
                          />
                        );
                      })}
                      {/* Kurdele ve Fiyonk */}
                      <rect
                        x="105"
                        y="165"
                        width="50"
                        height="14"
                        rx="6"
                        fill={ribbonObj.color}
                      />
                      <ellipse
                        cx="118"
                        cy="172"
                        rx="12"
                        ry="7"
                        fill={ribbonObj.dark}
                        transform="rotate(-18 118 172)"
                      />
                      <ellipse
                        cx="142"
                        cy="172"
                        rx="12"
                        ry="7"
                        fill={ribbonObj.dark}
                        transform="rotate(18 142 172)"
                      />
                      <path
                        d="M124 176 Q116 198 109 212 M136 176 Q144 198 151 212"
                        stroke={ribbonObj.color}
                        strokeWidth="4"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </svg>

                    {/* Çiçek Başları Yelpazesi */}
                    {selectedWeekEntries.map((entry, i) => {
                      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
                      const leftPct = 50 + spread * 24;
                      const topPct = 36 + Math.abs(spread) * 9 + (i % 2 === 0 ? -4 : 4);
                      return (
                        <div
                          key={entry.date}
                          style={{
                            left: `${leftPct}%`,
                            top: `${topPct}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                          className="absolute"
                        >
                          <FlowerSVG
                            emotionId={entry.emotionId}
                            size={48}
                            uid={`bq-${entry.date}`}
                            className="drop-shadow-sm"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Kurdele Rengi Seçimi */}
              <div>
                <p className="text-xs font-bold text-[#5E7065] mb-2">Kurdele rengi</p>
                <div className="grid grid-cols-4 gap-2">
                  {RIBBON_OPTIONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setBouquetRibbon(r.id)}
                      className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-1 border-2 transition ${
                        bouquetRibbon === r.id
                          ? 'bg-white border-[#2F4F3E]'
                          : 'bg-white/65 border-transparent'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full"
                        style={{ backgroundColor: r.color }}
                      />
                      <span className="text-xs font-bold text-[#2F4F3E]">{r.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Buket Adı */}
              <div>
                <label
                  htmlFor="bouquet-title"
                  className="block text-xs font-bold text-[#5E7065] mb-1.5"
                >
                  Buketine bir isim ver
                </label>
                <input
                  id="bouquet-title"
                  type="text"
                  value={bouquetTitle}
                  onChange={(e) => setBouquetTitle(e.target.value)}
                  className="w-full min-h-[44px] rounded-2xl bg-white px-3.5 py-2 text-sm font-bold text-[#2F4F3E] border border-[#E2DDD0] focus:outline-none focus:ring-2 focus:ring-[#2F4F3E]/30"
                />
              </div>

              {/* Kaydet & İndir */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadBouquet}
                  className="min-h-[48px] rounded-2xl bg-white border border-[#2F4F3E]/30 text-[#2F4F3E] text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  PNG indir
                </button>
                <button
                  type="button"
                  onClick={handleSaveBouquet}
                  className="min-h-[48px] rounded-2xl bg-[#2F4F3E] text-[#F4F1E8] text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  Buketi sakla
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}