/** 불 켜진 창의 비율을 맞춘다. 0이면 모두 꺼지고 1이면 모두 켜진다 */
export function lightUp(root: Element, ratio: number): void {
  root.querySelectorAll<SVGElement>('.jg-win').forEach((w) => w.classList.toggle('jg-on', Number(w.dataset.r) < ratio));
}

/** 클래스를 뗐다 붙여 움직임을 처음부터 다시 튼다 */
export function restart(el: Element, cls: string): void {
  el.classList.remove(cls);
  void el.getBoundingClientRect();
  el.classList.add(cls);
}
