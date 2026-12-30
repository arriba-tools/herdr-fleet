// Work that a closing list must not cut short. Herdr ends a view's tasks with the view, so the one that
// stays open, the bar or the sidebar, does it.
const queue = [];
export const later = (work) => { queue.push(work); };
export const doLater = (cx) => { cx.timer.every(100, (cx) => { for (const work of queue.splice(0)) cx.spawn(work); }); };
