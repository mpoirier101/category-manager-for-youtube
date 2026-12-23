/**
 * Upcoming premieres: their "Premieres DD/MM/YYYY, HH:MM" text is parsed into a
 * timestamp and flagged upcoming, where before they came out as publishedAt 0.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
for (let i = 0; i < 40; i += 1) {
  if (await page.resolveContentContext()) break;
  await sleep(400);
}
const w = async (expression) => {
  const c = (await page.resolveContentContext()) ?? page.contentContext();
  return page.evaluate(expression, c ?? undefined);
};

// ---- the date parser -----------------------------------------------------
const parsed = await w(`(() => ({
  dayFirst: YTCM.parsePremiereDate('Premieres 25/12/2026, 06:00'),
  shortYear: YTCM.parsePremiereDate('Premieres 1/1/27, 9:00 AM'),
  pm: YTCM.parsePremiereDate('Premieres 14/01/2027, 10:30'),
  ambiguous: YTCM.parsePremiereDate('Premieres 01/02/2027, 06:00'),
  junk: YTCM.parsePremiereDate('not a date'),
}))()`);
const d = (ms) => (ms ? new Date(ms) : null);
console.log('parsePremiereDate:', JSON.stringify(parsed), JSON.stringify({
  dayFirst: d(parsed.dayFirst), shortYear: d(parsed.shortYear), ambiguous: d(parsed.ambiguous),
}));
check('25/12/2026 -> 25 Dec 2026, 06:00', d(parsed.dayFirst) && d(parsed.dayFirst).getDate() === 25 && d(parsed.dayFirst).getMonth() === 11 && d(parsed.dayFirst).getFullYear() === 2026 && d(parsed.dayFirst).getHours() === 6, d(parsed.dayFirst)?.toString());
check('1/1/27, 9:00 AM -> 1 Jan 2027, 09:00', d(parsed.shortYear) && d(parsed.shortYear).getFullYear() === 2027 && d(parsed.shortYear).getMonth() === 0 && d(parsed.shortYear).getDate() === 1 && d(parsed.shortYear).getHours() === 9, d(parsed.shortYear)?.toString());
check('14/01/2027, 10:30 -> 14 Jan 2027, 10:30', d(parsed.pm) && d(parsed.pm).getDate() === 14 && d(parsed.pm).getHours() === 10 && d(parsed.pm).getMinutes() === 30, d(parsed.pm)?.toString());
check('an ambiguous 01/02/2027 is read day-first', d(parsed.ambiguous) && d(parsed.ambiguous).getDate() === 1 && d(parsed.ambiguous).getMonth() === 1, d(parsed.ambiguous)?.toString());
check('junk gives 0', parsed.junk === 0, parsed.junk);

// ---- the channel parser: normal vs premiere ------------------------------
const pageResult = await w(`(() => {
  const lockup = (id, title, parts) => ({
    lockupViewModel: {
      contentId: id,
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{ metadataParts: parts }],
            },
          },
        },
      },
    },
  });
  const data = {
    contents: [
      lockup('aaaaaaaaaaa', 'A normal video', [
        { text: { content: '3k' }, accessibilityLabel: '3 thousand views' },
        { text: { content: '5 days ago' }, accessibilityLabel: '5 days ago' },
      ]),
      lockup('bbbbbbbbbbb', 'A premiere', [
        { text: { content: 'Premieres 25/12/2026, 06:00' } },
      ]),
      lockup('ccccccccccc', 'An ambiguous premiere', [
        { text: { content: 'Premieres 01/02/2027, 06:00' } },
      ]),
    ],
  };
  const html = '<script>var ytInitialData = ' + JSON.stringify(data) + ';</script>';
  return YTCM.parseChannelPage(html, { name: 'Demo' }, 'UCxxxxxxxxxxxxxxxxxxxxxx');
})()`);
console.log('parseChannelPage:', JSON.stringify(pageResult.map((v) => ({ id: v.id, publishedAt: v.publishedAt, upcoming: v.upcoming }))));
const byId = Object.fromEntries(pageResult.map((v) => [v.id, v]));
check('the normal video is dated and not upcoming', byId.aaaaaaaaaaa && byId.aaaaaaaaaaa.publishedAt > 0 && byId.aaaaaaaaaaa.upcoming === false, byId.aaaaaaaaaaa);
check('the premiere is flagged upcoming', byId.bbbbbbbbbbb && byId.bbbbbbbbbbb.upcoming === true, byId.bbbbbbbbbbb);
check('and its scheduled date is parsed', byId.bbbbbbbbbbb && new Date(byId.bbbbbbbbbbb.publishedAt).getDate() === 25 && new Date(byId.bbbbbbbbbbb.publishedAt).getMonth() === 11, byId.bbbbbbbbbbb);
check('an ambiguous premiere uses the same rule', byId.ccccccccccc && new Date(byId.ccccccccccc.publishedAt).getMonth() === 1 && new Date(byId.ccccccccccc.publishedAt).getDate() === 1, byId.ccccccccccc);

page.ws.close();
process.exit(process.exitCode || 0);
