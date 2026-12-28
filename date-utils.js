// ELITE EDUCATION — umumiy sana va oy tekshiruvlari
// Faqat haqiqiy kalendar sanalari (YYYY-MM-DD) va oylar (YYYY-MM, 01–12) qabul qilinadi.
// Vaqt zonasi: O'zbekiston / Toshkent (UTC+5, yozgi vaqt o'tkazilmagan).

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const TASHKENT_OFFSET_MS = 5 * 3600000;

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year, month) {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1] || 0;
}

function isValidCalendarDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  const s = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const year = Number(s.slice(0, 4));
  const month = Number(s.slice(5, 7));
  const day = Number(s.slice(8, 10));
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

function isValidYearMonth(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  const s = String(value).trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return false;
  return Number(s.slice(0, 4)) >= 1;
}

function dateError(value, label, required) {
  const shown = value === '' || value === undefined || value === null ? '(bo\'sh)' : String(value);
  const text = required
    ? `${label} kiritilishi shart va haqiqiy kalendar sanasi YYYY-MM-DD formatida bo'lishi kerak (masalan, 2026-02-28).`
    : `${label} (${shown}) noto'g'ri: faqat haqiqiy kalendar sanasi YYYY-MM-DD formatida bo'lishi kerak (masalan, 2026-02-28; 2026-02-31 va 2026-13-01 qabul qilinmaydi).`;
  return Object.assign(new Error(text), { status: 400 });
}

function monthError(value, label) {
  const shown = value === '' || value === undefined || value === null ? '(bo\'sh)' : String(value);
  return Object.assign(new Error(
    `${label} (${shown}) noto'g'ri: YYYY-MM formatida, 01–12 oralig'ida bo'lishi kerak (masalan, 2026-12).`
  ), { status: 400 });
}

// Ixtiyoriy sana bo'sh qolishi mumkin; noto'g'ri kiritilsa aniq O'zbekcha xato qaytaradi
function checkDate(value, label, required, fallback) {
  if (value !== undefined && value !== null && typeof value !== 'string' && typeof value !== 'number') {
    throw dateError(value, label, false);
  }
  const s = value === undefined || value === null ? '' : String(value).trim();
  if (s === '') {
    if (required) throw dateError(value, label, true);
    return fallback === undefined ? '' : fallback;
  }
  if (!isValidCalendarDate(s)) throw dateError(s, label, false);
  return s;
}

function checkMonth(value, label) {
  if (value !== undefined && value !== null && typeof value !== 'string' && typeof value !== 'number') {
    throw monthError(value, label || 'Oy');
  }
  const s = value === undefined || value === null ? '' : String(value).trim();
  if (!isValidYearMonth(s)) throw monthError(value, label || 'Oy');
  return s;
}

// Toshkent vaqti bo'yicha bugungi sana: UTC ISO dan farqli ravishda kecha/ertaga siljimaydi
function today(now) {
  return new Date((now === undefined ? Date.now() : now) + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

function currentMonth(now) {
  return today(now).slice(0, 7);
}

module.exports = {
  isLeapYear,
  daysInMonth,
  isValidCalendarDate,
  isValidYearMonth,
  dateError,
  monthError,
  checkDate,
  checkMonth,
  today,
  currentMonth,
};
