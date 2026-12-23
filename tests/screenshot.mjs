// Regenerates the README screenshots with made-up demo data:  node tests/screenshot.mjs
import path from 'node:path';
import { startServer, mockGoogle, loadGas, chromium, seed, addDays, root } from './harness.mjs';

const server = await startServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const gas = loadGas();
seed(gas, [
  { title: 'Dentist', date: addDays(2), startTime: '09:00', endTime: '10:00', person: 'Alex', description: 'Bring insurance card' },
  { title: 'Dinner with Jo & Priya', date: addDays(4), startTime: '19:00', endTime: '21:30', person: 'Both', description: 'Table booked under Sam' },
  { title: 'Conference in Denver', date: addDays(9), endDate: addDays(12), allDay: true, person: 'Sam', description: 'Flights are on the fridge' },
  { title: 'Book club', date: addDays(14), startTime: '18:30', endTime: '20:00', person: 'Sam' },
  { title: 'Car service', date: addDays(16), startTime: '08:15', endTime: '09:00', person: 'Alex' }
]);
await mockGoogle(page, gas);
await page.goto(server.url);
await page.waitForSelector('.event-card');
await page.screenshot({ path: path.join(root, 'docs', 'screenshot-list.png') });
await page.click('#createToggle');
await page.fill('#addTitle', 'Pottery class');
await page.click('#addPerson .person-btn[data-name="Sam"]');
await page.fill('#addStart', '18:00');
await page.fill('#addEnd', '19:30');
await page.locator('#addEnd').blur();
await page.screenshot({ path: path.join(root, 'docs', 'screenshot-create.png') });
await browser.close();
await server.close();
