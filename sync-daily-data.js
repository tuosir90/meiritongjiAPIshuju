#!/usr/bin/env node
/**
 * 每日数据同步脚本
 * 从 Excel 表格读取数据，补齐缺失日期到 initial-data.json
 */

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const REPO_ROOT = __dirname;
const EXCEL_FILE = path.join(REPO_ROOT, '每日数据整理.xlsx');
const DATA_FILE = path.join(REPO_ROOT, 'public', 'initial-data.json');
const PUSH_REMOTE = 'https://tuosir90@github.com/tuosir90/meiritongjiAPIshuju.git';
const PUSH_BRANCH = 'main';
const args = process.argv.slice(2);
const SKIP_GIT = args.includes('--skip-git');
const SKIP_PUSH = args.includes('--skip-push');
const ALLOW_HISTORY_OVERWRITE = args.includes('--allow-history-overwrite');
const DEFAULT_APIS = [
  { id: 'volcengine', name: '向量引擎', color: '#0052D9' },
  { id: 'zikl', name: 'ZIKL', color: '#00b96b' },
  { id: 'tangguo', name: '糖果姐姐API', color: '#ff5c93' },
  { id: '123api', name: 'APIMart', color: '#f59e0b' },
  { id: 'manxiaobai', name: '馒小白', color: '#8b5cf6' },
  { id: 'xinshijie', name: '新世界API', color: '#14b8a6' },
  { id: 'tk1688', name: 'tk1688', color: '#ef4444' },
];

function convertDateToIso(dateValue) {
  if (!dateValue) return null;
  if (typeof dateValue === 'number') {
    const excelDate = XLSX.SSF.parse_date_code(dateValue);
    if (excelDate) {
      return `${excelDate.y}-${String(excelDate.m).padStart(2, '0')}-${String(excelDate.d).padStart(2, '0')}`;
    }
  }
  const dateStr = String(dateValue);
  const match = dateStr.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : null;
}

function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = parseFloat(value);
  return Number.isNaN(num) ? null : num;
}

function incrementVersion(version) {
  const parts = version.split('.');
  const lastIndex = parts.length - 1;
  const lastValue = Number.parseInt(parts[lastIndex], 10);
  if (parts.length < 2 || Number.isNaN(lastValue)) {
    throw new Error(`版本号格式错误：${version}`);
  }
  parts[lastIndex] = String(lastValue + 1);
  return parts.join('.');
}

function findHeaderIndex(header, names) {
  return header.findIndex((cell) => names.includes(String(cell || '').trim()));
}

function pickByHeader(row, header, names) {
  const index = findHeaderIndex(header, names);
  return index >= 0 ? row[index] : undefined;
}

function normalizeRow(row, header = []) {
  if (findHeaderIndex(header, ['日期']) >= 0) {
    return {
      dateVal: pickByHeader(row, header, ['日期']),
      volcVal: pickByHeader(row, header, ['向量引擎消费', '向量引擎', '火山引擎消费', '火山引擎']),
      ziklVal: pickByHeader(row, header, ['ZIKL', 'ZIKL消费', '云雾api消费', '云雾API消费', '云雾API']),
      tangguoVal: pickByHeader(row, header, ['糖果姐姐api', '糖果姐姐API']),
      api123Val: pickByHeader(row, header, ['APIMart']),
      manxiaobaiVal: pickByHeader(row, header, ['馒小白']),
      xinshijieVal: pickByHeader(row, header, ['新世界API']),
      tk1688Val: pickByHeader(row, header, ['tk1688', 'TK1688']),
      legacyOtuaiVal: pickByHeader(row, header, ['章鱼哥AI']),
      countVal: pickByHeader(row, header, ['总生图数']),
    };
  }
  if (row.length >= 10) {
    return {
      dateVal: row[0],
      volcVal: row[1],
      ziklVal: row[2],
      tangguoVal: row[3],
      api123Val: row[4],
      manxiaobaiVal: row[5],
      xinshijieVal: row[6],
      tk1688Val: row[7],
      legacyOtuaiVal: row[8],
      countVal: row[9],
    };
  }
  if (row.length >= 9) {
    return {
      dateVal: row[0],
      volcVal: row[1],
      ziklVal: row[2],
      tangguoVal: row[3],
      api123Val: row[4],
      manxiaobaiVal: row[5],
      xinshijieVal: row[6],
      tk1688Val: null,
      legacyOtuaiVal: row[7],
      countVal: row[8],
    };
  }
  if (row.length >= 8) {
    return {
      dateVal: row[0],
      volcVal: row[1],
      ziklVal: row[2],
      tangguoVal: row[3],
      api123Val: row[4],
      manxiaobaiVal: row[5],
      xinshijieVal: null,
      tk1688Val: null,
      legacyOtuaiVal: row[6],
      countVal: row[7],
    };
  }
  if (row.length >= 7) {
    return {
      dateVal: row[0],
      volcVal: row[1],
      ziklVal: row[2],
      tangguoVal: row[3],
      api123Val: row[4],
      manxiaobaiVal: row[5],
      xinshijieVal: null,
      tk1688Val: null,
      legacyOtuaiVal: null,
      countVal: row[6],
    };
  }
  if (row.length >= 6) {
    return {
      dateVal: row[0],
      volcVal: row[1],
      ziklVal: row[2],
      tangguoVal: row[3],
      api123Val: row[4],
      manxiaobaiVal: null,
      xinshijieVal: null,
      tk1688Val: null,
      legacyOtuaiVal: null,
      countVal: row[5],
    };
  }
  return {
    dateVal: row[0],
    volcVal: row[1],
    ziklVal: row[2],
    tangguoVal: row[3],
    api123Val: null,
    manxiaobaiVal: null,
    xinshijieVal: null,
    legacyOtuaiVal: null,
    countVal: row[4],
  };
}

