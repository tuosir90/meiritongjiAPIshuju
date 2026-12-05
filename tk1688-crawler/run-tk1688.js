const { collectAmount, formatDateInfo, getMissingDates, writeToExcel } = require('./tk1688-crawler');

function parseDate(raw) {
  const match = String(raw || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) throw new Error(`日期格式无效：${raw}，请使用 YYYY-MM-DD`);
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) throw new Error(`日期格式无效：${raw}`);
  return date;
}

async function main() {
  const forced = process.argv.find((arg) => arg.startsWith('--date='));
  const dates = forced ? [formatDateInfo(parseDate(forced.slice(7)))] : getMissingDates();
  if (dates.length === 0) {
    console.log('没有需要采集的日期，数据已是最新！');
    return;
  }
  for (const dateInfo of dates) {
    const amount = await collectAmount(parseDate(dateInfo.formatted.replaceAll('/', '-')));
    writeToExcel(dateInfo.formatted, amount);
  }
}

main().catch((error) => {
  console.error(`出错: ${error.message}`);
  process.exitCode = 1;
});
