export function renderPlaceholder(root, { title, plan, id = null }) {
  const tile = document.createElement('section');
  tile.className = 'tile';
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = `Arrives in plan ${plan}`;
  tile.append(h, p);
  if (id) {
    const ref = document.createElement('p');
    ref.className = 'hint';
    ref.textContent = `Item: ${id}`;
    tile.append(ref);
  }
  root.replaceChildren(tile);
}
