// The email service checkboxes on the welcome and settings pages.
import { send } from './browser-api.js';
import { requestAccess } from './services.js';

const list = document.getElementById('services');
const status = document.getElementById('services-status');

function show(text, isError) {
  status.textContent = text;
  status.className = isError ? 'error' : 'ok';
}

async function change(box, { id, name }) {
  const on = box.checked;
  box.disabled = true;
  try {
    // Nothing may come before this: the browser only asks straight after a click.
    if (on && !(await requestAccess(id))) {
      box.checked = false;
      show(`${name} is still off, because access wasn't allowed.`, true);
      return;
    }
    const res = await send({ type: 'setService', id, on });
    if (res.error) throw new Error(res.error.message);
    show(on ? `${name} is on. If it's already open, reload its tab.` : `${name} is off.`);
  } catch (err) {
    box.checked = !on;
    show(`Could not change ${name}: ${err.message}`, true);
  } finally {
    box.disabled = false;
  }
}

send({ type: 'getServices' }).then(({ services }) => {
  list.replaceChildren(...services.map((service) => {
    const label = document.createElement('label');
    label.className = 'inline';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.name = service.id;
    box.checked = service.on;
    box.addEventListener('change', () => change(box, service));
    label.append(box, ` ${service.name}`);
    return label;
  }));
});
