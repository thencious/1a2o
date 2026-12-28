// A list owns one gesture, including when it re-renders between hold and lift.
// These handlers accept both DOM events (editor) and React events (workspace).
const controls =
  "button,a,input,textarea,select,[role=checkbox],[contenteditable=true],[data-row-control]";

export function createRowGesture() {
  let timer = null;
  let touch = null;

  function end() {
    clearTimeout(timer);
    timer = null;
  }
  function cancel() {
    end();
    touch = null;
  }
  function start(event, toggle) {
    cancel();
    const row = event.currentTarget;
    const control = event.target.closest(controls);
    if (
      event.touches.length !== 1 ||
      (control && control !== row && row.contains(control))
    )
      return;
    const { clientX: x, clientY: y } = event.touches[0];
    touch = { x, y, row, held: false };
    timer = setTimeout(() => {
      timer = null;
      if (!row.isConnected) return cancel();
      touch.held = true;
      toggle();
    }, 450);
  }
  function move(event) {
    if (!touch || touch.held) return;
    const point = event.touches[0];
    if (
      event.touches.length !== 1 ||
      Math.hypot(point.clientX - touch.x, point.clientY - touch.y) > 10
    )
      cancel();
  }
  function context(event) {
    if (touch?.row !== event.currentTarget || (timer === null && !touch.held))
      return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  function click(event, selecting, toggle) {
    const current = touch;
    cancel();
    if (
      current?.row !== event.currentTarget ||
      !event.detail ||
      (!current.held && !selecting)
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    if (!current.held) toggle();
    return true;
  }
  return { start, move, end, cancel, context, click };
}