function buildRecord(row, rowNumber, header = []) {
  const { dateVal, volcVal, ziklVal, tangguoVal, api123Val, manxiaobaiVal, xinshijieVal, tk1688Val, countVal } = normalizeRow(row, header);
  const date = convertDateToIso(dateVal);
  if (!date) {
    return { warning: `行 ${rowNumber}: 日期格式无效，已跳过` };
  }

  const volc = parseNumber(volcVal);
  const zikl = parseNumber(ziklVal);
  const tangguo = parseNumber(tangguoVal);
  const count = parseNumber(countVal);
  const api123 = parseNumber(api123Val) ?? 0;
  const manxiaobai = parseNumber(manxiaobaiVal) ?? 0;
  const xinshijie = parseNumber(xinshijieVal) ?? 0;
  const tk1688 = parseNumber(tk1688Val) ?? 0;
  if ([volc, zikl, tangguo, count].some((value) => value === null)) {
    return { warning: `日期 ${date} 数据不完整，已跳过` };
  }

  const totalCost = Math.round((volc + zikl + tangguo + api123 + manxiaobai + xinshijie + tk1688) * 100) / 100;
  return {
    record: {
      id: `${date}-1`,
      date,
      apiCosts: [
        { apiId: 'volcengine', cost: volc },
        { apiId: 'zikl', cost: zikl },
        { apiId: 'tangguo', cost: tangguo },
        { apiId: '123api', cost: api123 },
        { apiId: 'manxiaobai', cost: manxiaobai },
        { apiId: 'xinshijie', cost: xinshijie },
        { apiId: 'tk1688', cost: tk1688 },
      ],
      imageCount: Math.floor(count),
      totalCost,
    },
  };
}

