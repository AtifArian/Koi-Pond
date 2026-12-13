// Loaded only when C is pressed: the project's own source with a moving highlight line.
const files = import.meta.glob(['./*.ts', './shaders/*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

let panel: HTMLElement | null = null;
let lines: HTMLElement[] = [];
let cur = 0, timer = 0;

function build() {
  panel = document.createElement('pre');
  panel.id = 'code';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Source code of this page');
  const frag = document.createDocumentFragment();
  const add = (text: string, cls?: string) => {
    const d = document.createElement('div');
    d.textContent = text || ' ';
    if (cls) d.className = cls;
    frag.append(d);
    lines.push(d);
  };
  for (const [name, src] of Object.entries(files)) {
    add(`// ── src/${name.slice(2)} ──`, 'file');
    for (const l of src.split('\n')) add(l);
    add('');
  }
  panel.append(frag);
  document.body.append(panel);
}

function step() {
  lines[cur].classList.remove('hl');
  cur = (cur + 1) % lines.length;
  const l = lines[cur];
  l.classList.add('hl');
  panel!.scrollTop = l.offsetTop - panel!.clientHeight / 2;
}

export function toggle() {
  if (!panel) build();
  panel!.hidden = !panel!.hidden;
  clearInterval(timer);
  if (!panel!.hidden) timer = window.setInterval(step, 120);
}
