const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const TARGET_HEADER = 'tk1688';
const LEGACY_OTUAI_HEADER = '章鱼哥AI';
const IMAGE_COUNT_HEADER = '总生图数';

const CONFIG = {
  url: 'https://tk1688.com/dashboard/overview',
  apiBaseUrl: 'https://tk1688.com/api',
  storageFile: path.join(__dirname, 'tk1688-auth.json'),
  cookiesFile: 'D:\\下载\\tk1688.com_cookies.json',
  outputFile: path.join(__dirname, '..', '每日数据整理.xlsx'),
  headless: false,
  timeout: 30000,
  isLoggedIn: (page) => page.url().includes('/dashboard/overview') && !page.url().includes('/sign-in'),
};

function getApiKey() {
  const key = process.env.TK1688_API_KEY;
  if (!key) throw new Error('缺少 TK1688_API_KEY 环境变量');
  return key;
}

function toBeijingMidnightSeconds(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), -8) / 1000;
}

async function fetchJson(url, apiKey) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`tk1688 面板 API HTTP ${response.status}`);
  const payload = await response.json();
  if (payload?.success !== true) throw new Error(`tk1688 面板 API ${new URL(url).pathname} 查询失败`);
  return payload;
}

async function collectAmount(targetDate) {
  const apiKey = getApiKey();
  const endDate = new Date(targetDate);
  endDate.setDate(endDate.getDate() + 1);
  const startTimestamp = toBeijingMidnightSeconds(targetDate);
  const endTimestamp = toBeijingMidnightSeconds(endDate) - 1;
  const [status, usage] = await Promise.all([
    fetchJson(`${CONFIG.apiBaseUrl}/status`, apiKey),
    fetchJson(`${CONFIG.apiBaseUrl}/data/self?start_timestamp=${startTimestamp}&end_timestamp=${endTimestamp}&default_time=day`, apiKey),
  ]);
  const quotaPerUnit = Number(status?.data?.quota_per_unit);
  const exchangeRate = Number(status?.data?.payment_fx_rate_cny_per_usd);
  if (!Number.isFinite(quotaPerUnit) || quotaPerUnit <= 0) throw new Error('tk1688 quota_per_unit 无效');
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0 || exchangeRate >= 100) throw new Error('tk1688 人民币展示汇率无效');
  const rows = usage.data;
  if (!Array.isArray(rows)) throw new Error('tk1688 消耗趋势数据格式无效');
  const quota = rows.reduce((sum, row) => sum + Number(row?.quota ?? NaN), 0);
  if (!Number.isFinite(quota)) throw new Error('tk1688 quota 无效');
  const rawAmount = quota / quotaPerUnit * exchangeRate;
  const digits = Math.abs(rawAmount) >= 1 ? 2 : 4;
  const minimumNonZero = 10 ** -digits;
  const displayAmount = Math.sign(rawAmount) * Math.max(Math.abs(rawAmount), minimumNonZero);
  const amount = Number(new Intl.NumberFormat('en-US', {
    useGrouping: false,
    maximumFractionDigits: digits,
  }).format(displayAmount));
  const displayDate = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
  console.log(`tk1688 消耗趋势: 日期=${displayDate} 记录数=${rows.length} quota=${quota} quota_per_unit=${quotaPerUnit} 人民币汇率=${exchangeRate} 金额=¥${amount}`);
  return amount;
}

function formatDateInfo(targetDate) {
  const endDate = new Date(targetDate);
  endDate.setDate(endDate.getDate() + 1);
  const formatDateTime = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} 00:00:00`;
  return {
    formatted: `${targetDate.getFullYear()}/${targetDate.getMonth() + 1}/${targetDate.getDate()}`,
    startTime: formatDateTime(targetDate),
    endTime: formatDateTime(endDate),
  };
}

function parseCellDate(value) {
  if (!value) return null;
  if (typeof value === 'number') return new Date((value - 25569) * 86400 * 1000);
  const parts = String(value).split(/[/-]/).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? new Date(parts[0], parts[1] - 1, parts[2]) : null;
}

function getHeaderIndex(data, name) {
  return (data[0] || []).findIndex((cell) => String(cell || '').trim() === name);
}

function getInsertIndex(data) {
  const xinshijieIndex = getHeaderIndex(data, '新世界API');
  if (xinshijieIndex >= 0) return xinshijieIndex + 1;
  const legacyIndex = getHeaderIndex(data, LEGACY_OTUAI_HEADER);
  if (legacyIndex >= 0) return legacyIndex;
  const imageIndex = getHeaderIndex(data, IMAGE_COUNT_HEADER);
  return imageIndex >= 0 ? imageIndex : 7;
}

function ensureTargetHeader(data) {
  const existing = getHeaderIndex(data, TARGET_HEADER);
  if (existing >= 0) return existing;
  const index = getInsertIndex(data);
  for (let row = 0; row < data.length; row += 1) {
    if (!data[row]) data[row] = [];
    while (data[row].length < index) data[row].push('');
    data[row].splice(index, 0, row === 0 ? TARGET_HEADER : 0);
  }
  return index;
}

function getToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

function getYesterday() {
  const yesterday = getToday();
  yesterday.setDate(yesterday.getDate() - 1);
  return yesterday;
}

function getMissingDates() {
  if (!fs.existsSync(CONFIG.outputFile)) return [formatDateInfo(getToday())];
  const workbook = XLSX.readFile(CONFIG.outputFile);
  const data = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
  const targetCol = getHeaderIndex(data, TARGET_HEADER);
  const targetDate = getYesterday();
  const row = data.slice(1).find((item) => {
    const date = parseCellDate(item[0]);
    return date && date.getFullYear() === targetDate.getFullYear() && date.getMonth() === targetDate.getMonth() && date.getDate() === targetDate.getDate();
  });
  if (!row || targetCol < 0 || row[targetCol] === undefined || row[targetCol] === '') return [formatDateInfo(targetDate)];
  return [];
}

function hasStoredAuth() {
  return fs.existsSync(CONFIG.storageFile) || fs.existsSync(CONFIG.cookiesFile);
}

function writeToExcel(date, amount) {
  const workbook = XLSX.readFile(CONFIG.outputFile);
  const sheetName = workbook.SheetNames[0];
  const data = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1 });
  const targetCol = ensureTargetHeader(data);
  let rowIndex = data.findIndex((row, index) => index > 0 && String(row[0]) === date);
  if (rowIndex < 0) {
    const dateParts = date.split('/').map(Number);
    const row = Array.from({ length: data[0].length }, () => '');
    row[0] = date;
    row[targetCol] = amount;
    const legacyIndex = getHeaderIndex(data, LEGACY_OTUAI_HEADER);
    if (legacyIndex >= 0) row[legacyIndex] = '';
    data.push(row);
    rowIndex = data.length - 1;
    if (!dateParts.every(Number.isFinite)) throw new Error(`日期格式无效: ${date}`);
  } else {
    data[rowIndex][targetCol] = amount;
  }
  workbook.Sheets[sheetName] = XLSX.utils.aoa_to_sheet(data);
  XLSX.writeFile(workbook, CONFIG.outputFile);
  console.log(`数据已写入: ${CONFIG.outputFile}`);
  console.log(`  日期: ${date}, tk1688: ${amount}`);
}

module.exports = { CONFIG, formatDateInfo, getMissingDates, hasStoredAuth, writeToExcel, collectAmount };
