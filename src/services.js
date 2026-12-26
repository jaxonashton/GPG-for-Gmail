// The email services the extension works with, and whether each is turned on.
//
// Gmail was here first, so its site access is part of the install and it starts
// on. Every other service starts off, and in the store builds the browser asks
// for access to its sites when it's turned on. Adding a site to the install
// itself would make Chrome turn the extension off for everyone who has it,
// until they accept.
//
// Safari lists every site up front and asks about each one itself.
import { api } from './browser-api.js';

export const SERVICES = [
  { id: 'gmail', name: 'Gmail', builtIn: true },
  { id: 'icloud', name: 'iCloud Mail', origins: ['https://www.icloud.com/*', 'https://www-mail.icloud-sandbox.com/*'] },
];

const needsAccess = (service) => globalThis.__STORE__ && !service.builtIn;

async function chosen() {
  const { services = {} } = await api.storage.local.get('services');
  return (service) => services[service.id] ?? Boolean(service.builtIn);
}

/** For content scripts: calls back with true or false now, and on every change. */
export function watchService(id, callback) {
  const service = SERVICES.find((s) => s.id === id);
  const update = async () => callback((await chosen())(service));
  api.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.services) update(); });
  return update();
}

export async function listServices() {
  const isChosen = await chosen();
  return Promise.all(SERVICES.map(async (service) => ({
    id: service.id,
    name: service.name,
    // Access can also be taken away in the browser's own settings.
    on: isChosen(service) && (!needsAccess(service) || await api.permissions.contains({ origins: service.origins })),
  })));
}

/** Asks for site access. Must run directly in a click, or browsers refuse. */
export function requestAccess(id) {
  const service = SERVICES.find((s) => s.id === id);
  return needsAccess(service) ? api.permissions.request({ origins: service.origins }) : Promise.resolve(true);
}

export async function setService(id, on) {
  const service = SERVICES.find((s) => s.id === id);
  if (!service) throw new Error('Unknown email service.');
  const { services = {} } = await api.storage.local.get('services');
  await api.storage.local.set({ services: { ...services, [id]: Boolean(on) } });
  await registerScripts();
  // It's off by now, even if the browser won't take the access back.
  if (!on && needsAccess(service)) await api.permissions.remove({ origins: service.origins }).catch(() => {});
}

/** Runs the content script on the services that aren't in the manifest. */
export async function registerScripts() {
  if (!globalThis.__STORE__) return;
  const on = new Set((await listServices()).filter((s) => s.on).map((s) => s.id));
  const have = new Set((await api.scripting.getRegisteredContentScripts()).map((s) => s.id));
  for (const service of SERVICES.filter(needsAccess)) {
    if (on.has(service.id) && !have.has(service.id)) {
      await api.scripting.registerContentScripts([{
        id: service.id, matches: service.origins, js: ['dist/content.js'],
        runAt: 'document_idle', allFrames: true, matchOriginAsFallback: true,
      }]);
    } else if (!on.has(service.id) && have.has(service.id)) {
      await api.scripting.unregisterContentScripts({ ids: [service.id] });
    }
  }
}