function isSameRecord(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function hasLegacyOtuaiCost(record) {
  return Boolean(record?.apiCosts?.some((cost) => cost.apiId === 'otuai'));
}

function ensureHistoricalZeroCosts(record) {
  if (!record) {
    return { record, changed: false };
  }
  const existingCosts = Array.isArray(record.apiCosts) ? record.apiCosts : [];
  const additions = [];
  if (!existingCosts.some((cost) => cost.apiId === 'xinshijie')) {
    additions.push({ apiId: 'xinshijie', cost: 0 });
  }
  if (!existingCosts.some((cost) => cost.apiId === 'tk1688')) {
    additions.push({ apiId: 'tk1688', cost: 0 });
  }
  if (additions.length === 0) {
    return { record, changed: false };
  }

  return {
    record: {
      ...record,
      apiCosts: [
        ...existingCosts,
        ...additions,
      ],
    },
    changed: true,
  };
}

function migrateLegacyZiklData(data) {
  return {
    ...data,
    apis: Array.isArray(data.apis)
      ? data.apis.map((api) => (
        api.id === 'yunwu' || api.id === 'zikl'
          ? { ...api, id: 'zikl', name: 'ZIKL' }
          : api
      ))
      : data.apis,
    records: Array.isArray(data.records)
      ? data.records.map((record) => ({
        ...record,
        apiCosts: Array.isArray(record.apiCosts)
          ? record.apiCosts.map((cost) => (
            cost.apiId === 'yunwu'
              ? { ...cost, apiId: 'zikl' }
              : cost
          ))
          : [],
      }))
      : [],
  };
}

function summarizeProtectedHistoryDates(dates) {
  if (dates.length === 0) return null;
  const sortedDates = [...dates].sort();
  const preview = sortedDates.length <= 6
    ? sortedDates.join(', ')
    : `${sortedDates.slice(0, 3).join(', ')} ... ${sortedDates.slice(-3).join(', ')}`;
  return `${dates.length} 个历史章鱼哥AI日期已保留未覆盖：${preview}。如需重写历史，请显式使用 --allow-history-overwrite`;
}

function syncRecords() {
  console.log('[信息] 开始同步数据...\n');
  if (!fs.existsSync(EXCEL_FILE) || !fs.existsSync(DATA_FILE)) {
    const missingFile = !fs.existsSync(EXCEL_FILE) ? EXCEL_FILE : DATA_FILE;
    throw new Error(`未找到文件：${missingFile}`);
  }

  console.log(`[信息] 读取 Excel 文件：${EXCEL_FILE}`);
  const workbook = XLSX.readFile(EXCEL_FILE);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  const header = rows[0] || [];
  const parsedByDate = new Map();
  const warnings = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const { record, warning } = buildRecord(row, i + 1, header);
    if (warning) {
      warnings.push(warning);
      continue;
    }
    if (parsedByDate.has(record.date)) {
      warnings.push(`日期 ${record.date} 重复出现，已覆盖旧记录`);
    }
    parsedByDate.set(record.date, record);
  }

  console.log(`[信息] 从 Excel 解析到 ${parsedByDate.size} 条记录`);
  const data = migrateLegacyZiklData(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  const recordsByDate = new Map(data.records.map((record) => [record.date, record]));
  const changedDates = [];
  const apiConfigChanged = JSON.stringify(data.apis) !== JSON.stringify(DEFAULT_APIS);
  const protectedHistoryDates = [];

  data.apis = DEFAULT_APIS;
  for (const [date, record] of parsedByDate.entries()) {
    const existing = recordsByDate.get(date);
    if (existing && hasLegacyOtuaiCost(existing) && !ALLOW_HISTORY_OVERWRITE) {
      const { record: protectedRecord, changed } = ensureHistoricalZeroCosts(existing);
      if (changed) {
        recordsByDate.set(date, protectedRecord);
        changedDates.push(date);
      }
      protectedHistoryDates.push(date);
      continue;
    }
    if (!existing || !isSameRecord(existing, record)) {
      recordsByDate.set(date, record);
      changedDates.push(date);
    }
  }
  for (const [date, existing] of recordsByDate.entries()) {
    const { record: migratedRecord, changed } = ensureHistoricalZeroCosts(existing);
    if (changed) {
      recordsByDate.set(date, migratedRecord);
      changedDates.push(date);
    }
  }
  const protectedHistoryWarning = summarizeProtectedHistoryDates(protectedHistoryDates);
  if (protectedHistoryWarning) {
    warnings.push(protectedHistoryWarning);
  }

  if (changedDates.length === 0 && !apiConfigChanged) {
    console.log('[信息] 未发现需要同步的数据');
    return { warnings };
  }

  data.records = Array.from(recordsByDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  data.version = incrementVersion(data.version);
  data.lastUpdated = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  fs.writeFileSync(DATA_FILE, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  console.log(`[成功] 已同步 ${changedDates.length} 条记录：${changedDates.join(', ')}`);
  console.log(`[成功] 版本号更新为：${data.version}`);
  return { data, changedDates, warnings };
}

function runGitSync(data, missing) {
  console.log('\n[信息] 执行 Git 操作...');
  execSync('git add public/initial-data.json', { cwd: REPO_ROOT, stdio: 'inherit' });
  const commitTitle = missing.length === 0
    ? `chore: 更新数据到 v${data.version} - 更新API配置`
    : missing.length === 1
      ? `chore: 更新数据到 v${data.version} - 添加${missing[0].date}记录`
      : `chore: 更新数据到 v${data.version} - 添加${missing[0].date}等${missing.length}条记录`;
  const commitBody = '🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nCo-Authored-By: Claude Sonnet 4.5 <noreply@anthropic.com>';
  execSync(`git commit -m "${commitTitle}" -m "${commitBody}"`, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (!SKIP_PUSH) {
    execSync(`git push "${PUSH_REMOTE}" ${PUSH_BRANCH}`, { cwd: REPO_ROOT, stdio: 'inherit' });
    console.log('[成功] 已推送到远程仓库');
  }
}

function printWarnings(warnings) {
  if (warnings.length === 0) return;
  console.log('[警告] 解析过程中发现以下问题：');
  warnings.forEach((warning) => console.log(` - ${warning}`));
}

function main() {
  try {
    const { data, changedDates, warnings } = syncRecords();
    printWarnings(warnings);
    if (!data) return;
    if (!SKIP_GIT) {
      const changedRecords = data.records.filter((record) => changedDates.includes(record.date));
      runGitSync(data, changedRecords);
    }
    console.log('\n[完成] 数据同步成功！');
  } catch (error) {
    console.error(`[错误] ${error.message}`);
    if (!SKIP_GIT) {
      console.error(`[提示] 请确认使用 tuosir90 账号路径推送：git push "${PUSH_REMOTE}" ${PUSH_BRANCH}`);
    }
    process.exit(1);
  }
}

main();
