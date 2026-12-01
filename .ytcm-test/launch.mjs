import { launch, waitForDevtools, sleep } from './lib.mjs';

const headless = process.argv.includes('--headless');
const info = await launch({ headless });
await waitForDevtools();
await sleep(1500);
console.log('chrome pid', info.pid, info.version['Browser']);
