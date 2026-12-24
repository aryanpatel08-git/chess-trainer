export function el(tag: string, className = '', text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function button(text: string, onClick: () => void, className = ''): HTMLElement {
  const node = el('button', className, text);
  node.addEventListener('click', onClick);
  return node;
}
